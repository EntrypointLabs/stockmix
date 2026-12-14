import { erc20Abi, parseEventLogs, type Address, type Log } from "viem";
import { STOCK_DECIMALS, USDC } from "./network";

/** One stock bought or sold as part of an index order. Amounts are raw token units, kept as strings in storage. */
export type Leg = {
  symbol: string; token: Address;
  /** What leaves the wallet: USDC for a buy (the creator fee comes on top), the stock for a sell. */
  amountIn: string;
  fee: string;
  /** The stock's own price when the order was reviewed. */
  price: number;
  /** What the review's live quote returned. */
  quoted: string;
  /** This leg's part of the position being sold, 0 to 1. */
  share?: number;
  /** Sells everything left, so nothing of this stock stays in the position. */
  last?: boolean;
};

export type SwapReview = {
  id: string; side: "buy" | "sell";
  /** USDC spent on stocks for a buy; USDC expected back for a sell. */
  cents: number;
  feeCents: number;
  /** The index's cash part of a buy, which stays in the wallet as USDC. */
  cashCents: number;
  /** What the stocks are worth at their own prices. The gap from `cents` is the cost of trading. */
  valueCents: number;
  /** `spend` is what the router must be allowed to take. `symbol` is missing for a holding the reader can't see yet. */
  legs: { symbol?: string; cents: number; spend: { token: Address; amount: string } }[];
  /** Stocks nobody will buy right now, left out of a sell. */
  skipped: string[];
};

export const CENT = BigInt(10_000);
export const toCents = (usdc: bigint) => Math.round(Number(usdc) / Number(CENT));
export const tokenUsd = (raw: bigint, price: number) => Number(raw) / 10 ** STOCK_DECIMALS * price;

/** A trade smaller than this per stock costs more to route than it's worth. */
export const MIN_LEG_CENTS = 25;

/** Splits `cents` over the stocks by weight. The part for cash isn't spent: it stays in the wallet. */
export function splitBuy(cents: number, weights: number[], feeBps: number) {
  const total = BigInt(cents) * CENT;
  return weights.map((weight) => {
    const amountIn = total * BigInt(Math.round(weight * 1e9)) / BigInt(1e9);
    return { amountIn, fee: amountIn * BigInt(feeBps) / BigInt(10_000) };
  });
}

/** The raw amount of each lot to sell for `fraction` of a position: all of it at 1, so no dust is left. */
export const splitSell = (amounts: bigint[], fraction: number) =>
  amounts.map((amount) => fraction >= 1 ? amount : amount * BigInt(Math.floor(fraction * 1e9)) / BigInt(1e9));

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * What a mined transaction did for `wallet`, from its Transfer logs: USDC and stock moved between the wallet and
 * anyone else. Null unless it went through the router and traded in the direction of `side`.
 */
export function readFill(input: { side: "buy" | "sell"; wallet: Address; token: Address; router: Address; feeReceiver?: Address | null; logs: Log[] }) {
  if (!input.logs.some((log) => same(log.address, input.router))) return null;
  let usdc = BigInt(0), stock = BigInt(0), fee = BigInt(0);
  for (const { address, args } of parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: input.logs })) {
    const out = same(args.from, input.wallet), into = same(args.to, input.wallet);
    if (out === into) continue;
    if (same(address, USDC)) {
      usdc += into ? args.value : -args.value;
      if (out && input.feeReceiver && same(args.to, input.feeReceiver)) fee += args.value;
    } else if (same(address, input.token)) stock += into ? args.value : -args.value;
  }
  const zero = BigInt(0);
  if (input.side === "buy") return usdc < zero && stock > zero ? { usdc: -usdc - fee, fee, stock } : null;
  return usdc > zero && stock < zero ? { usdc, fee: zero, stock: -stock } : null;
}
export type Fill = NonNullable<ReturnType<typeof readFill>>;

/** Whether a fill is the trade that was planned, rather than some other swap the person made with the same wallet. */
export function fitsLeg(side: "buy" | "sell", leg: Leg, fill: Fill) {
  const near = (actual: bigint, planned: bigint) => actual <= planned && actual * BigInt(100) >= planned * BigInt(99);
  return side === "buy" ? fill.fee >= BigInt(leg.fee) && near(fill.usdc, BigInt(leg.amountIn)) : near(fill.stock, BigInt(leg.amountIn));
}
