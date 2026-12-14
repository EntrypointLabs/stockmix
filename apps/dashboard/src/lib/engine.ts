import {
  EXCLUSION_KEYWORDS,
  EXCLUSION_LABEL,
  NOT_ON_BASE,
  PROFILES,
  THEME_KEYWORDS,
  THEME_LABEL,
  type Exclusion,
  type Stock,
  type Theme,
} from "./universe";

export type Prefs = {
  themes: Theme[];
  exclusions: Exclusion[];
  /** Fractions of the whole index, 0..1. */
  maxWeight: number;
  cash: number;
  named: string[];
  unavailableNames: { name: string; why: string }[];
  /** Stocks chosen by reading the request (see `interpret.ts`), each with a fit score and the reason. */
  picks?: { symbol: string; score: 1 | 2 | 3; why: string }[];
  /** Stocks the request rules out individually, with the reason. */
  avoid?: { symbol: string; why: string }[];
};

export type Holding = {
  symbol: string;
  weight: number;
  why: string;
  /** The rule that decided this holding's weight, in plain words. */
  shapedBy: string;
};

export type Flag = {
  kind: "unavailable" | "no-price" | "cap-unmet" | "excluded" | "no-theme";
  title: string;
  detail: string;
};

export type Basket = {
  holdings: Holding[];
  cash: number;
  flags: Flag[];
};

const DEFAULT_MAX_WEIGHT = 0.25;
const MAX_HOLDINGS = 10;

const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;

export function parsePrefs(text: string, stocks: Stock[]): Prefs {
  const exclusionClauses = [
    ...text.matchAll(/\b(?:no|not|without|exclud\w*|avoid\w*|skip)\s+([^,.;\n]+)/gi),
  ].map((m) => m[1]);
  const positive = exclusionClauses.reduce((t, clause) => t.replace(clause, " "), text);

  const exclusions = (Object.keys(EXCLUSION_KEYWORDS) as Exclusion[]).filter((x) =>
    exclusionClauses.some((clause) => EXCLUSION_KEYWORDS[x].test(clause)),
  );
  const themes = (Object.keys(THEME_KEYWORDS) as Theme[]).filter((t) =>
    THEME_KEYWORDS[t].test(positive),
  );

  const cap =
    text.match(/\b(?:max\w*|cap\w*|at most|no more than|limit\w*|under|above|over|exceed\w*)\b[^%\d]{0,30}(\d+(?:\.\d+)?)\s*%/i) ??
    text.match(/(\d+(?:\.\d+)?)\s*%\s*(?:max\w*|cap|limit|per (?:stock|company|name))/i);
  const cash =
    text.match(/(\d+(?:\.\d+)?)\s*%\s*(?:in |as |of |to )?cash/i) ??
    text.match(/\bcash\b[^%\d]{0,25}(\d+(?:\.\d+)?)\s*%/i);

  const named = stocks
    .filter((s) => {
      const first = s.name.split(/[ ,.]/)[0];
      return (
        first.length > 3 &&
        new RegExp(`\\b${first.replace(/[^\w]/g, "")}\\b`, "i").test(positive)
      );
    })
    .map((s) => s.symbol);

  return {
    themes,
    exclusions,
    maxWeight: clamp(cap ? +cap[1] / 100 : DEFAULT_MAX_WEIGHT, 0.02, 1),
    cash: clamp(cash ? +cash[1] / 100 : 0, 0, 0.9),
    named,
    unavailableNames: NOT_ON_BASE.filter((c) => c.match.test(positive)).map(
      ({ name, why }) => ({ name, why }),
    ),
  };
}

