"use client";

import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { Address, EIP1193Provider } from "viem";

/** The wallet Privy keeps for a signed-in user: no extension, no seed phrase, no pop-ups. */
export type EmbeddedWallet = {
  /** False while Privy is still restoring the session; `signedIn` means nothing until this is true. */
  ready: boolean;
  /** True when this browser holds a Privy session, so the wallet can be opened (or created). */
  signedIn: boolean;
  address: Address | null;
  /** Opens the wallet on `chainId` (Base Sepolia unless told otherwise), creating it first if the user doesn't have one yet. */
  connect: (chainId?: number) => Promise<{ provider: EIP1193Provider; address: Address }>;
  /** Ends the Privy session, so signing out of Stockmix doesn't sign straight back in. */
  logout: () => Promise<void>;
  /** Opens Privy's Add funds sheet (card, exchange or transfer) to send `asset` to this wallet on `chain` (CAIP-2). */
  addFunds: (chain: `${string}:${string}`, asset: string) => Promise<void>;
};

const Context = createContext<EmbeddedWallet | null | undefined>(undefined);
const Source = dynamic(() => import("./privy-wallet-source"), { ssr: false });

/** Null until Privy has loaded; undefined when Privy sign-in isn't configured. */
export const useEmbeddedWallet = () => useContext(Context);

export function EmbeddedWalletProvider({ appId, children }: { appId: string; children: ReactNode }) {
  const [wallet, setWallet] = useState<EmbeddedWallet | null>(null);
  // Ignore reports that change nothing, so a noisy source can never loop the page.
  const report = useCallback((next: EmbeddedWallet) => setWallet((current) =>
    current && current.ready === next.ready && current.signedIn === next.signedIn && current.address === next.address ? current : next), []);
  return <Context.Provider value={appId ? wallet : undefined}>{children}{appId && <Source appId={appId} report={report} />}</Context.Provider>;
}
