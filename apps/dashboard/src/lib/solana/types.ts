import type { Stock } from "@/lib/universe";

export type Verdict = "ok" | "thin" | "blocked" | "unchecked";

/** Controls the token's issuer holds, read from the mint account on Solana. */
export type Controls = {
  decimals: number;
  /** Shares each raw token unit stands for after splits and dividends (Token-2022 scaled amounts). */
  multiplier: number;
  paused: boolean;
  canPause: boolean;
  canFreeze: boolean;
  canMint: boolean;
  canMove: boolean;
};

export type Market = {
  /** USD price of the token in its Solana pools. */
  price: number;
  liquidity: number;
  volume24h: number;
};

export type SolanaStock = Stock & {
  price: number;
  coinId: string;
  volume24h: number;
  change24h: number;
  /** CoinGecko's price for this company across every issuer's token. */
  marketPrice: number | null;
  pool: Market | null;
  controls: Controls | null;
};
