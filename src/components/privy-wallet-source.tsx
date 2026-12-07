"use client";

import { PrivyProvider, useCreateWallet, usePrivy, useWallets, type ConnectedWallet } from "@privy-io/react-auth";
import { useEffect, useRef } from "react";
import type { Address, EIP1193Provider } from "viem";
import { baseSepolia } from "viem/chains";
import { PRIVY_CONFIG } from "@/lib/privy-config";
import type { EmbeddedWallet } from "./embedded-wallet";

/** Loads Privy on its own (it is large) and reports the signed-in user's Privy wallet to the page. */
export default function PrivyWalletSource({ appId, report }: { appId: string; report: (wallet: EmbeddedWallet) => void }) {
  return <PrivyProvider appId={appId} config={PRIVY_CONFIG}><Source report={report} /></PrivyProvider>;
}

function Source({ report }: { report: (wallet: EmbeddedWallet) => void }) {
  const { ready, authenticated } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const wallet = wallets.find((item) => item.walletClientType === "privy");
  const latest = useRef<ConnectedWallet | undefined>(wallet);
  useEffect(() => { latest.current = wallet; }, [wallet]);

  const signedIn = ready && walletsReady && authenticated;
  const address = (wallet?.address ?? null) as Address | null;
  useEffect(() => {
    report({
      signedIn, address,
      async connect() {
        if (!latest.current) await createWallet();
        // The new wallet reaches `useWallets` on a later render.
        for (let tries = 0; !latest.current && tries < 50; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
        const current = latest.current;
        if (!current) throw new Error("Couldn’t open your Mandate wallet. Sign out and in again.");
        await current.switchChain(baseSepolia.id);
        return { provider: await current.getEthereumProvider() as EIP1193Provider, address: current.address as Address };
      },
    });
  }, [report, signedIn, address, createWallet]);
  return null;
}
