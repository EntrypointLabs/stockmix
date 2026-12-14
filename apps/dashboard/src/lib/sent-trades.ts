import type { Hex } from "viem";
import type { Desk, Order } from "./index-model";
import { ServerError } from "./server-error";

/*
 * Trades this browser has broadcast but the server hasn't acknowledged. The money can move either way, so each one is
 * kept on the device until it has been reported, however often the connection drops or the page is closed.
 */

export type SentTrade = { account: string; id: string; leg: number; hash: Hex };
export type SentResult = { state: "sent" | "filled" | "failed"; order: Order | null; symbol: string; desk?: Desk };

const PREFIX = "stockmix-sent:";

export async function askTrade<T>(body: object): Promise<T> {
  const response = await fetch("/api/trade", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new ServerError(payload.error ?? "Something went wrong. Try again.", response.status);
  return payload as T;
}

export function keepSent(trade: SentTrade) {
  // Storage can be blocked or full. The report that follows still goes out.
  try { localStorage.setItem(PREFIX + trade.hash, JSON.stringify(trade)); } catch {}
}

function forgetSent(hash: Hex) {
  try { localStorage.removeItem(PREFIX + hash); } catch {}
}

export function keptTrades(account: string): SentTrade[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX))
      .map((key) => JSON.parse(localStorage.getItem(key) ?? "null") as SentTrade | null)
      .filter((trade): trade is SentTrade => trade?.account === account);
  } catch { return []; }
}

/** Statuses where the server has read the report and will never accept it, so sending it again is pointless. */
const REFUSED = [400, 404, 409];

/** Tells the server a trade was broadcast, and keeps it for another try unless the server answered. */
export async function reportSent({ id, leg, hash }: SentTrade): Promise<SentResult> {
  try {
    const result = await askTrade<SentResult>({ action: "sent", id, leg, hash });
    forgetSent(hash);
    return result;
  } catch (cause) {
    if (cause instanceof ServerError && REFUSED.includes(cause.status ?? 0)) forgetSent(hash);
    throw cause;
  }
}
