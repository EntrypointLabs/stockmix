import { cacheLife } from "next/cache";
import type { Address } from "viem";
import { findRoute } from "./kyber";
import { USDC } from "./network";
import { tokenUsd } from "./swaps";
import type { Stock } from "./universe";

/**
 * The most a live quote may be worse than the stock's own price. A last close can be days old, so it gets more room
 * than a live price.
 */
export const maxGap = (stock: Pick<Stock, "lastClose">) => stock.lastClose ? 0.06 : 0.03;
const PROBE = BigInt(100_000_000);

/** Whether $100 of the stock can be bought and sold again now, each close to its own price. */
export async function isTradable(token: Address, price: number, gap: number): Promise<boolean> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 600, expire: 3_600 });
  const buy = await findRoute(USDC, token, PROBE);
  if (!buy || tokenUsd(buy.amountOut, price) < 100 * (1 - gap)) return false;
  const sell = await findRoute(token, USDC, buy.amountOut);
  return !!sell && Number(sell.amountOut) / 1e6 >= 100 * (1 - 2 * gap);
}

/** Runs `task` over `items`, a few at a time so the route service doesn't turn us away. */
export async function pooled<T, R>(items: T[], task: (item: T) => Promise<R>, size = 4): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const at = next++; results[at] = await task(items[at]); }
  }));
  return results;
}
