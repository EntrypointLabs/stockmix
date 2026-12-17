import { buildBasket, type Basket, type Prefs } from "@/lib/engine";
import { verdictFor } from "./check";
import type { SolanaStock } from "./types";

/** The basket builder, limited to tokens whose check doesn't rule them out, saying which ones it left out and why. */
export function solanaBasket(prefs: Prefs, stocks: SolanaStock[]): Basket {
  const blocked = new Map(stocks.flatMap((s) => {
    const { verdict, reason } = verdictFor(s);
    return verdict === "blocked" ? [[s.symbol, { name: s.name, reason }] as const] : [];
  }));
  const allowed = (symbol: string) => !blocked.has(symbol);
  const basket = buildBasket({ ...prefs, named: prefs.named.filter(allowed) }, stocks.filter((s) => allowed(s.symbol)));
  const leftOut = buildBasket(prefs, stocks).holdings.flatMap(({ symbol }) => {
    const found = blocked.get(symbol);
    return found ? [{ kind: "excluded" as const, title: `Left out ${found.name}`, detail: found.reason }] : [];
  });
  return {
    ...basket,
    flags: [...leftOut, ...basket.flags.map((flag) => ({ ...flag, detail: flag.detail.replace("tokenized on Base", "tokenized on Solana") }))],
  };
}

/** What one dollar put into the basket was worth on each day, or null when a holding has no history. */
export function basketHistory(holdings: { symbol: string; weight: number }[], cash: number, histories: Record<string, number[]>) {
  const series = holdings.map((h) => histories[h.symbol]);
  if (!holdings.length || series.some((s) => !s || s.length < 2)) return null;
  const days = Math.min(...series.map((s) => s.length));
  const recent = series.map((s) => s.slice(-days));
  return Array.from({ length: days }, (_, day) =>
    holdings.reduce((sum, h, i) => sum + h.weight * (recent[i][day] / recent[i][0]), cash));
}
