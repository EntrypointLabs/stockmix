"use client";

import { PrivyProvider, useAddFunds, useCreateWallet, usePrivy, useSendTransaction, useWallets, type ConnectedWallet } from "@privy-io/react-auth";
import {
  useCreateWallet as useCreateSolanaWallet, useSignTransaction, useWallets as useSolanaWallets,
  type ConnectedStandardSolanaWallet,
} from "@privy-io/react-auth/solana";
import { useEffect, useRef } from "react";
import type { Address, EIP1193Provider } from "viem";
import { chain } from "@/lib/network";
import { PRIVY_CONFIG } from "@/lib/privy-config";
import { SPONSOR_GAS, type EmbeddedWallet } from "./embedded-wallet";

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

  const { sendTransaction } = useSendTransaction();
  const transact = useRef(sendTransaction);
  useEffect(() => { transact.current = sendTransaction; }, [sendTransaction]);
  const { wallets: solanaWallets } = useSolanaWallets();
  const solanaWallet = solanaWallets.find((item) => item.standardWallet.name === "Privy");
  const solanaAddress = solanaWallet?.address ?? null;
  const latestSolana = useRef<ConnectedStandardSolanaWallet | undefined>(solanaWallet);
  useEffect(() => { latestSolana.current = solanaWallet; }, [solanaWallet]);
  const { createWallet: createSolanaWallet } = useCreateSolanaWallet();
  const createSolana = useRef(createSolanaWallet);
  useEffect(() => { createSolana.current = createSolanaWallet; }, [createSolanaWallet]);
  const { signTransaction } = useSignTransaction();
  const signSolana = useRef(signTransaction);
  useEffect(() => { signSolana.current = signTransaction; }, [signTransaction]);
  const opening = useRef<Promise<ConnectedStandardSolanaWallet> | null>(null);

  const loaded = ready && walletsReady;
  const signedIn = loaded && authenticated;
  const address = (wallet?.address ?? null) as Address | null;
  useEffect(() => {
    const openSolana = () => opening.current ??= (async () => {
      // Creating fails when the wallet already exists and is still loading, which the wait below covers.
      if (!latestSolana.current) await createSolana.current().catch(() => {});
      for (let tries = 0; !latestSolana.current && tries < 50; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
      if (!latestSolana.current) throw new Error("Couldn’t open your Stockmix wallet. Sign out and in again.");
      return latestSolana.current;
    })().finally(() => { opening.current = null; });
    report({
      ready: loaded, signedIn, address,
      logout: () => end.current(),
      solana: {
        address: solanaAddress,
        open: async () => (await openSolana()).address,
        async sign(transaction) {
          const { signedTransaction } = await signSolana.current({ transaction, wallet: await openSolana(), chain: "solana:mainnet" });
          return signedTransaction;
        },
      },
      async addFunds(network, asset) {
        if (network.startsWith("solana:")) {
          await fund.current({
            destination: { address: (await openSolana()).address, chain: network, asset },
            fiat: { environment: "production", source: { defaultAsset: "usd" } },
          });
          return;
        }
        if (!latest.current) await create.current();
        for (let tries = 0; !latest.current && tries < 50; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
        if (!latest.current) throw new Error("Couldn’t open your Stockmix wallet. Sign out and in again.");
        // Testnets use the onramp sandbox: the flow is the real one, with test payments.
        const testnet = network === "eip155:84532";
        await fund.current({
          destination: { address: latest.current.address, chain: network, asset },
          fiat: { environment: testnet ? "sandbox" : "production", source: { defaultAsset: "usd" } },
        });
      },
      async send(tx) {
        if (!latest.current) throw new Error("Couldn’t open your Stockmix wallet. Sign out and in again.");
        // Launching an index coin can leave the wallet on Base, so a send returns it to the app's network first.
        await latest.current.switchChain(chain.id);
        const { hash } = await transact.current({ ...tx, chainId: chain.id }, {
          sponsor: SPONSOR_GAS, address: latest.current.address, uiOptions: { showWalletUIs: false },
        });
        return hash;
      },
      async connect(chainId = chain.id) {
        if (!latest.current) await create.current();
        // The new wallet reaches `useWallets` on a later render.
        for (let tries = 0; !latest.current && tries < 50; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
        const current = latest.current;
        if (!current) throw new Error("Couldn’t open your Stockmix wallet. Sign out and in again.");
        await current.switchChain(chainId);
        return { provider: await current.getEthereumProvider() as EIP1193Provider, address: current.address as Address };
      },
    });
  }, [report, loaded, signedIn, address, solanaAddress]);
  return null;
}
