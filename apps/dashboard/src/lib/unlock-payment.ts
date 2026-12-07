import { createPublicClient, erc20Abi, http, parseEventLogs, type Address, type Hex, type Log } from "viem";
import { baseSepolia } from "viem/chains";
import deployment from "@mandate/contracts/deployments/84532.json";

type Deployment = { usdc: Address | null; deployer?: Address | null };
const { usdc, deployer } = deployment as unknown as Deployment;

/** Stockmix's own wallet, which receives an unlock payment when the index's creator has no linked wallet. */
export const MANDATE_PAYEE = usdc && deployer ? deployer : null;

/** The subset of a viem public client used here, so tests can pass a stand-in. */
export type ReceiptReader = {
  getTransactionReceipt: (args: { hash: Hex }) => Promise<{ status: "success" | "reverted"; logs: Log[] }>;
};

let client: ReceiptReader | undefined;
function reader(): ReceiptReader {
  client ??= createPublicClient({
    chain: baseSepolia, transport: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || undefined),
  }) as unknown as ReceiptReader;
  return client;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Reads transaction `hash` from Base Sepolia and returns who received the unlock payment: the first of `payees`
 * that one of `payers` sent at least `cents` of USDC to in it. Null when the transaction isn't mined, reverted,
 * or holds no such transfer. The browser only supplies the hash; every other fact comes from the chain.
 */
export async function unlockPaymentRecipient(
  input: { hash: Hex; payers: Address[]; payees: Address[]; cents: number }, chain = reader(),
): Promise<Address | null> {
  if (!usdc) return null;
  const receipt = await chain.getTransactionReceipt({ hash: input.hash }).catch(() => null);
  if (receipt?.status !== "success") return null;
  // USDC has six decimals, so one cent is 10,000 base units.
  const owed = BigInt(input.cents) * BigInt(10_000);
  const transfers = parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: receipt.logs })
    .filter((log) => same(log.address, usdc));
  for (const { args } of transfers) {
    if (args.value < owed || !input.payers.some((payer) => same(payer, args.from))) continue;
    const payee = input.payees.find((candidate) => same(candidate, args.to));
    if (payee) return payee;
  }
  return null;
}
