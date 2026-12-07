import type { PrivyClientConfig } from "@privy-io/react-auth";
import { base, baseSepolia } from "viem/chains";

/**
 * One Privy setup for sign-in and for the wallet Privy keeps for each user. The wallet is created at sign-in (or
 * on first use), needs no extension or seed phrase, and signs without a pop-up, so buying on-chain takes one tap.
 *
 * Base Sepolia is where the vaults live and stays the default. Base mainnet is there only so the same wallet can
 * launch an index coin on BaseStonk, which has no testnet.
 */
export const PRIVY_CONFIG: PrivyClientConfig = {
  loginMethods: ["google", "apple", "email"],
  appearance: { theme: "light", accentColor: "#d1373d" },
  defaultChain: baseSepolia,
  supportedChains: [baseSepolia, base],
  embeddedWallets: { ethereum: { createOnLogin: "users-without-wallets" }, showWalletUIs: false },
};
