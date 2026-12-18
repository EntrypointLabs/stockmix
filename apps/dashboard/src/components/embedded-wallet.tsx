"use client";

import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createWalletClient, custom, type Address, type EIP1193Provider, type Hex } from "viem";
import { LIVE } from "@/lib/network";
import { useStore } from "@/lib/store";

/** The wallet Privy keeps for a signed-in user: no extension, no seed phrase, no pop-ups. */
export type EmbeddedWallet = {
  /** False while Privy is still restoring the session; `signedIn` means nothing until this is true. */
  ready: boolean;
  /** True when this browser holds a Privy session, so the wallet can be opened (or created). */
  signedIn: boolean;
  address: Address | null;
  /** Opens the wallet on `chainId` (the app's network unless told otherwise), creating it first if the user doesn't have one yet. */
  connect: (chainId?: number) => Promise<{ provider: EIP1193Provider; address: Address }>;
  /** Sends a transaction, with Stockmix paying its network fee when SPONSOR_GAS is on. */
  send: (tx: { to: Address; data: Hex }) => Promise<Hex>;
  /** Ends the Privy session, so signing out of Stockmix doesn't sign straight back in. */
  logout: () => Promise<void>;
  /** Opens Privy's Add funds sheet (card, exchange or transfer) to send `asset` to this wallet on `chain` (CAIP-2). */
  addFunds: (chain: `${string}:${string}`, asset: string) => Promise<void>;
  /** The same sign-in's wallet on Solana. */
  solana: {
    address: string | null;
    /** Creates the Solana wallet if the user doesn't have one yet, and returns its address. */
    open: () => Promise<string>;
    /** Signs a serialized transaction and returns it signed. */
    sign: (transaction: Uint8Array) => Promise<Uint8Array>;
  };
};

/** On once gas sponsorship is set up for Base in the Privy dashboard. Until then the wallet pays its own fees in ETH. */
export const SPONSOR_GAS = process.env.NEXT_PUBLIC_STOCKMIX_SPONSOR_GAS === "1";

const Context = createContext<EmbeddedWallet | null | undefined>(undefined);
const Source = dynamic(() => import("./privy-wallet-source"), { ssr: false });

/** Null until Privy has loaded; undefined when Privy sign-in isn't configured. */
export const useEmbeddedWallet = () => useContext(Context);

export function EmbeddedWalletProvider({ appId, children }: { appId: string; children: ReactNode }) {
  const [wallet, setWallet] = useState<EmbeddedWallet | null>(null);
  // Ignore reports that change nothing, so a noisy source can never loop the page.
  const report = useCallback((next: EmbeddedWallet) => setWallet((current) =>
    current && current.ready === next.ready && current.signedIn === next.signedIn && current.address === next.address && current.solana.address === next.solana.address ? current : next), []);
  return <Context.Provider value={appId ? wallet : undefined}>{children}{appId && <Source appId={appId} report={report} />}{LIVE && appId && <AutoLink />}</Context.Provider>;
}

/**
 * Links a signed-in person's Stockmix wallet to their account with a free, silent signature, so money sent to it
 * shows up before their first trade.
 */
function AutoLink() {
  const wallet = useEmbeddedWallet();
  const ready = useStore((s) => s.ready);
  const account = useStore((s) => s.account);
  const linked = useStore((s) => s.wallets);
  const transact = useStore((s) => s.transact);
  const tried = useRef("");
  const address = wallet?.signedIn ? wallet.address : null;
  useEffect(() => {
    const lower = address?.toLowerCase() as Address | undefined;
    const key = `${account?.id}/${lower}`;
    if (!ready || !account || !wallet || !lower || linked.includes(lower) || tried.current === key) return;
    tried.current = key;
    void (async () => {
      const { message } = await transact<{ message?: string }>({ action: "wallet-challenge", address: lower });
      if (!message) return;
      const { provider, address: signer } = await wallet.connect();
      const signature = await createWalletClient({ account: signer, transport: custom(provider) }).signMessage({ message });
      await transact({ action: "wallet-link", address: lower, signature });
    })().catch(() => {});
  }, [ready, account, wallet, address, linked, transact]);
  return null;
}
