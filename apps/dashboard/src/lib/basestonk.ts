import { z } from "zod";
import type { Position } from "./engine";
import type { Stock } from "./universe";

/*
 * BaseStonk (basestonk.io) launches a coin on Base mainnet as a Uniswap v4 pool and can pay its holders dividends
 * in a basket of other tokens. An "index coin" is a coin whose dividend basket mirrors a Stockmix index.
 *
 * BaseStonk only prepares transactions: it returns unsigned calldata and a verdict of checks run against the
 * chain, and the creator's own wallet signs and sends. Its API is described at /api/v1/openapi.json.
 */

export const BASESTONK_API = "https://api.basestonk.io/api/v1";
export const BASESTONK_SITE = "https://basestonk.io";
export const BASE_CHAIN_ID = 8453;
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

/** BaseStonk's limits: a dividend basket holds at most 10 assets, and each trade fee is capped at 10%. */
export const MAX_BASKET_SLOTS = 10;
export const MAX_TRADE_FEE_BPS = 1000;
const FULL = 10_000;

export const coinUrl = (address: string) => `${BASESTONK_SITE}/tokens/${address}`;

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const hexData = z.string().regex(/^0x[0-9a-fA-F]*$/);
type Address = `0x${string}`;

/** What the wallet signs to open a BaseStonk session that may prepare transactions. It moves nothing. */
export function sessionTypedData(wallet: Address, expiresAt: number) {
  return {
    domain: { name: "BaseStonk", version: "1", chainId: BASE_CHAIN_ID },
    types: {
      Authorization: [
        { name: "action", type: "string" }, { name: "address", type: "address" },
        { name: "expiresAt", type: "uint256" }, { name: "detail", type: "string" },
      ],
    },
    primaryType: "Authorization",
    message: { action: "agent:session:prepare", address: wallet, expiresAt: BigInt(expiresAt), detail: "" },
  } as const;
}

/**
 * The launch form. `pairSymbol` picks between the two kinds of coin BaseStonk allows: null trades against USDC and
 * pays holders a dividend basket; a stock symbol trades against that stock's token, which can't carry dividends.
 */
export const launchForm = z.object({
  name: z.string().trim().min(1).max(64),
  symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/),
  marketCapUsd: z.number().positive().max(100_000_000),
  /** Charged on every buy and sell of the coin. */
  tradeFeeBps: z.number().int().min(0).max(MAX_TRADE_FEE_BPS),
  /** Share of the trade fees paid to the coin's holders as dividends; the creator keeps the rest. */
  holderShareBps: z.number().int().min(0).max(FULL),
  pairSymbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,14}$/).nullable(),
}).superRefine((form, context) => {
  if (form.pairSymbol && form.holderShareBps > 0) {
    context.addIssue({ code: "custom", path: ["holderShareBps"], message: "A coin paired with a stock can’t pay dividends." });
  }
  if (!form.pairSymbol && form.holderShareBps === 0) {
    context.addIssue({ code: "custom", path: ["holderShareBps"], message: "Share some of the fees with holders, or pair the coin with a stock." });
  }
  if (form.holderShareBps > 0 && form.tradeFeeBps === 0) {
    context.addIssue({ code: "custom", path: ["tradeFeeBps"], message: "Dividends come from the trade fee, so it can’t be 0%." });
  }
});
export type LaunchForm = z.infer<typeof launchForm>;

/** How the trade fee is divided. The two shares always total 100%. */
export function feeSplit(holderShareBps: number) {
  return { rewardsBps: holderShareBps, creatorBps: FULL - holderShareBps };
}

/** A ticker from the index's name: its letters and digits, upper case, at most 6. */
export function coinTicker(name: string) {
  const ticker = name.replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase();
  return ticker.length >= 2 ? ticker : "INDEX";
}

export class CoinError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export type BasketSlot = { symbol: string; token: Address; weightBps: number };

/**
 * The index's holdings as a dividend basket: the ten largest by target weight, with weights scaled so they total
 * exactly 100%. A holding is `unavailable` when it has no token on Base or BaseStonk doesn't accept it (`admitted`
 * lists the tokens it does, in lower case; leave it out to skip that check).
 */
