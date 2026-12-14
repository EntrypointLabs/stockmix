import { createPublicClient, erc20Abi, http, TransactionReceiptNotFoundError, WaitForTransactionReceiptTimeoutError, type Address, type Hex } from "viem";
import { base } from "viem/chains";

/* Server-side reads from Base. The browser only ever supplies a transaction hash; every amount comes from here. */

const create = () => createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL || process.env.NEXT_PUBLIC_BASE_RPC_URL || undefined) });
let client: ReturnType<typeof create> | undefined;
const reader = () => client ??= create();

export async function readBalances(requests: { token: Address; wallet: Address }[]) {
  if (!requests.length) return [];
  return reader().multicall({
    allowFailure: false,
    contracts: requests.map(({ token, wallet }) => ({ address: token, abi: erc20Abi, functionName: "balanceOf" as const, args: [wallet] as const })),
  });
}

/** The receipt and when it was mined, or null if it isn't mined within `wait` milliseconds. */
export async function readReceipt(hash: Hex, wait: number) {
  try {
    const receipt = wait ? await reader().waitForTransactionReceipt({ hash, timeout: wait, pollingInterval: 1_000 })
      : await reader().getTransactionReceipt({ hash });
    const block = await reader().getBlock({ blockNumber: receipt.blockNumber });
    return { success: receipt.status === "success", logs: receipt.logs, minedAt: Number(block.timestamp) * 1000 };
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError || error instanceof WaitForTransactionReceiptTimeoutError) return null;
    throw error;
  }
}
