"use client";

import dynamic from "next/dynamic";
import { createContext, useContext, useState, type ReactNode } from "react";
import type { Address, EIP1193Provider } from "viem";

/** The wallet Privy keeps for a signed-in user: no extension, no seed phrase, no pop-ups. */
export type EmbeddedWallet = {
  /** True when this browser holds a Privy session, so the wallet can be opened (or created). */
  signedIn: boolean;
  address: Address | null;
  /** Opens the wallet on Base Sepolia, creating it first if the user doesn't have one yet. */
  connect: () => Promise<{ provider: EIP1193Provider; address: Address }>;
};

const Context = createContext<EmbeddedWallet | null | undefined>(undefined);
const Source = dynamic(() => import("./privy-wallet-source"), { ssr: false });

/** Null until Privy has loaded; undefined when Privy sign-in isn't configured. */
export const useEmbeddedWallet = () => useContext(Context);

export function EmbeddedWalletProvider({ appId, children }: { appId: string; children: ReactNode }) {
  const [wallet, setWallet] = useState<EmbeddedWallet | null>(null);
  return <Context.Provider value={appId ? wallet : undefined}>{children}{appId && <Source appId={appId} report={setWallet} />}</Context.Provider>;
}