export function dividendBasket(positions: Pick<Position, "symbol" | "target">[], stocks: Stock[], admitted?: ReadonlySet<string>) {
  const tokens = new Map(stocks.map((stock) => [stock.symbol, stock.address]));
  const usable = (symbol: string) => {
    const token = tokens.get(symbol);
    return !!token && address.safeParse(token).success && (!admitted || admitted.has(token.toLowerCase()));
  };
  const ranked = positions.filter((position) => position.target > 0).sort((a, b) => b.target - a.target);
  const unavailable = ranked.filter((position) => !usable(position.symbol)).map((position) => position.symbol);
  const kept = ranked.filter((position) => usable(position.symbol)).slice(0, MAX_BASKET_SLOTS);
  if (!kept.length) return { slots: [] as BasketSlot[], unavailable, holdings: ranked.length };
  const total = kept.reduce((sum, position) => sum + position.target, 0);
  const exact = kept.map((position) => position.target / total * FULL);
  const weights = exact.map(Math.floor);
  // Hand the basis points lost to rounding down to the holdings that lost the most.
  const byRemainder = exact.map((value, i) => ({ i, lost: value - weights[i] })).sort((a, b) => b.lost - a.lost);
  for (let left = FULL - weights.reduce((sum, weight) => sum + weight, 0), n = 0; left > 0; left--, n++) weights[byRemainder[n % byRemainder.length].i]++;
  const slots: BasketSlot[] = kept.map((position, i) => ({ symbol: position.symbol, token: tokens.get(position.symbol) as Address, weightBps: weights[i] }));
  return { slots, unavailable, holdings: ranked.length };
}

export type LaunchRequest = {
  chainId: number; name: string; symbol: string; pairToken: string; marketCapUsd: number; creator: string;
  buyTaxBps: number; sellTaxBps: number; rewardsBps?: number; basket?: { token: string; weightBps: number }[];
};

/**
 * The body of BaseStonk's `launch/prepare` for this index. With no pair stock the coin trades against USDC and
 * pays the index's basket; with one it trades against that stock's token and carries neither dividends nor a basket,
 * because BaseStonk's stock-token launcher has no field for them.
 */
export function launchRequest(input: {
  positions: Pick<Position, "symbol" | "target">[]; form: LaunchForm; stocks: Stock[]; creator: Address; admitted?: ReadonlySet<string>;
}): { request: LaunchRequest; basket: ReturnType<typeof dividendBasket> | null } {
  const { form, stocks, creator } = input;
  const common = {
    chainId: BASE_CHAIN_ID, name: form.name, symbol: form.symbol, marketCapUsd: form.marketCapUsd, creator,
    buyTaxBps: form.tradeFeeBps, sellTaxBps: form.tradeFeeBps,
  };
  if (form.pairSymbol) {
    const stock = stocks.find((candidate) => candidate.symbol === form.pairSymbol);
    if (!input.positions.some((position) => position.symbol === form.pairSymbol)) throw new CoinError("Pair the coin with a stock from this index.");
    if (!stock || !address.safeParse(stock.address).success) throw new CoinError(`${form.pairSymbol} has no token on Base to pair with.`);
    return { request: { ...common, pairToken: stock.address }, basket: null };
  }
  const basket = dividendBasket(input.positions, stocks, input.admitted);
  if (!basket.slots.length) throw new CoinError("None of this index’s stocks can be paid as a dividend on Base yet.");
  return {
    request: {
      ...common, pairToken: BASE_USDC, rewardsBps: feeSplit(form.holderShareBps).rewardsBps,
      basket: basket.slots.map(({ token, weightBps }) => ({ token, weightBps })),
    },
    basket,
  };
}

const unsignedTx = z.object({
  to: address, data: hexData, value: z.string().regex(/^\d+$/), chainId: z.number(), gas: z.string().regex(/^\d+$/).nullish(),
});
const verdictSchema = z.object({
  ok: z.boolean(),
  checks: z.array(z.object({ id: z.string(), ok: z.boolean(), detail: z.string() })),
});
const prepared = z.object({
  intent: z.looseObject({ token: address.optional() }),
  tx: unsignedTx,
  approvalTx: unsignedTx.nullish(),
  verdict: verdictSchema,
  expiresAtBlock: z.string().regex(/^\d+$/),
});
const refusal = z.object({
  error: z.object({ code: z.string().optional(), message: z.string(), retryAfter: z.number().optional() }),
});

export type UnsignedTx = z.infer<typeof unsignedTx>;
export type Verdict = z.infer<typeof verdictSchema>;
export type Prepared =
  | { ok: true; token: Address; tx: UnsignedTx; approvalTx: UnsignedTx | null; verdict: Verdict; expiresAtBlock: string }
  | { ok: false; status: number; message: string; verdict: Verdict | null; retryAfter?: number };

type Fetcher = typeof fetch;
const TIMEOUT = 20_000;

/**
 * Asks BaseStonk for the unsigned launch transaction. `bearer` is the creator's own BaseStonk session, so the coin
 * is prepared for their wallet and counted against their budget. A refusal comes back as `ok: false` with
 * BaseStonk's reason: either the failed check of a verdict (HTTP 422) or a plain error.
 */