export function buildBasket(prefs: Prefs, stocks: Stock[]): Basket {
  const flags: Flag[] = [];
  const bySymbol = new Map(stocks.map((s) => [s.symbol, s]));

  for (const c of prefs.unavailableNames) {
    flags.push({
      kind: "unavailable",
      title: `${c.name} is not available`,
      detail: `${c.why}. This stock is excluded from the allocation.`,
    });
  }

  type Candidate = { symbol: string; score: number; why: string };
  const candidates = new Map<string, Candidate>();
  for (const [symbol, profile] of Object.entries(PROFILES)) {
    if (!bySymbol.has(symbol)) continue;
    for (const theme of prefs.themes) {
      const fit = profile.themes?.[theme];
      if (!fit) continue;
      const prev = candidates.get(symbol);
      if (!prev || fit[0] > prev.score)
        candidates.set(symbol, { symbol, score: fit[0], why: fit[1] });
    }
  }
  for (const pick of prefs.picks ?? []) {
    if (bySymbol.has(pick.symbol)) candidates.set(pick.symbol, pick);
  }
  for (const symbol of prefs.named) {
    if (!candidates.has(symbol))
      candidates.set(symbol, { symbol, score: 2, why: "You asked for it by name" });
  }

  if (candidates.size === 0) {
    flags.push({
      kind: "no-theme",
      title: "No theme or company recognised",
      detail:
        "Name a theme (robotics, AI, chips, space, crypto, electric vehicles, big tech) or specific companies.",
    });
    return { holdings: [], cash: 1, flags };
  }

  for (const x of prefs.exclusions) {
    const removed = [...candidates.keys()].filter((s) => PROFILES[s]?.groups?.includes(x));
    removed.forEach((s) => candidates.delete(s));
    if (removed.length)
      flags.push({
        kind: "excluded",
        title: `Left out ${removed.join(", ")}`,
        detail: `Your rule: no ${EXCLUSION_LABEL[x]}.`,
      });
  }

  for (const { symbol, why } of prefs.avoid ?? []) {
    if (candidates.delete(symbol)) flags.push({ kind: "excluded", title: `Left out ${symbol}`, detail: why });
  }

  const unpriced = [...candidates.values()].filter((c) => bySymbol.get(c.symbol)!.price == null);
  unpriced.forEach((c) => candidates.delete(c.symbol));
  if (unpriced.length) {
    const names = unpriced.map((c) => c.symbol);
    flags.push({
      kind: "no-price",
      title: `${names.slice(0, 4).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""} can't be bought yet`,
      detail:
        "Listed on Base but with no price right now, so the index can't value or trade them. Left out.",
    });
  }

  const picked = [...candidates.values()]
    .sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol))
    .slice(0, MAX_HOLDINGS);

  const investable = 1 - prefs.cash;
  const weights = capWeights(
    picked.map((c) => c.score),
    investable,
    prefs.maxWeight,
  );
  const invested = weights.reduce((a, b) => a + b, 0);
  const spare = investable - invested;

  if (spare > 0.0005) {
    const needed = investable / picked.length;
    flags.push({
      kind: "cap-unmet",
      title: `Your ${pct(prefs.maxWeight)} cap leaves ${pct(spare)} unplaced`,
      detail: `Only ${picked.length} stocks fit, and ${picked.length} × ${pct(prefs.maxWeight)} fills ${pct(invested)}. The rest stays in cash. A cap of ${pct(needed)} would place all of it.`,
    });
  }

  const themeNames = prefs.themes.map((t) => THEME_LABEL[t]).join(" + ");
  const holdings = picked.map((c, i) => ({
    symbol: c.symbol,
    weight: weights[i],
    why: c.why,
    shapedBy:
      weights[i] >= prefs.maxWeight - 1e-9
        ? `Held at your ${pct(prefs.maxWeight)} cap`
        : `Sized by fit to ${themeNames || "your picks"} (${["", "light", "medium", "strong"][c.score]})`,
  }));

  return { holdings, cash: 1 - invested, flags };
}

/** Splits `total` in proportion to scores, never giving one entry more than `cap`. */
export function capWeights(scores: number[], total: number, cap: number): number[] {
  const out = scores.map(() => 0);
  let open = scores.map((_, i) => i);
  let left = total;
  while (open.length && left > 1e-9) {
    const sum = open.reduce((a, i) => a + scores[i], 0);
    const over = open.filter((i) => (left * scores[i]) / sum > cap - out[i] + 1e-12);
    if (!over.length) {
      open.forEach((i) => (out[i] += (left * scores[i]) / sum));
      break;
    }
    over.forEach((i) => {
      left -= cap - out[i];
      out[i] = cap;
    });
    open = open.filter((i) => !over.includes(i));
  }
  return out;
}

export type Mandate = {
  maxWeight: number;
  cashFloor: number;
  /** Drift past the cap that is tolerated before anything is flagged. */
  tolerance: number;
  autoTrim: boolean;
  /** Largest share of the index one automatic rebalance may trade. */
  maxAutoTrade: number;
  feeBps: number;
};

