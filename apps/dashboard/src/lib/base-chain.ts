"use client";

import { createPublicClient, createWalletClient, custom, formatEther, http, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { base } from "viem/chains";
import { BASE_CHAIN_ID, BASESTONK_API, sessionTypedData, type UnsignedTx } from "./basestonk";
import { ChainError, RevertedError } from "./chain";

/*
 * Base mainnet, used only to launch an index coin on BaseStonk. Everything else on-chain in Stockmix runs on Base
 * Sepolia through chain.ts.
 */

const publicClient = createPublicClient({ chain: base, transport: http(process.env.NEXT_PUBLIC_BASE_RPC_URL || undefined) });

export const baseExplorerTx = (hash: string) => `${base.blockExplorers.default.url}/tx/${hash}`;

/** Opens a wallet on Base mainnet: the user's Privy wallet when `embedded` is given, otherwise the browser wallet. */
export async function connectBase(embedded?: { provider: EIP1193Provider; address: Address }): Promise<{ wallet: WalletClient; address: Address }> {
  if (embedded) {
    return { wallet: createWalletClient({ account: embedded.address, chain: base, transport: custom(embedded.provider) }), address: embedded.address };
  }
  if (!window.ethereum) throw new ChainError("Sign in again to use your Stockmix wallet.");
  const wallet = createWalletClient({ chain: base, transport: custom(window.ethereum) });
  const [address] = await wallet.requestAddresses();
  if (!address) throw new ChainError("No wallet account was shared.");
  try {
    await wallet.switchChain({ id: base.id });
  } catch {
    await wallet.addChain({ chain: base });
    await wallet.switchChain({ id: base.id });
  }
  return { wallet: createWalletClient({ account: address, chain: base, transport: custom(window.ethereum) }), address };
}

export type CoinSession = { bearer: string; wallet: Address; expiresAt: number };

/**
 * Opens a BaseStonk session for the wallet: one free signature, no transaction. BaseStonk allows a few new sessions
 * an hour from one network address, so the browser asks it directly and the caller keeps the session for its hour.
 */
export async function openCoinSession(wallet: WalletClient, address: Address): Promise<CoinSession> {
  const expires = Date.now() + 4 * 60_000;
  const signature = await wallet.signTypedData({ account: address, ...sessionTypedData(address, expires) });
  const response = await fetch(`${BASESTONK_API}/agent/session`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-wallet-address": address, "x-wallet-signature": signature, "x-wallet-expires": String(expires) },
    body: JSON.stringify({ scopes: ["read", "prepare"] }),
  }).catch(() => null);
  const body = await response?.json().catch(() => null) as { token?: string; expiresAt?: number } | null;
  if (response?.status === 429) throw new ChainError("BaseStonk is limiting new sessions from this network. Try again in a few minutes.");
  if (!response?.ok || !body?.token) throw new ChainError("BaseStonk didn’t accept the signature. Try again.");
  return { bearer: body.token, wallet: address, expiresAt: body.expiresAt ?? Date.now() + 55 * 60_000 };
}

/** What sending `tx` would cost in ETH at the current gas price, and whether the wallet can pay it. */
export async function launchCost(address: Address, tx: UnsignedTx) {
  const [balance, gasPrice] = await Promise.all([publicClient.getBalance({ address }), publicClient.getGasPrice()]);
  const cost = BigInt(tx.gas ?? "12000000") * gasPrice + BigInt(tx.value);
  return { eth: Number(formatEther(cost)), affordable: balance >= cost };
}

/** True while a transaction prepared to expire at `block` can still be sent. */
export async function stillFresh(block: string) {
  return await publicClient.getBlockNumber() <= BigInt(block);
}

/** Broadcasts a transaction BaseStonk prepared, exactly as given, and returns its hash without waiting for it to be mined. */
export function sendPrepared(wallet: WalletClient, tx: UnsignedTx) {
  if (tx.chainId !== BASE_CHAIN_ID) throw new ChainError("This launch wasn’t prepared for Base.");
  return wallet.sendTransaction({
    account: wallet.account!, chain: base, to: tx.to as Address, data: tx.data as `0x${string}`, value: BigInt(tx.value),
    ...(tx.gas ? { gas: BigInt(tx.gas) } : {}),
  });
}

/** Waits for a broadcast transaction. Only `RevertedError` means it failed; any other error leaves its outcome unknown. */
export async function confirmPrepared(hash: `0x${string}`) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash }).catch(() => {
    throw new ChainError("Base hasn’t confirmed the transaction yet. Try again in a moment.");
  });
  if (receipt.status !== "success") throw new RevertedError("The transaction reverted. Nothing was created.");
}

export function describeLaunchError(error: unknown) {
  if (error instanceof ChainError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  if (/user rejected|denied/i.test(message)) return "You cancelled the request in your wallet.";
  if (/insufficient funds/i.test(message)) return "Your wallet needs a little ETH on Base for gas.";
  return message.length < 160 && !/0x[0-9a-f]{16}/i.test(message) ? message : "The launch didn’t go through. Try again.";
}
