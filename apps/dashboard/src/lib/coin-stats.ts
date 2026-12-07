import { cacheLife } from "next/cache";
import { basketAssets, coinStats } from "./basestonk";

/** A coin's live figures from BaseStonk, shared by every reader for about a minute. */
export async function getCoinStats(token: string, creator: string) {
  "use cache";
  cacheLife("minutes");
  return coinStats(token, creator);
}

/** The tokens BaseStonk accepts in a dividend basket. The list changes rarely. */
export async function getBasketAssets() {
  "use cache";
  cacheLife("hours");
  return basketAssets();
}
