import type { Position } from "./engine";

export const HISTORY_DAYS = 90;

function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cache = new Map<string, number[]>();
let real: Record<string, number[]> = {};

/**
 * Supplies real daily closes (see `price-history.ts`), carried on the stock list. Call before computing a series,
 * on the server and in the browser alike, so both draw the same chart.
 */
export function loadHistory(stocks: { symbol: string; history?: number[] }[]) {
  const next = Object.fromEntries(stocks.flatMap((s) => s.history?.length === HISTORY_DAYS ? [[s.symbol, s.history]] : []));
  if (Object.keys(next).length || Object.keys(real).length) real = next;
}

/** True when charts are a backtest on real closes rather than the simulated random walk. */
export const hasRealHistory = () => Object.keys(real).length > 0;
const FLAT = new Array<number>(HISTORY_DAYS).fill(1);
/** How to label a chart: a backtest on real closes, or simulated. */
export const historyLabel = () => hasRealHistory() ? "Backtest" : "Simulated";

/**
 * Price path for a stock as multiples of today's live price, so the last point is always 1: real daily closes
 * when they're loaded, otherwise a repeatable random walk.
 */
export function stockPath(symbol: string): number[] {
  // With real history loaded, a stock without any (a company that isn't publicly traded) is held flat.
  if (hasRealHistory()) return real[symbol] ?? FLAT;
  const hit = cache.get(symbol);
  if (hit) return hit;
  const rand = seeded(symbol);
  const drift = (rand() - 0.35) * 0.004;
  const vol = 0.012 + rand() * 0.018;
  const path = [1];
  for (let i = 1; i < HISTORY_DAYS; i++) {
    const shock = (rand() + rand() + rand() - 1.5) * vol * 1.6;
    path.unshift(path[0] / (1 + drift + shock));
  }
  cache.set(symbol, path);
  return path;
}

export function stockSeries(symbol: string, livePrice: number, todayFactor = 1): number[] {
  const path = stockPath(symbol);
  return path.map((m, i) => m * livePrice * (i === path.length - 1 ? todayFactor : 1));
}

/** Value of one index token on each past day, holding today's units throughout. */
export function indexSeries(
  positions: Position[],
  cash: number,
  live: Record<string, number>,
  shocks: Record<string, number>,
): number[] {
  const out = new Array<number>(HISTORY_DAYS).fill(cash);
  for (const p of positions) {
    const series = stockSeries(p.symbol, live[p.symbol] ?? 0, shocks[p.symbol] ?? 1);
    for (let i = 0; i < HISTORY_DAYS; i++) out[i] += p.units * series[i];
  }
  return out;
}

export const change = (series: number[], days: number) => {
  const from = series[Math.max(0, series.length - 1 - days)];
  return from ? series[series.length - 1] / from - 1 : 0;
};
