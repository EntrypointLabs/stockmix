export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;
export const SOLANA_RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
export const MIN_ORDER_USD = 1;
export const solscanTx = (signature: string) => `https://solscan.io/tx/${signature}`;
export const solscanToken = (mint: string) => `https://solscan.io/token/${mint}`;

/** xStocks are not offered to residents of these countries. */
export const RESTRICTED_COUNTRIES = new Set(["US", "GB", "CA", "AU"]);
