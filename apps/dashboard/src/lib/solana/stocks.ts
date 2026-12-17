import { hasCoinGeckoKey, rwaPrices, solanaMints, solanaPools, xstockMarkets, type CoinMarket } from "./coingecko";
import { mintControls } from "./rpc";
import type { SolanaStock } from "./types";

export const ticker = (symbol: string) => symbol.toUpperCase().replace(/X$/, "");

type Listed = CoinMarket & { current_price: number };

const listed = (coin: CoinMarket): coin is Listed =>
  Boolean(coin.current_price && coin.current_price > 0) && !coin.id.startsWith("wrapped-");

/** Every xStock on Solana that CoinGecko prices, with what is known about its market and its token. */
export async function getSolanaStocks(): Promise<SolanaStock[]> {
  const coins = (await xstockMarkets()).filter(listed);
  const mints = await solanaMints(coins.map((c) => c.id));
  const addresses = coins.flatMap((c) => mints[c.id] ?? []);
  const soft = <T>(work: Promise<T>, what: string) => work.catch((error: unknown) => {
    console.error(`solana: ${what} unavailable: ${error instanceof Error ? error.message : error}`);
    return {} as Partial<T>;
  });
  const [reference, controls, pools] = await Promise.all([
    soft(rwaPrices(), "RWA prices"),
    soft(mintControls(addresses), "mint accounts"),
    hasCoinGeckoKey() ? soft(solanaPools(addresses), "pool liquidity") : Promise.resolve({} as Awaited<ReturnType<typeof solanaPools>>),
  ]);
  return coins.filter((c) => mints[c.id]).map((coin) => {
    const address = mints[coin.id];
    const symbol = ticker(coin.symbol);
    return {
      symbol,
      token: `${symbol}x`,
      name: coin.name.replace(/\s+xStocks?$/i, ""),
      address,
      icon: coin.image,
      price: coin.current_price,
      coinId: coin.id,
      volume24h: coin.total_volume ?? 0,
      change24h: (coin.price_change_percentage_24h ?? 0) / 100,
      marketPrice: reference[symbol] ?? null,
      pool: pools[address] ?? null,
      controls: controls[address] ?? null,
    };
  });
}
