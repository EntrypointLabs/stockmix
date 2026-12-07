"use client";

import { PrivyProvider, useAddFunds, useCreateWallet, usePrivy, useWallets, type ConnectedWallet } from "@privy-io/react-auth";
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
  const { ready, authenticated, logout } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const wallet = wallets.find((item) => item.walletClientType === "privy");
  const latest = useRef<ConnectedWallet | undefined>(wallet);
  useEffect(() => { latest.current = wallet; }, [wallet]);
  // Privy hands back a new createWallet on every render. Keep it in a ref so the report below runs only when the
  // wallet itself changes; otherwise each report re-renders the page and reports again, without end.
  const create = useRef(createWallet);
  useEffect(() => { create.current = createWallet; }, [createWallet]);
  const end = useRef(logout);
  useEffect(() => { end.current = logout; }, [logout]);
  const { addFunds } = useAddFunds();
  const fund = useRef(addFunds);
  useEffect(() => { fund.current = addFunds; }, [addFunds]);

  const loaded = ready && walletsReady;
  const signedIn = loaded && authenticated;
  const address = (wallet?.address ?? null) as Address | null;
  useEffect(() => {
    report({
      ready: loaded, signedIn, address,
      logout: () => end.current(),
      async addFunds(chain, asset) {
        if (!latest.current) await create.current();
        for (let tries = 0; !latest.current && tries < 50; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
        if (!latest.current) throw new Error("Couldn’t open your Stockmix wallet. Sign out and in again.");
        // Testnets use the onramp sandbox: the flow is the real one, with test payments.
        const testnet = chain === "eip155:84532";
        await fund.current({
          destination: { address: latest.current.address, chain, asset },
          fiat: { environment: testnet ? "sandbox" : "production", source: { defaultAsset: "usd" } },
        });
      },
      async connect(chainId = baseSepolia.id) {
        if (!latest.current) await create.current();
        // The new wallet reaches `useWallets` on a later render.
        for (let tries = 0; !latest.current && tries < 50; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
        const current = latest.current;
        if (!current) throw new Error("Couldn’t open your Stockmix wallet. Sign out and in again.");
        await current.switchChain(chainId);
        return { provider: await current.getEthereumProvider() as EIP1193Provider, address: current.address as Address };
      },
    });
  }, [report, loaded, signedIn, address]);
  return null;
}