export async function prepareLaunch(request: LaunchRequest, bearer: string, fetcher: Fetcher = fetch): Promise<Prepared> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetcher(`${BASESTONK_API}/agent/launch/prepare`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${bearer}` },
      body: JSON.stringify(request), signal: AbortSignal.timeout(TIMEOUT),
    });
    body = await response.json();
  } catch {
    return { ok: false, status: 503, message: "Couldn’t reach BaseStonk. Try again.", verdict: null };
  }
  const result = prepared.safeParse(body);
  if (result.success) {
    const { intent, tx, approvalTx, verdict, expiresAtBlock } = result.data;
    const failed = verdict.checks.find((check) => !check.ok);
    if (!response.ok || !verdict.ok || failed) {
      return { ok: false, status: response.ok ? 422 : response.status, message: failed?.detail ?? "BaseStonk’s checks didn’t pass.", verdict };
    }
    // A prepared launch must be something this wallet can sign on Base: anything else is refused, not forwarded.
    if (tx.chainId !== BASE_CHAIN_ID || (approvalTx && approvalTx.chainId !== BASE_CHAIN_ID) || !intent.token || tx.data.length <= 2) {
      return { ok: false, status: 502, message: "BaseStonk returned a launch this app can’t verify.", verdict };
    }
    return { ok: true, token: intent.token as Address, tx, approvalTx: approvalTx ?? null, verdict, expiresAtBlock };
  }
  const refused = refusal.safeParse(body);
  const status = response.ok ? 502 : response.status;
  if (status === 401) return { ok: false, status, message: "Your BaseStonk session expired. Sign again to continue.", verdict: null };
  if (status === 429) {
    const retryAfter = refused.success ? refused.data.error.retryAfter : undefined;
    return { ok: false, status, message: `BaseStonk is busy. Try again in ${retryAfter ? `${retryAfter} seconds` : "a moment"}.`, verdict: null, retryAfter };
  }
  return { ok: false, status, message: refused.success ? sentence(refused.data.error.message) : "BaseStonk couldn’t prepare this launch.", verdict: null };
}

const sentence = (text: string) => {
  const trimmed = text.trim();
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}${/[.!?]$/.test(trimmed) ? "" : "."}`;
};

async function read(path: string, init: RequestInit = {}, fetcher: Fetcher = fetch) {
  const response = await fetcher(`${BASESTONK_API}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`BaseStonk ${path} answered ${response.status}`);
  return response.json() as Promise<unknown>;
}

/** The wallet a BaseStonk session belongs to, or null if the bearer isn't a wallet's session. */
export async function sessionWallet(bearer: string, fetcher: Fetcher = fetch) {
  const body = await read("/agent/whoami", { headers: { authorization: `Bearer ${bearer}` } }, fetcher);
  const who = z.object({ identity: z.literal("wallet"), wallet: address }).safeParse(body);
  return who.success ? who.data.wallet.toLowerCase() as Address : null;
}

const tokenRecord = z.object({
  token: z.object({ address, name: z.string(), symbol: z.string(), creator: address }),
});

/** BaseStonk's record of a launched coin, or null if it has none. `tx` lets it index a launch it hasn't reached yet. */
export async function launchedCoin(token: string, tx?: string, fetcher: Fetcher = fetch) {
  const body = await read(`/launchpad/tokens/${token}?chain=base${tx ? `&tx=${tx}` : ""}`, {}, fetcher);
  const record = tokenRecord.safeParse(body);
  return record.success ? record.data.token : null;
}

const facts = z.object({
  token: z.object({ holders: z.number(), marketCapUsd: z.number(), priceUsd: z.number(), change24hPct: z.number() }),
});
const creatorSummary = z.object({
  tokens: z.array(z.object({ address, feesUsd: z.number(), earnedUsd: z.number().nullable() })),
});

export type CoinStats = {
  priceUsd: number; marketCapUsd: number; holders: number; change24hPct: number;
  /** What the creator's wallet has earned from this coin's trade fees; null when BaseStonk can't tell. */
  creatorFeesUsd: number | null;
};

/** Live figures for a coin, or null while BaseStonk hasn't indexed it yet. */
export async function coinStats(token: string, creator: string, fetcher: Fetcher = fetch): Promise<CoinStats | null> {
  const [snapshot, summary] = await Promise.all([
    read(`/launchpad/tokens/${token}/facts?chain=base`, {}, fetcher),
    read(`/launchpad/creators/${creator}/summary?chain=base`, {}, fetcher).catch(() => null),
  ]);
  const parsed = facts.safeParse(snapshot);
  if (!parsed.success) return null;
  const earned = creatorSummary.safeParse(summary);
  const row = earned.success ? earned.data.tokens.find((item) => item.address.toLowerCase() === token.toLowerCase()) : undefined;
  return { ...parsed.data.token, creatorFeesUsd: row?.earnedUsd ?? null };
}

/** Addresses (lower case) BaseStonk accepts in a dividend basket on Base. */
export async function basketAssets(fetcher: Fetcher = fetch) {
  const body = await read("/launchpad/basket-assets/base?limit=1", {}, fetcher);
  const menu = z.object({ registered: z.array(z.object({ address })) }).parse(body);
  return menu.registered.map((asset) => asset.address.toLowerCase());
}
