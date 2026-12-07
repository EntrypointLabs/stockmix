import { createPublicClient, createWalletClient, http, parseEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

/*
 * Testnet gas for wallets that can't be expected to hold any: the server sends a little Base Sepolia ETH from the
 * operations key (MANDATE_PUBLISHER_KEY) to a wallet the signed-in user has proved is theirs. A top-up covers
 * dozens of transactions, and each account gets only a few (see `claimGasDrip` in desk-db.ts).
 */

export const GAS_DRIP = "0.0001";
const ENOUGH = parseEther("0.00002");

/** Sends a top-up unless the wallet already has enough. Returns false when the server has no key or no funds. */
export async function dripGas(address: Address): Promise<"sent" | "enough" | "off"> {
  const key = process.env.MANDATE_PUBLISHER_KEY;
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) return "off";
  const transport = http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || undefined);
  const client = createPublicClient({ chain: baseSepolia, transport });
  if (await client.getBalance({ address }) >= ENOUGH) return "enough";
  const account = privateKeyToAccount(key as Hex);
  const value = parseEther(GAS_DRIP);
  if (await client.getBalance({ address: account.address }) < value * BigInt(2)) return "off";
  const hash = await createWalletClient({ account, chain: baseSepolia, transport }).sendTransaction({ to: address, value });
  await client.waitForTransactionReceipt({ hash });
  return "sent";
}
