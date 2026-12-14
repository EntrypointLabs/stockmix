"use client";

import { useRef, useState } from "react";
import type { Address, Hex } from "viem";
import { allow, ChainError, describeError, hasWallet } from "@/lib/chain";
import type { Order } from "@/lib/index-model";
import { ROUTER } from "@/lib/network";
import { askTrade, keepSent, reportSent } from "@/lib/sent-trades";
import { useStore } from "@/lib/store";
import type { SwapReview } from "@/lib/swaps";
import { useLinkedWallet } from "./use-linked-wallet";

export type LegStatus = { state: "waiting" | "trading" | "confirming" | "done" | "failed"; symbol?: string; error?: string };
export type OrderInput = { side: "buy"; cents: number; copyOf?: string } | { side: "sell"; fraction: number };

const cancelled = (error: unknown) => /user rejected|denied|cancel/i.test(error instanceof Error ? error.message : "");

/** Whether a failed send certainly left nothing behind. After a timeout, for example, it may still go through. */
const neverSent = (error: unknown) => error instanceof ChainError || cancelled(error)
  || /insufficient funds|execution reverted/i.test(error instanceof Error ? error.message : "");

/**
 * Runs one index order from the person's own wallet: a live review, then one swap per stock, each reported to the
 * server as soon as it's sent. A stock that fails doesn't undo the others and can be tried again.
 */
export function useOrder(indexId: string) {
  const wallet = useLinkedWallet();
  const [review, setReview] = useState<SwapReview | null>(null);
  const [legs, setLegs] = useState<LegStatus[]>([]);
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState<"" | "reviewing" | "trading">("");
  const [error, setError] = useState("");
  const opened = useRef<Awaited<ReturnType<typeof wallet.open>> | null>(null);

  /** Whether this order's money or stocks are in an outside wallet, not the Stockmix one. */
  function inBrowserWallet(side: OrderInput["side"]) {
    const { held, payFrom } = useStore.getState();
    const holders = side === "sell" ? held[indexId]?.wallets ?? [] : payFrom ? [payFrom] : [];
    const own = wallet.address?.toLowerCase();
    if (!own || !holders.length || holders.some((address) => address === own)) return false;
    if (hasWallet()) return true;
    if (side === "sell") throw new ChainError(`These stocks are in your wallet ${holders[0].slice(0, 6)}…${holders[0].slice(-4)}. Open Stockmix in a browser that has it.`);
    return false;
  }

  async function start(input: OrderInput) {
    setBusy("reviewing"); setError("");
    try {
      opened.current = await wallet.open({ browser: inBrowserWallet(input.side) });
      const next = await askTrade<{ review: SwapReview }>({ action: "review", indexId, wallet: opened.current.address, ...input });
      setReview(next.review); setOrder(null);
      setLegs(next.review.legs.map(({ symbol }) => ({ state: "waiting", symbol })));
    } catch (cause) {
      setError(describeError(cause));
    } finally { setBusy(""); }
  }

  async function tradeLeg(plan: SwapReview, at: number, mark: (status: Partial<LegStatus>) => void) {
    const { address, send } = opened.current!;
    const { token, amount } = plan.legs[at].spend;
    // A buy spends USDC on every stock, so one approval covers the rest of the order.
    const total = plan.side === "buy" ? plan.legs.slice(at).reduce((sum, leg) => sum + BigInt(leg.spend.amount), BigInt(0)) : BigInt(amount);
    await allow(address, token, ROUTER, BigInt(amount), total, send);
    const { tx } = await askTrade<{ tx: { to: Address; data: Hex } }>({ action: "leg", id: plan.id, leg: at });
    const trade = { account: useStore.getState().account!.id, id: plan.id, leg: at, hash: await send(tx).catch(async (cause) => {
      if (neverSent(cause)) await askTrade({ action: "drop", id: plan.id, leg: at }).catch(() => {});
      throw cause;
    }) };
    keepSent(trade);
    mark({ state: "confirming" });
    for (let tries = 0; tries < 4; tries++) {
      const sent = await reportSent(trade).catch((cause) => { if (tries === 3) throw cause; return null; });
      if (sent?.desk) useStore.getState().apply(sent.desk);
      if (sent?.order) setOrder(sent.order);
      if (sent?.state === "filled") return mark({ state: "done", symbol: sent.symbol });
      if (sent?.state === "failed") return mark({ state: "failed", symbol: sent.symbol, error: "This trade didn’t go through. Nothing was spent on it." });
      if (!sent) await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
  }

  async function run() {
    if (!review || busy || !opened.current) return;
    setBusy("trading"); setError("");
    const current = legs.map((leg): LegStatus => leg.state === "failed" ? { ...leg, state: "waiting", error: undefined } : leg);
    const mark = (at: number, status: Partial<LegStatus>) => { current[at] = { ...current[at], ...status }; setLegs([...current]); };
    for (let at = 0; at < current.length; at++) {
      if (current[at].state !== "waiting") continue;
      mark(at, { state: "trading" });
      try {
        await tradeLeg(review, at, (status) => mark(at, status));
      } catch (cause) {
        // Once it's sent the money may have moved, so it stays "confirming" and the portfolio catches up.
        if (current[at].state === "trading") mark(at, { state: "failed", error: describeError(cause) });
        if (cancelled(cause) || (cause instanceof Error && /needs a little ETH|paused/.test(cause.message))) { setError(describeError(cause)); break; }
      }
    }
    for (let at = 0; at < current.length; at++) if (current[at].state === "waiting") mark(at, { state: "failed" });
    setBusy("");
  }

  function reset() { setReview(null); setLegs([]); setOrder(null); setError(""); }

  return { available: wallet.available, review, legs, order, busy, error, start, run, reset };
}
