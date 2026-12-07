import { describe, expect, it } from "vitest";
import {
  applyProposal,
  buildBasket,
  capWeights,
  checkMandate,
  parsePrefs,
  valueOf,
  type Mandate,
  type Position,
  type Prefs,
} from "./engine";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";

const stocks = snapshot as Stock[];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const mandate = (overrides: Partial<Mandate> = {}): Mandate => ({
  maxWeight: 0.25,
  cashFloor: 0,
  tolerance: 0.01,
  autoTrim: true,
  maxAutoTrade: 0.5,
  feeBps: 50,
  ...overrides,
});

const prefs = (overrides: Partial<Prefs> = {}): Prefs => ({
  themes: [],
  exclusions: [],
  maxWeight: 0.25,
  cash: 0,
  named: [],
  unavailableNames: [],
  ...overrides,
});

describe("capWeights", () => {
  it("splits in proportion to scores when nothing hits the cap", () => {
    const w = capWeights([1, 1, 2], 1, 0.6);
    expect(w[0]).toBeCloseTo(0.25);
    expect(w[1]).toBeCloseTo(0.25);
    expect(w[2]).toBeCloseTo(0.5);
  });

  it("holds capped entries at the cap and spreads the rest over the others", () => {
    const w = capWeights([3, 1, 1, 1], 1, 0.3);
    expect(w[0]).toBeCloseTo(0.3);
    expect(sum(w)).toBeCloseTo(1);
    w.slice(1).forEach((x) => expect(x).toBeCloseTo(0.7 / 3));
  });

  it("caps again when redistribution pushes a second entry over", () => {
    // 4:3:1:1 at a 30% cap: the first is capped, then the second would get 0.7*3/5 = 42% and is capped too.
    const w = capWeights([4, 3, 1, 1], 1, 0.3);
    expect(w[0]).toBeCloseTo(0.3);
    expect(w[1]).toBeCloseTo(0.3);
    expect(w[2]).toBeCloseTo(0.2);
    expect(w[3]).toBeCloseTo(0.2);
  });

  it("never exceeds the cap and leaves the remainder unplaced when the cap is too tight", () => {
    const w = capWeights([1, 1, 1], 1, 0.2);
    w.forEach((x) => expect(x).toBeCloseTo(0.2));
    expect(sum(w)).toBeCloseTo(0.6);
  });

  it("respects the investable total", () => {
    const w = capWeights([1, 2, 3, 4], 0.9, 0.5);
    expect(sum(w)).toBeCloseTo(0.9);
    w.forEach((x) => expect(x).toBeLessThanOrEqual(0.5 + 1e-12));
  });
});

describe("parsePrefs", () => {
  it("reads themes, the cap, the cash share and exclusions", () => {
    const p = parsePrefs("Robotics and AI, max 20% per stock, keep 10% cash, no automakers", stocks);
    expect(p.themes).toEqual(expect.arrayContaining(["robotics", "ai"]));
    expect(p.maxWeight).toBeCloseTo(0.2);
    expect(p.cash).toBeCloseTo(0.1);
    expect(p.exclusions).toContain("auto");
  });

  it("defaults the cap to 25% and flags private companies", () => {
    const p = parsePrefs("robots, including Boston Dynamics", stocks);
    expect(p.maxWeight).toBeCloseTo(0.25);
    expect(p.unavailableNames.map((u) => u.name)).toContain("Boston Dynamics");
  });
});

