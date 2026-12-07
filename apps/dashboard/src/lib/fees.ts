import { z } from "zod";

/**
 * Highest creator fee, charged once per purchase: 5.00%. Traditional fund front-end loads top out around
 * 5.75%, and above about 5% a fee eats most of a year's expected return. Two decimals of a percent (1 bp).
 */
export const MAX_FEE_BPS = 500;
/** How long buyers are warned before a fee increase takes effect. Decreases apply at once. */
export const FEE_NOTICE_DAYS = 7;
export const FEE_NOTICE_MS = FEE_NOTICE_DAYS * 86_400_000;

export const feeBpsSchema = z.number().int().min(0).max(MAX_FEE_BPS);

/** A scheduled fee: `bps` applies to orders placed at or after `at`. */
export type FeeChange = { bps: number; at: number };
type Priced = { mandate: { feeBps: number }; feeChange?: FeeChange | null };

/** "0.75" or "0.75%" → 75 bps; null when not a number from 0 to 5 with at most two decimals. */
export function parseFeePercent(text: string): number | null {
  const match = text.trim().replace(/%$/, "").trim().match(/^(\d{1,2})(?:\.(\d{1,2}))?$|^\.(\d{1,2})$/);
  if (!match) return null;
  const whole = Number(match[1] ?? 0);
  const fraction = (match[2] ?? match[3] ?? "").padEnd(2, "0");
  const bps = whole * 100 + Number(fraction);
  return bps <= MAX_FEE_BPS ? bps : null;
}

export const feePercent = (bps: number) =>
  `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2, useGrouping: false })}%`;

export const feeLabel = (bps: number) => (bps ? `${feePercent(bps)} per buy` : "None");

export const feeDate = (at: number) =>
  new Date(at).toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
  }) + " UTC";

/** The fee an order placed at `now` pays. */
export function currentFee(index: Priced, now: number) {
  return index.feeChange && index.feeChange.at <= now ? index.feeChange.bps : index.mandate.feeBps;
}

/** A scheduled increase that hasn't taken effect yet. */
export function upcomingFee(index: Priced, now: number) {
  return index.feeChange && index.feeChange.at > now ? index.feeChange : null;
}

/**
 * What a creator's fee edit does. Lowering applies immediately (it can only help buyers). Raising is
 * scheduled `FEE_NOTICE_DAYS` ahead, so nobody pays more than the fee shown when they ordered, and anyone
 * who disagrees has time to sell. Setting the current fee again cancels a scheduled rise.
 */
export function planFeeChange(index: Priced, next: number, now: number):
  { feeBps: number; feeChange: FeeChange | null; text: string } | { error: string } {
  if (!feeBpsSchema.safeParse(next).success) return { error: `Choose a fee from 0% to ${feePercent(MAX_FEE_BPS)}, in steps of 0.01%.` };
  const current = currentFee(index, now);
  const pending = upcomingFee(index, now);
  if (next === current) {
    if (!pending) return { error: "That’s already the fee." };
    return { feeBps: current, feeChange: null, text: `The creator cancelled the scheduled rise to ${feePercent(pending.bps)}. The fee stays at ${feePercent(current)}.` };
  }
  if (next < current) {
    return { feeBps: next, feeChange: null, text: `The creator lowered the fee from ${feePercent(current)} to ${feePercent(next)}, effective immediately.` };
  }
  const at = now + FEE_NOTICE_MS;
  return {
    feeBps: current, feeChange: { bps: next, at },
    text: `The creator raised the fee from ${feePercent(current)} to ${feePercent(next)}, effective ${feeDate(at)}. Orders placed before then pay ${feePercent(current)}.`,
  };
}
