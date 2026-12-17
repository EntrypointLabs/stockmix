import type { PrivyClientConfig } from "@privy-io/react-auth";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { chain } from "./network";
import { SOLANA_RPC_URL } from "./solana/config";

/**
 * One Privy setup for sign-in and for the wallet Privy keeps for each user. The wallet is created at sign-in (or
 * on first use), needs no extension or seed phrase, and signs without a pop-up, so buying on-chain takes one tap.
 */
export const PRIVY_CONFIG: PrivyClientConfig = {
  loginMethods: ["google", "apple", "email"],
  appearance: { theme: "light", accentColor: "#d1373d" },
  defaultChain: chain,
  supportedChains: [chain],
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