describe("buildBasket", () => {
  it("sums to 100% with no holding above the cap", () => {
    const b = buildBasket(parsePrefs("robotics and AI, max 25%, 5% cash", stocks), stocks);
    expect(b.holdings.length).toBeGreaterThan(3);
    expect(sum(b.holdings.map((h) => h.weight)) + b.cash).toBeCloseTo(1);
    b.holdings.forEach((h) => expect(h.weight).toBeLessThanOrEqual(0.25 + 1e-9));
    expect(b.cash).toBeGreaterThanOrEqual(0.05 - 1e-9);
  });

  it("labels holdings held at the cap", () => {
    const b = buildBasket(parsePrefs("robotics, max 15%", stocks), stocks);
    const capped = b.holdings.filter((h) => h.weight >= 0.15 - 1e-9);
    expect(capped.length).toBeGreaterThan(0);
    capped.forEach((h) => expect(h.shapedBy).toMatch(/cap/));
  });

  it("flags an unmet cap and sends the unplaced share to cash", () => {
    // Two named stocks under a 20% cap can only place 40%.
    const named = stocks.filter((s) => s.price != null).slice(0, 2).map((s) => s.symbol);
    const b = buildBasket(prefs({ named, maxWeight: 0.2 }), stocks);
    expect(b.holdings).toHaveLength(2);
    b.holdings.forEach((h) => expect(h.weight).toBeCloseTo(0.2));
    expect(b.cash).toBeCloseTo(0.6);
    const flag = b.flags.find((f) => f.kind === "cap-unmet");
    expect(flag?.title).toMatch(/20% cap leaves 60% unplaced/);
    expect(flag?.detail).toMatch(/cap of 50% would place all of it/);
  });

  it("does not flag the cap when everything is placed", () => {
    const b = buildBasket(parsePrefs("robotics and AI, max 25%", stocks), stocks);
    expect(b.flags.some((f) => f.kind === "cap-unmet")).toBe(false);
  });

  it("flags an unavailable company and leaves it out", () => {
    const b = buildBasket(parsePrefs("robotics including Boston Dynamics", stocks), stocks);
    expect(b.flags.some((f) => f.kind === "unavailable" && /Boston Dynamics/.test(f.title))).toBe(true);
  });

  it("drops excluded groups and says so", () => {
    const b = buildBasket(parsePrefs("robotics, no automakers", stocks), stocks);
    expect(b.holdings.some((h) => h.symbol === "TSLA")).toBe(false);
    expect(b.flags.some((f) => f.kind === "excluded" && /TSLA/.test(f.title))).toBe(true);
  });

  it("returns all cash with a flag when nothing is recognised", () => {
    const b = buildBasket(parsePrefs("something vague", stocks), stocks);
    expect(b.holdings).toEqual([]);
    expect(b.cash).toBe(1);
    expect(b.flags[0].kind).toBe("no-theme");
  });

  it("leaves out stocks with no price", () => {
    const priced = stocks.filter((s) => s.price != null);
    const target = priced[0].symbol;
    const withoutPrice = stocks.map((s) => (s.symbol === target ? { ...s, price: null } : s));
    const b = buildBasket(prefs({ named: [target, priced[1].symbol] }), withoutPrice);
    expect(b.holdings.map((h) => h.symbol)).not.toContain(target);
    expect(b.flags.some((f) => f.kind === "no-price")).toBe(true);
  });
});

/** Builds positions worth `weights` of a $1,000 index at price 1, then moves prices. */
function book(weights: Record<string, number>, cashWeight: number) {
  const positions: Position[] = Object.entries(weights).map(([symbol, w]) => ({ symbol, units: w * 1000, target: w }));
  const prices = Object.fromEntries(Object.keys(weights).map((s) => [s, 1]));
  return { positions, cash: cashWeight * 1000, prices };
}

describe("checkMandate", () => {
  const start = () => book({ A: 0.25, B: 0.25, C: 0.25, D: 0.2 }, 0.05);

  it("returns nothing while every holding is within cap plus tolerance", () => {
    const { positions, cash, prices } = start();
    expect(checkMandate(positions, cash, prices, mandate())).toBeNull();
    // A small drift inside the 1% tolerance is not a breach.
    expect(checkMandate(positions, cash, { ...prices, A: 1.03 }, mandate())).toBeNull();
  });

  it("returns nothing when a price is missing or not positive", () => {
    const { positions, cash, prices } = start();
    expect(checkMandate(positions, cash, { ...prices, A: 0 }, mandate())).toBeNull();
    const { A: _, ...missing } = prices;
    void _;
    expect(checkMandate(positions, cash, missing, mandate())).toBeNull();
  });

  it("trims only the over-cap holding back to exactly the cap", () => {
    const { positions, cash, prices } = start();
    const moved = { ...prices, A: 1.6 };
    const p = checkMandate(positions, cash, moved, mandate())!;
    expect(p.breaches.map((b) => b.symbol)).toEqual(["A"]);
    const sells = p.trades.filter((t) => t.side === "sell");
    expect(sells.map((t) => t.symbol)).toEqual(["A"]);

    const { nav, weights } = valueOf(positions, cash, moved);
    expect(sells[0].usd).toBeCloseTo((weights[0] - 0.25) * nav);
    expect(p.turnover).toBeCloseTo(weights[0] - 0.25);

    const after = applyProposal(positions, cash, moved, p);
    const v = valueOf(after.positions, after.cash, moved);
    expect(v.nav).toBeCloseTo(nav); // a rebalance moves value, it never creates or destroys it
    expect(v.weights[0]).toBeCloseTo(0.25);
    v.weights.forEach((w) => expect(w).toBeLessThanOrEqual(0.25 + 1e-9));
  });

  it("refills under-cap holdings by target weight and never pushes them over the cap", () => {
    const { positions, cash, prices } = start();
    const moved = { ...prices, A: 1.6 };
    const p = checkMandate(positions, cash, moved, mandate())!;
    const buys = p.trades.filter((t) => t.side === "buy");
    expect(buys.length).toBeGreaterThan(0);
    const after = applyProposal(positions, cash, moved, p);
    valueOf(after.positions, after.cash, moved).weights.forEach((w) => expect(w).toBeLessThanOrEqual(0.25 + 1e-9));
    const sold = sum(p.trades.filter((t) => t.side === "sell").map((t) => t.usd));
    expect(sum(buys.map((t) => t.usd)) + p.toCash).toBeCloseTo(sold);
  });

  it("tops up cash to the cash floor before buying", () => {
    const { positions, cash, prices } = start();
    const moved = { ...prices, A: 1.6 };
    const { nav } = valueOf(positions, cash, moved);
    const p = checkMandate(positions, cash, moved, mandate({ cashFloor: 0.1 }))!;
    const after = applyProposal(positions, cash, moved, p);
    expect(after.cash).toBeGreaterThanOrEqual(0.1 * nav - 1e-6);
  });

  it("needs approval when auto-trim is off", () => {
    const { positions, cash, prices } = start();
    const p = checkMandate(positions, cash, { ...prices, A: 1.6 }, mandate({ autoTrim: false }))!;
    expect(p.allowed).toBe(false);
    expect(p.blockedBy).toMatch(/creator approval/);
  });

  it("needs approval when the trim trades more than the automatic limit", () => {
    const { positions, cash, prices } = start();
    const p = checkMandate(positions, cash, { ...prices, A: 3 }, mandate({ maxAutoTrade: 0.05 }))!;
    expect(p.turnover).toBeGreaterThan(0.05);
    expect(p.allowed).toBe(false);
    expect(p.blockedBy).toMatch(/automatic limit/);
  });

  it("runs automatically inside the limit", () => {
    const { positions, cash, prices } = start();
    const p = checkMandate(positions, cash, { ...prices, A: 1.6 }, mandate())!;
    expect(p.allowed).toBe(true);
    expect(p.blockedBy).toBeNull();
  });
});

