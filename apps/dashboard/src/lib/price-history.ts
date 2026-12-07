import { cacheLife } from "next/cache";
import { HISTORY_DAYS } from "./history";
import { PROFILES } from "./universe";

/** Tokens whose underlying company isn't publicly traded, so there is no market history to fetch. */
const PRIVATE = new Set(["ANT", "SPCX"]);

type Chart = { chart?: { result?: { indicators?: { adjclose?: { adjclose?: (number | null)[] }[]; quote?: { close?: (number | null)[] }[] } }[] } };

async function closes(ticker: string): Promise<number[] | null> {
  const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=6mo&interval=1d`, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; index-backtest)" }, signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return null;
  const indicators = (await response.json() as Chart).chart?.result?.[0]?.indicators;
  const series = (indicators?.adjclose?.[0]?.adjclose ?? indicators?.quote?.[0]?.close ?? [])
    .filter((value): value is number => typeof value === "number" && value > 0);
  return series.length >= 20 ? series : null;
}

/**
 * The last `HISTORY_DAYS` daily closes of each listed stock's underlying share, as multiples of the latest close
 * (so the last point is 1). Refreshed a few times a day. Empty when the source can't be reached, and the app then
 * falls back to the simulated paths in `history.ts`.
 */
export async function getPriceHistory(): Promise<Record<string, number[]>> {
  "use cache";
  cacheLife("hours");
  const symbols = Object.keys(PROFILES).filter((symbol) => !PRIVATE.has(symbol));
  const results = await Promise.all(symbols.map((symbol) => closes(symbol).catch(() => null)));
  const history: Record<string, number[]> = {};
  symbols.forEach((symbol, i) => {
    const series = results[i]?.slice(-HISTORY_DAYS);
    if (!series) return;
    const last = series[series.length - 1];
    const path = series.map((close) => +(close / last).toFixed(5));
    // A short history (a recent listing) is held flat at its first close before that.
    history[symbol] = [...new Array<number>(HISTORY_DAYS - path.length).fill(path[0]), ...path];
  });
  return history;
}
