import { getCompiledTransactionMessageDecoder, getSignatureFromTransaction, getTransactionDecoder } from "@solana/kit";
import { cacheLife } from "next/cache";
import { SOLANA_RPC_URL, USDC_MINT } from "./config";
import type { Controls } from "./types";

const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const response = await fetch(process.env.SOLANA_RPC_URL || SOLANA_RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await response.json() as { result?: T; error?: { message: string } };
  if (!response.ok || body.result === undefined) throw new Error(body.error?.message ?? `Solana RPC answered ${response.status}`);
  return body.result;
}

export type MintAccount = {
  data: { parsed: { info: {
    decimals: number; freezeAuthority: string | null; mintAuthority: string | null;
    extensions?: { extension: string; state: Record<string, unknown> }[];
  } } };
} | null;

export function parseMint(account: MintAccount, now = Date.now() / 1000): Controls | null {
  const info = account?.data.parsed?.info;
  if (!info) return null;
  const extension = (name: string) => info.extensions?.find((item) => item.extension === name)?.state;
  const scaled = extension("scaledUiAmountConfig");
  const multiplier = scaled
    ? Number(now >= Number(scaled.newMultiplierEffectiveTimestamp) ? scaled.newMultiplier : scaled.multiplier)
    : 1;
  return {
    decimals: info.decimals,
    multiplier,
    paused: extension("pausableConfig")?.paused === true,
    canPause: Boolean(extension("pausableConfig")),
    canFreeze: Boolean(info.freezeAuthority),
    canMint: Boolean(info.mintAuthority),
    canMove: Boolean(extension("permanentDelegate")?.delegate),
  };
}

export async function mintControls(mints: string[]): Promise<Record<string, Controls>> {
  "use cache";
  cacheLife("minutes");
  const out: Record<string, Controls> = {};
  for (let i = 0; i < mints.length; i += 100) {
    const batch = mints.slice(i, i + 100);
    const { value } = await rpc<{ value: MintAccount[] }>("getMultipleAccounts", [batch, { encoding: "jsonParsed" }]);
    value.forEach((account, at) => {
      const controls = parseMint(account);
      if (controls) out[batch[at]] = controls;
    });
  }
  return out;
}

type TokenAccounts = { value: { account: { data: { parsed: { info: { mint: string; tokenAmount: { uiAmount: number | null } } } } } }[] };

/** A wallet can hold several token accounts for one mint, so balances are added up per mint. */
export const balancesByMint = (items: { mint: string; tokenAmount: { uiAmount: number | null } }[]) =>
  items.reduce<Record<string, number>>((sum, item) => ({ ...sum, [item.mint]: (sum[item.mint] ?? 0) + (item.tokenAmount.uiAmount ?? 0) }), {});

/** The wallet's SOL, USDC and tokenized stock balances, read from Solana. */
export async function walletBalances(owner: string) {
  const accounts = (filter: object) => rpc<TokenAccounts>("getTokenAccountsByOwner", [owner, filter, { encoding: "jsonParsed" }]);
  const [sol, usdc, stocks] = await Promise.all([
    rpc<{ value: number }>("getBalance", [owner]),
    accounts({ mint: USDC_MINT }),
    accounts({ programId: TOKEN_2022 }),
  ]);
  const amounts = (list: TokenAccounts) => list.value.map((item) => item.account.data.parsed.info);
  return {
    sol: sol.value / 1e9,
    usdc: amounts(usdc).reduce((sum, item) => sum + (item.tokenAmount.uiAmount ?? 0), 0),
    tokens: balancesByMint(amounts(stocks)),
  };
}

export type SwapStatus = { state: "landed" | "failed" | "pending"; signature: string };

type SignatureStatus = { err: unknown; confirmationStatus: "processed" | "confirmed" | "finalized" | null } | null;

/** Whether a signed swap landed, failed, or can still land because its blockhash hasn't expired. */
export async function swapStatus(signedTransaction: string): Promise<SwapStatus> {
  const transaction = getTransactionDecoder().decode(new Uint8Array(Buffer.from(signedTransaction, "base64")));
  const signature = getSignatureFromTransaction(transaction);
  const { lifetimeToken } = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
  // The blockhash is read before the signature: once it has expired, a swap that still isn't found can never land.
  const { value: live } = await rpc<{ value: boolean }>("isBlockhashValid", [lifetimeToken, { commitment: "confirmed" }]);
  const { value: [status] } = await rpc<{ value: SignatureStatus[] }>("getSignatureStatuses", [[signature], { searchTransactionHistory: true }]);
  if (status && status.confirmationStatus !== "processed") return { state: status.err ? "failed" : "landed", signature };
  return { state: status || live ? "pending" : "failed", signature };
}
