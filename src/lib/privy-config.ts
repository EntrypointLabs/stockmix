import type { PrivyClientConfig } from "@privy-io/react-auth";
import { baseSepolia } from "viem/chains";

/**
 * One Privy setup for sign-in and for the wallet Privy keeps for each user. The wallet is created at sign-in (or
 * on first use), needs no extension or seed phrase, and signs without a pop-up, so buying on-chain takes one tap.
 */
export const PRIVY_CONFIG: PrivyClientConfig = {
  loginMethods: ["google", "apple", "email"],
  appearance: { theme: "light", accentColor: "#d1373d" },
  defaultChain: baseSepolia,
  supportedChains: [baseSepolia],
  embeddedWallets: { ethereum: { createOnLogin: "users-without-wallets" }, showWalletUIs: false },
};
