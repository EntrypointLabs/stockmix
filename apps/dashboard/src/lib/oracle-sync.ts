import { createPublicClient, createWalletClient, http, parseUnits, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { mockOracleAbi } from "@mandate/contracts/abi";
import deployment from "@mandate/contracts/deployments/84532.json";
import { getStocks } from "./stocks";

/*
 * Keeps the testnet price oracle in step with live Coinbase prices, so a vault's value tracks the app's.
 * The oracle is owned by the deployer key, which the server holds as MANDATE_PUBLISHER_KEY. A sync only sends a
 * transaction when a price has drifted by more than DRIFT, so calling it often costs nothing.
 */

const DRIFT = 0.0025;
const config = deployment as unknown as { oracle: Address | null; deployer?: Address | null; stocks: Record<string, Address> };

export type OracleSync = { status: "off" | "fresh" | "updated"; updated: number; hash?: Hex };

/** Prices that differ from the oracle by more than DRIFT, as [token, price18] pairs. */
export function stalePrices(live: Map<string, number>, onchain: Map<string, bigint>, stocks = config.stocks) {
  const stale: [Address, bigint][] = [];
  for (const [symbol, token] of Object.entries(stocks)) {
    const price = live.get(symbol);
    if (!price || !(price > 0)) continue;
    const next = parseUnits(price.toFixed(8), 18);
    const current = onchain.get(symbol) ?? BigInt(0);
    const gap = next > current ? next - current : current - next;
    if (current === BigInt(0) || Number(gap) / Number(current) > DRIFT) stale.push([token, next]);
  }
  return stale;
}

let running: Promise<OracleSync> | null = null;

export function syncOracle(): Promise<OracleSync> {
  running ??= run().finally(() => { running = null; });
  return running;
}

async function run(): Promise<OracleSync> {
  const key = process.env.MANDATE_PUBLISHER_KEY;
  if (!config.oracle || !key || !/^0x[0-9a-fA-F]{64}$/.test(key)) return { status: "off", updated: 0 };
  const account = privateKeyToAccount(key as Hex);
  if (config.deployer && account.address.toLowerCase() !== config.deployer.toLowerCase()) return { status: "off", updated: 0 };

  const transport = http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || undefined);
  const client = createPublicClient({ chain: baseSepolia, transport });
  const symbols = Object.keys(config.stocks);
  const [stocks, prices] = await Promise.all([
    getStocks(),
    Promise.all(symbols.map((symbol) => client.readContract({
      address: config.oracle!, abi: mockOracleAbi, functionName: "priceOf", args: [config.stocks[symbol]],
    }))),
  ]);
  const live = new Map(stocks.filter((stock) => stock.price).map((stock) => [stock.symbol, stock.price!]));
  const stale = stalePrices(live, new Map(symbols.map((symbol, i) => [symbol, prices[i]])));
  if (!stale.length) return { status: "fresh", updated: 0 };

  const wallet = createWalletClient({ account, chain: baseSepolia, transport });
  const hash = await wallet.writeContract({
    address: config.oracle, abi: mockOracleAbi, functionName: "setPrices",
    args: [stale.map(([token]) => token), stale.map(([, price]) => price)],
  });
  await client.waitForTransactionReceipt({ hash });
  return { status: "updated", updated: stale.length, hash };
}
