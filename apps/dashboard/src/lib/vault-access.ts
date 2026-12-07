import { createPublicClient, getAddress, http, keccak256, toHex, verifyMessage, type Address, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { createSiweMessage, generateSiweNonce } from "viem/siwe";
import { mandateFactoryAbi, mandateVaultAbi } from "@mandate/contracts/abi";
import deployment from "@mandate/contracts/deployments/84532.json";

/*
 * Server-side reads that let an on-chain buyer unlock a gated basket. Nothing here trusts the browser: the
 * wallet proves ownership by signing a message the server wrote, and share balances are read from Base Sepolia.
 */

type Deployment = { factory: Address | null; deployer?: Address | null };
const { factory, deployer } = deployment as unknown as Deployment;

/** The wallet that published Stockmix's own sample indexes on-chain; they have no owning account to link one. */
export const SAMPLE_PUBLISHER = deployer ?? null;

/** The subset of a viem public client used here, so tests can pass a stand-in. */
export type ChainReader = {
  readContract: (args: { address: Address; abi: readonly unknown[]; functionName: string; args?: readonly unknown[] }) => Promise<unknown>;
  verifyMessage: (args: { address: Address; message: string; signature: Hex }) => Promise<boolean>;
};

let client: ChainReader | undefined;
function reader(): ChainReader {
  client ??= createPublicClient({
    chain: baseSepolia, transport: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || undefined),
  }) as unknown as ChainReader;
  return client;
}

export const WALLET_CHALLENGE_MS = 10 * 60_000;

/** An EIP-4361 ("Sign in with Ethereum") message, so wallets show the site and warn on a mismatched domain. */
export function walletChallenge(input: { address: string; handle: string; domain: string; uri: string; now: number }) {
  return createSiweMessage({
    address: getAddress(input.address),
    chainId: baseSepolia.id,
    domain: input.domain,
    uri: input.uri,
    version: "1",
    nonce: generateSiweNonce(),
    issuedAt: new Date(input.now),
    expirationTime: new Date(input.now + WALLET_CHALLENGE_MS),
    statement: `Link this wallet to @${input.handle} on Stockmix, so baskets you hold through a vault unlock. ` +
      "This costs nothing and sends no transaction.",
  });
}

/** True when `signature` is `address` signing `message`: offline for ordinary wallets, on-chain (ERC-1271/6492) for smart wallets. */
export async function verifyWalletSignature(address: Address, message: string, signature: Hex, chain = reader()) {
  try {
    if (await verifyMessage({ address, message, signature })) return true;
  } catch {
    // Not an ordinary ECDSA signature; try the smart-wallet path.
  }
  try {
    return await chain.verifyMessage({ address, message, signature });
  } catch {
    return false;
  }
}

export type VaultCheck = "held" | "no-shares" | "no-vault" | "unverified";

/**
 * Whether any of `wallets` holds shares in the vault published for `indexId`. Anyone can call the factory with
 * any index ID, so a vault only counts when its on-chain creator is one of `publishers`: a wallet the index's
 * owner has linked (or Stockmix's deployer, for sample indexes). Otherwise a squatter could deploy a vault under
 * a gated index's ID, buy their own shares and unlock the real basket.
 */
export async function checkVaultShares(
  indexId: string, wallets: Address[], publishers: Address[], chain = reader(),
): Promise<VaultCheck> {
  if (!factory || !wallets.length) return "no-shares";
  const vault = await chain.readContract({
    address: factory, abi: mandateFactoryAbi, functionName: "vaultOf", args: [keccak256(toHex(indexId))],
  }) as Address;
  if (/^0x0{40}$/i.test(vault)) return "no-vault";
  const creator = await chain.readContract({ address: vault, abi: mandateVaultAbi, functionName: "creator" }) as Address;
  if (!publishers.some((publisher) => publisher.toLowerCase() === creator.toLowerCase())) return "unverified";
  const balances = await Promise.all(wallets.map((wallet) => chain.readContract({
    address: vault, abi: mandateVaultAbi, functionName: "balanceOf", args: [wallet],
  }) as Promise<bigint>));
  return balances.some((balance) => balance > BigInt(0)) ? "held" : "no-shares";
}
