import type { Address } from "viem";
import { base, baseSepolia } from "viem/chains";
import mainnet from "@mandate/contracts/deployments/8453.json";
import testnet from "@mandate/contracts/deployments/84532.json";

/**
 * Real money on Base when NEXT_PUBLIC_STOCKMIX_LIVE is 1; otherwise test balances and Base Sepolia. When live, a buy
 * swaps the buyer's own USDC for the stocks in the index and no contract of ours is involved, so everything that
 * needs one (vaults, gift cards, Uniswap pools) is off.
 */
export const LIVE = process.env.NEXT_PUBLIC_STOCKMIX_LIVE === "1";

type Deployment = {
  factory: Address | null; usdc: Address | null; cards?: Address | null; pools?: Address | null; oracle: Address | null;
  publisher?: Address | null; deployer?: Address | null; stocks: Record<string, Address>;
};

export const deployment = (LIVE ? mainnet : testnet) as unknown as Deployment;
export const chain = LIVE ? base : baseSepolia;
export const rpcUrl = (LIVE ? process.env.NEXT_PUBLIC_BASE_RPC_URL : process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL) || undefined;

/** USDC on Base mainnet, which real buys spend and real sells pay out. */
export const USDC = mainnet.usdc as Address;
/** KyberSwap's MetaAggregationRouterV2: the only contract a live trade approves or calls. */
export const ROUTER: Address = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
/** Every Coinbase tokenized stock on Base uses 8 decimals. */
export const STOCK_DECIMALS = 8;