export type Position = { symbol: string; units: number; target: number };

export type Trade = { symbol: string; side: "sell" | "buy"; usd: number };

export type Proposal = {
  breaches: { symbol: string; weight: number }[];
  trades: Trade[];
  toCash: number;
  turnover: number;
  /** True when the mandate lets this run without asking. */
  allowed: boolean;
  blockedBy: string | null;
};

export type Prices = Record<string, number>;

export function valueOf(positions: Position[], cash: number, prices: Prices) {
  const values = positions.map((p) => p.units * (prices[p.symbol] ?? 0));
  const nav = values.reduce((a, b) => a + b, cash);
  return { nav, weights: values.map((v) => (nav ? v / nav : 0)), cashWeight: nav ? cash / nav : 0 };
}

export function checkMandate(
  positions: Position[],
  cash: number,
  prices: Prices,
  mandate: Mandate,
): Proposal | null {
  if (positions.some(({ symbol }) => !Number.isFinite(prices[symbol]) || prices[symbol] <= 0)) return null;
  const { nav, weights } = valueOf(positions, cash, prices);
  const breaches = positions
    .map((p, i) => ({ symbol: p.symbol, weight: weights[i] }))
    .filter((b) => b.weight > mandate.maxWeight + mandate.tolerance);
  if (!breaches.length) return null;

  const trades: Trade[] = [];
  let proceeds = 0;
  const after = [...weights];
  positions.forEach((p, i) => {
    if (weights[i] <= mandate.maxWeight + mandate.tolerance) return;
    const usd = (weights[i] - mandate.maxWeight) * nav;
    trades.push({ symbol: p.symbol, side: "sell", usd });
    proceeds += usd;
    after[i] = mandate.maxWeight;
  });

  const room = positions.map((p, i) =>
    weights[i] > mandate.maxWeight + mandate.tolerance ? 0 : Math.max(0, mandate.maxWeight - after[i]),
  );
  const cashTopUp = Math.min(proceeds, Math.max(0, mandate.cashFloor * nav - cash));
  const fills = capFill(
    positions.map((p) => p.target),
    room,
    (proceeds - cashTopUp) / nav,
  );
  let placed = 0;
  fills.forEach((f, i) => {
    if (f <= 1e-9) return;
    trades.push({ symbol: positions[i].symbol, side: "buy", usd: f * nav });
    placed += f * nav;
  });

  const turnover = proceeds / nav;
  const blockedBy = !mandate.autoTrim
    ? "The published rules require creator approval for every trim"
    : turnover > mandate.maxAutoTrade
      ? `It trades ${pct(turnover)} of the index, above the ${pct(mandate.maxAutoTrade)} automatic limit`
      : null;

  return { breaches, trades, toCash: proceeds - placed, turnover, allowed: !blockedBy, blockedBy };
}

function capFill(targets: number[], room: number[], amount: number): number[] {
  const out = targets.map(() => 0);
  let open = targets.map((_, i) => i).filter((i) => room[i] > 1e-9);
  let left = amount;
  while (open.length && left > 1e-9) {
    const sum = open.reduce((a, i) => a + targets[i], 0);
    const over = open.filter((i) => (left * targets[i]) / sum > room[i] - out[i] + 1e-12);
    if (!over.length) {
      open.forEach((i) => (out[i] += (left * targets[i]) / sum));
      break;
    }
    over.forEach((i) => {
      left -= room[i] - out[i];
      out[i] = room[i];
    });
    open = open.filter((i) => !over.includes(i));
  }
  return out;
}

export function applyProposal(
  positions: Position[],
  cash: number,
  prices: Prices,
  proposal: Proposal,
): { positions: Position[]; cash: number } {
  const delta = new Map<string, number>();
  for (const t of proposal.trades)
    delta.set(t.symbol, (delta.get(t.symbol) ?? 0) + (t.side === "buy" ? t.usd : -t.usd));
  return {
    positions: positions.map((p) => ({
      ...p,
      units: p.units + (delta.get(p.symbol) ?? 0) / prices[p.symbol],
    })),
    cash: cash + proposal.toCash,
  };
}

function clamp(x: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, x));
}
