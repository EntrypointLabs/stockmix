import { cacheLife } from "next/cache";
import { getCloses, type Closes } from "./price-history";
import snapshot from "./stocks.snapshot.json";
import { PROFILES, type Stock } from "./universe";

type ApiToken = {
  symbol: string;
  name: string;
  contract_address: string;
  nav_price?: number;
  icon_url?: string;
  multiplier?: number;
};

/** `multiplier` is how many shares one token stands for, which grows as dividends are reinvested. */
type Quote = Stock & { multiplier: number };

/**
 * Every listed stock with a price and its history: Coinbase's live price where it publishes one, otherwise the
 * underlying share's latest close.
 */
export async function getStocks(): Promise<Stock[]> {
  const quotes = await getQuotes();
  const closes = await getCloses(quotes.map((stock) => stock.symbol)).catch(() => ({} as Record<string, Closes>));
  return quotes.map(({ multiplier, ...stock }) => {
    const found = closes[stock.symbol];
    if (!found) return stock;
    return {
      ...stock,
      ...(stock.price === null && { price: +(found.close * multiplier).toFixed(4), lastClose: true }),
      ...(found.history && { history: found.history }),
    };
  });
}

/** The same list with history for the most used stocks only. Pages fetch the rest from `/api/history` as needed. */
export const forPage = (stocks: Stock[]) =>
  stocks.map((stock) => PROFILES[stock.symbol] || !stock.history ? stock : { ...stock, history: undefined });

/** Live Coinbase prices, refreshed about once a minute. Falls back to the bundled snapshot if the API is unreachable. */
async function getQuotes(): Promise<Quote[]> {
  "use cache";
  cacheLife("minutes");
  try {
    const res = await fetch("https://api.coinbase.com/v1/tokenized-stocks?page_size=500", { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(String(res.status));
    const { tokens } = (await res.json()) as { tokens: ApiToken[] };
    return tokens.map((t) => ({
      symbol: t.symbol.replace(/c$/, ""),
      token: t.symbol,
      name: t.name,
      address: t.contract_address,
      price: t.nav_price ?? null,
      icon: t.icon_url ?? null,
      multiplier: t.multiplier ?? 1,
    }));
  } catch {
    return (snapshot as Stock[]).map((stock) => ({ ...stock, multiplier: 1 }));
  }
}
