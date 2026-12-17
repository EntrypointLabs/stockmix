import { cacheLife } from "next/cache";
import type { Market } from "./types";

export const hasCoinGeckoKey = () => Boolean(process.env.COINGECKO_API_KEY);

/** Demo and paid keys look alike but use different hosts; CoinGecko says which one a key belongs to. */
const WRONG_HOST_FOR_PAID_KEY = 10010;
let paid = false;

async function coingecko<T>(path: string): Promise<T> {
  const key = process.env.COINGECKO_API_KEY;
  const base = paid ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  const response = await fetch(`${base}${path}`, {
    headers: {
      accept: "application/json",
      "user-agent": "stockmix",
      ...(key ? { [paid ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: key } : {}),
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error_code?: number } | null;
    if (!paid && body?.error_code === WRONG_HOST_FOR_PAID_KEY) {
      paid = true;
      return coingecko<T>(path);
    }
    throw new Error(`CoinGecko answered ${response.status} for ${path.split("?")[0]}`);
  }
  return response.json() as Promise<T>;
}

/** Solana mint address of every CoinGecko coin that has one. */
export async function solanaMints(ids: string[]): Promise<Record<string, string>> {
  "use cache";
  cacheLife("days");
  const wanted = new Set(ids);
  const coins = await coingecko<{ id: string; platforms?: { solana?: string } }[]>("/coins/list?include_platform=true");
  return Object.fromEntries(coins.filter((c) => wanted.has(c.id) && c.platforms?.solana).map((c) => [c.id, c.platforms!.solana!]));
}

export type CoinMarket = {
  id: string; symbol: string; name: string; image: string | null;
  current_price: number | null; total_volume: number | null; price_change_percentage_24h: number | null;
};

export async function xstockMarkets(): Promise<CoinMarket[]> {
  "use cache";
  cacheLife("minutes");
  return coingecko<CoinMarket[]>("/coins/markets?vs_currency=usd&category=xstocks-ecosystem&order=volume_desc&per_page=250");
}

/** Price of each tokenized company across all issuers, keyed by ticker, from CoinGecko's RWA data. */
export async function rwaPrices(): Promise<Record<string, number>> {
  "use cache";
  cacheLife("minutes");
  const rows = await coingecko<{ symbol: string; asset_type: string; tokenized_market_data?: { current_price?: number | null } }[]>(
    "/rwas/markets?vs_currency=usd&per_page=250");
  const prices: Record<string, number> = {};
  for (const row of rows) {
    const price = row.tokenized_market_data?.current_price;
    if (row.asset_type !== "commodity" && price) prices[row.symbol.toUpperCase()] ??= price;
  }
  return prices;
}

type OnchainTokens = {
  data: { attributes: { address: string; price_usd: string | null; total_reserve_in_usd: string | null; volume_usd?: { h24?: string | null } } }[];
};

export function parseOnchainTokens(body: OnchainTokens): Record<string, Market> {
  const out: Record<string, Market> = {};
  for (const { attributes: a } of body.data) {
    if (!a.price_usd || a.total_reserve_in_usd === null) continue;
    out[a.address] = { price: Number(a.price_usd), liquidity: Number(a.total_reserve_in_usd), volume24h: Number(a.volume_usd?.h24 ?? 0) };
  }
  return out;
}

/** Pool price and liquidity on Solana. CoinGecko serves these only to requests with an API key. */
export async function solanaPools(mints: string[]): Promise<Record<string, Market>> {
  "use cache";
  cacheLife("minutes");
  const batches = Array.from({ length: Math.ceil(mints.length / 30) }, (_, i) => mints.slice(i * 30, i * 30 + 30));
  const pages = await Promise.all(batches.map((batch) =>
    coingecko<OnchainTokens>(`/onchain/networks/solana/tokens/multi/${batch.join(",")}`)));
  return Object.assign({}, ...pages.map(parseOnchainTokens));
}

export async function dailyPrices(id: string, days: number): Promise<number[]> {
  "use cache";
  cacheLife("hours");
  const body = await coingecko<{ prices: [number, number][] }>(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}&interval=daily`);
  return body.prices.map(([, price]) => price);
}
