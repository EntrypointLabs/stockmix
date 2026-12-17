import type { PrivyClientConfig } from "@privy-io/react-auth";
import { base } from "viem/chains";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { chain } from "./network";
import { SOLANA_RPC_URL } from "./solana/config";

/**
 * One Privy setup for sign-in and for the wallet Privy keeps for each user. The wallet is created at sign-in (or
 * on first use), needs no extension or seed phrase, and signs without a pop-up, so buying on-chain takes one tap.
 *
 * The app's own network is the default. Base mainnet is always supported so the same wallet can launch an index
 * coin on BaseStonk, which has no testnet.
 */
export const PRIVY_CONFIG: PrivyClientConfig = {
  loginMethods: ["google", "apple", "email"],
  appearance: { theme: "light", accentColor: "#d1373d" },
  defaultChain: chain,
  supportedChains: chain.id === base.id ? [base] : [chain, base],
  embeddedWallets: {
    ethereum: { createOnLogin: "users-without-wallets" },
    solana: { createOnLogin: "users-without-wallets" },
    showWalletUIs: false,
  },
  solana: {
    rpcs: {
      "solana:mainnet": {
        rpc: createSolanaRpc(SOLANA_RPC_URL),
        rpcSubscriptions: createSolanaRpcSubscriptions(SOLANA_RPC_URL.replace(/^http/, "ws")),
      },
    },
  },
};
