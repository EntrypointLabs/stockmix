import { createPublicClient, http, keccak256, toHex, type Address } from "viem";
import { mandateFactoryAbi, mandateVaultAbi } from "@mandate/contracts/abi";
import { chain as appChain, deployment, rpcUrl } from "./network";
import type { ChainReader } from "./vault-access";

/** The deployment the agent API prepares transactions for: the app's own. The live one has no vaults. */
export const agentDeployment = { chainId: appChain.id as number, factory: deployment.factory, usdc: deployment.usdc };

type Reader = Pick<ChainReader, "readContract">;

let client: Reader | undefined;
function reader(): Reader {
  client ??= createPublicClient({
    chain: appChain, transport: http(rpcUrl, { timeout: 6_000, retryCount: 1 }),
  }) as unknown as Reader;
  return client;
}

export type VaultQuote = { vault: Address; creator: Address; sharePrice: bigint; feeBps: number };

/** The vault published for `indexId` with what a buy needs to be priced, or null when the index has no vault. */
export async function readVaultQuote(indexId: string, chain: Reader = reader()): Promise<VaultQuote | null> {
  const { factory } = agentDeployment;
  if (!factory) return null;
  const vault = await chain.readContract({
    address: factory, abi: mandateFactoryAbi, functionName: "vaultOf", args: [keccak256(toHex(indexId))],
  }) as Address;
  if (/^0x0{40}$/i.test(vault)) return null;
  const contract = { address: vault, abi: mandateVaultAbi } as const;
  const [creator, sharePrice, feeBps] = await Promise.all([
    chain.readContract({ ...contract, functionName: "creator" }) as Promise<Address>,
    chain.readContract({ ...contract, functionName: "sharePrice" }) as Promise<bigint>,
    chain.readContract({ ...contract, functionName: "feeBps" }) as Promise<bigint | number>,
  ]);
  return { vault, creator, sharePrice, feeBps: Number(feeBps) };
}

/** A vault counts only when its on-chain creator is one of the index's known publishers (see `checkVaultShares`). */
export const publishedBy = (quote: VaultQuote, publishers: readonly string[]) =>
  publishers.some((publisher) => publisher.toLowerCase() === quote.creator.toLowerCase());
