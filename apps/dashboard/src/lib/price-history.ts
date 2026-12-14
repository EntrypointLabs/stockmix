import { cacheLife } from "next/cache";
import { HISTORY_DAYS } from "./history";

/** Tokens whose underlying company isn't publicly traded, so there is no market history to fetch. */
const PRIVATE = new Set(["ANT", "SPCX"]);
/** The most symbols the source accepts in one request. */
const BATCH = 20;

export type Closes = { close: number; history?: number[] };

const tickerOf = (symbol: string) => symbol.replace(".", "-");

/** The latest close, and the last `HISTORY_DAYS` closes as multiples of it (so the last point is 1). */
export function readCloses(series: unknown): Closes | null {
  if (!Array.isArray(series)) return null;
  const closes = series.filter((value): value is number => typeof value === "number" && value > 0);
  if (!closes.length) return null;
  const close = closes[closes.length - 1];
  if (closes.length < 20) return { close };
  const path = closes.slice(-HISTORY_DAYS).map((value) => +(value / close).toFixed(5));
  // A short history (a recent listing) is held flat at its first close before that.
  return { close, history: [...new Array<number>(HISTORY_DAYS - path.length).fill(path[0]), ...path] };
}

async function fetchBatch(symbols: string[]): Promise<[string, Closes][]> {
  const tickers = symbols.map((symbol) => encodeURIComponent(tickerOf(symbol))).join(",");
  const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/spark?symbols=${tickers}&range=6mo&interval=1d`, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; index-backtest)" }, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`price history: ${response.status}`);
  const body = await response.json() as Record<string, { close?: unknown } | undefined>;
  return symbols.flatMap((symbol) => {
    const closes = readCloses(body[tickerOf(symbol)]?.close);
    return closes ? [[symbol, closes] as [string, Closes]] : [];
  });
}

/** Daily closes of each listed stock's underlying share, refreshed every 15 minutes. */
export async function getCloses(symbols: string[]): Promise<Record<string, Closes>> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 900, expire: 86_400 });
  const listed = symbols.filter((symbol) => !PRIVATE.has(symbol));
  const batches = Array.from({ length: Math.ceil(listed.length / BATCH) }, (_, i) => listed.slice(i * BATCH, (i + 1) * BATCH));
  const results = await Promise.allSettled(batches.map(fetchBatch));
  const found = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  // Throwing keeps an outage out of the cache, so the next request tries again.
  if (listed.length && !found.length) throw new Error("price history: no data");
  return Object.fromEntries(found);
}