describe("a model's reading of a request", () => {
  it("adds its picks with their reasons and drops what it rules out", async () => {
    const { mergeReading } = await import("./interpret");
    const [first, second, third] = stocks.filter((s) => s.price);
    const prefs = mergeReading("companies building data centres, max 30% each", {
      themes: [], exclusions: [], maxWeightPercent: 40, cashPercent: 10, unavailable: [{ name: "CoreWeave", why: "Not tokenized on Base" }],
      picks: [{ symbol: first.symbol, fit: 3, why: "Builds the servers" }, { symbol: second.symbol, fit: 2, why: "Rents them out" },
        { symbol: third.symbol, fit: 1, why: "Loosely related" }, { symbol: "NOPE", fit: 3, why: "Not listed" }],
      avoid: [{ symbol: third.symbol, why: "Your rule: nothing loosely related." }],
    }, stocks);
    expect(prefs.maxWeight).toBe(0.3); // the typed percentage wins over the model's
    expect(prefs.cash).toBe(0.1);
    expect(prefs.picks?.map((p) => p.symbol)).toEqual([first.symbol, second.symbol]);
    const basket = buildBasket(prefs, stocks);
    expect(basket.holdings.map((h) => h.symbol).sort()).toEqual([first.symbol, second.symbol].sort());
    expect(basket.holdings.find((h) => h.symbol === first.symbol)?.why).toBe("Builds the servers");
    expect(basket.flags.some((f) => f.kind === "unavailable" && f.title.includes("CoreWeave"))).toBe(true);
    expect(basket.cash).toBeGreaterThanOrEqual(0.1 - 1e-9);
  });
});

describe("price history", () => {
  it("uses real closes when loaded, holds unlisted companies flat, and falls back to simulated paths", async () => {
    const { HISTORY_DAYS, hasRealHistory, loadHistory, stockPath } = await import("./history");
    expect(hasRealHistory()).toBe(false);
    const simulated = stockPath("NVDA");
    expect(simulated.at(-1)).toBe(1);
    const closes = Array.from({ length: HISTORY_DAYS }, (_, i) => 0.5 + (i + 1) / (2 * HISTORY_DAYS));
    loadHistory([{ symbol: "NVDA", history: closes }, { symbol: "ANT" }, { symbol: "TSLA", history: [1, 1] }]);
    expect(hasRealHistory()).toBe(true);
    expect(stockPath("NVDA")).toBe(closes);
    expect(new Set(stockPath("ANT"))).toEqual(new Set([1]));
    expect(new Set(stockPath("TSLA"))).toEqual(new Set([1])); // a history of the wrong length is ignored
    loadHistory([]);
    expect(stockPath("NVDA")).toEqual(simulated);
  });
});
