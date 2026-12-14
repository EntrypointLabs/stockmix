"use client";

import { useEffect, useRef } from "react";
import type { Address, Hex, WalletClient } from "viem";
import { chain, ChainError, MIN_GAS, connectWallet, gasBalance, hasWallet } from "@/lib/chain";
import { useStore } from "@/lib/store";
import { SPONSOR_GAS, useEmbeddedWallet } from "./embedded-wallet";

/**
 * Opens the wallet cards are paid from and claimed into: the user's Stockmix wallet, or a browser wallet when there
 * is none. Opening links it to the account with a free signature, so its shares count as theirs in the app.
 */
export function useLinkedWallet() {
  const embedded = useEmbeddedWallet();
  const linked = useStore((s) => s.wallets);
  const transact = useStore((s) => s.transact);
  const own = Boolean(embedded?.signedIn);

  const latest = useRef(embedded);
  useEffect(() => { latest.current = embedded; }, [embedded]);

  /** The Stockmix wallet, once Privy has had time to restore it. Null when there is none to use. */
  async function settled() {
    for (let tries = 0; tries < 100 && latest.current !== undefined && !latest.current?.ready; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
    return latest.current?.signedIn ? latest.current : null;
  }

  async function link(client: WalletClient, address: Address) {
    if (linked.includes(address.toLowerCase() as Address)) return;
    const { message } = await transact<{ message?: string }>({ action: "wallet-challenge", address: address.toLowerCase() });
    if (!message) throw new ChainError("Couldn’t start linking. Try again.");
    const signature = await client.signMessage({ account: address, message });
    await transact({ action: "wallet-link", address: address.toLowerCase(), signature });
  }

  return {
    /** Null until a wallet is known. A browser wallet's address is only known after it connects. */
    address: embedded?.address ?? null,
    available: own || hasWallet(),
    /** The Stockmix wallet's address, waiting for it while the page is still loading. */
    ownAddress: async () => (await settled())?.address ?? null,
    /** `browser` opens the browser wallet even when there is a Stockmix wallet; `gas` tops it up for a transaction. */
    async open({ browser = false, gas = false } = {}) {
      const stockmix = browser ? null : await settled();
      const { wallet: client, address } = await connectWallet(await stockmix?.connect());
      await link(client, address);
      if (gas && await gasBalance(address) < MIN_GAS) await transact({ action: "gas", address: address.toLowerCase() });
      return {
        client, address,
        /** Sends a transaction, sponsored by Stockmix where that is on. Throws first if the wallet can't pay the network fee. */
        async send(tx: { to: Address; data: Hex }) {
          if (stockmix && SPONSOR_GAS) return stockmix.send(tx);
          if (await gasBalance(address) < MIN_GAS) throw new ChainError(`Your wallet needs a little ETH on ${chain.name} for network fees.`);
          return client.sendTransaction({ account: address, chain, ...tx });
        },
      };
    },
  };
}
