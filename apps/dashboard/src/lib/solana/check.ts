import { compactUsd, pct } from "@/lib/format";
import type { SolanaStock, Verdict } from "./types";

export const MIN_LIQUIDITY = 10_000;
export const DEEP_LIQUIDITY = 100_000;
export const MAX_PRICE_GAP = 0.03;

export const gap = (price: number, reference: number) => price / reference - 1;

/** Whether this token should be bought right now, and the reason in words a first-time buyer understands. */
export function verdictFor(stock: Pick<SolanaStock, "price" | "marketPrice" | "pool" | "controls">): { verdict: Verdict; reason: string } {
  const { controls, pool, marketPrice, price } = stock;
  if (controls?.paused) return { verdict: "blocked", reason: "The issuer has paused this token." };
  if (!controls || !pool) return { verdict: "unchecked", reason: "Its market can’t be checked right now." };
  if (pool.liquidity < MIN_LIQUIDITY)
    return { verdict: "blocked", reason: `Only ${compactUsd(pool.liquidity)} is available to trade against.` };
  const off = gap(pool.price, marketPrice ?? price);
  if (off > MAX_PRICE_GAP) return { verdict: "blocked", reason: `It costs ${pct(off)} more here than elsewhere.` };
  if (pool.liquidity < DEEP_LIQUIDITY)
    return { verdict: "thin", reason: `A small market: large orders will move the price.` };
  return { verdict: "ok", reason: "Deep market and a fair price." };
}

export const canBuy = (verdict: Verdict) => verdict === "ok" || verdict === "thin";

/** What one share costs in a quote of `usdc` dollars for `outAmount` raw units. */
export function quotedPrice(usdc: number, outAmount: string, controls: { decimals: number; multiplier: number }) {
  const shares = (Number(outAmount) / 10 ** controls.decimals) * controls.multiplier;
  return { shares, price: usdc / shares };
}
