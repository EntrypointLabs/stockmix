"use client";

import { useCallback, useEffect, useState } from "react";
import { usd } from "@/lib/format";
import { canBuy, verdictFor } from "@/lib/solana/check";
import { MIN_ORDER_USD } from "@/lib/solana/config";
import type { SolanaStock } from "@/lib/solana/types";
import { useStore } from "@/lib/store";
import { SignInLink } from "./auth-shell";
import { useEmbeddedWallet } from "./embedded-wallet";
import { FundWallet } from "./fund-wallet";
import { PrivyBadge } from "./privy-badge";
import { BUY_BUTTON, Skeleton } from "./ui";

export type Fill =
  | { state: "buying" }
  | { state: "checking"; signedTransaction: string; shares: number; price: number }
  | { state: "done"; signature: string; shares: number; price: number }
  | { state: "failed"; error: string };

type Balances = { owner: string; sol: number; usdc: number; tokens: Record<string, number> };
type Holding = { symbol: string; weight: number; stock: SolanaStock };

const toBytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** `unsure` is set when there was no answer or a server error, so a swap that was sent may still have gone through. */
class OrderError extends Error {
  constructor(message: string, readonly unsure: boolean) { super(message); }
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!response) throw new OrderError("Couldn’t reach Stockmix. Check your connection.", true);
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new OrderError(result.error ?? "Something went wrong. Try again.", response.status >= 500);
  return result;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Follows a sent swap whose result was lost until it lands or its blockhash expires; null if that's still unknown. */
async function settle(signedTransaction: string) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const status = await post<{ state: "landed" | "failed" | "pending"; signature: string }>("/api/solana/status", { signedTransaction }).catch(() => null);
    if (status && status.state !== "pending") return status;
    await wait(3_000);
  }
  return null;
}

type Sent = { signedTransaction: string; shares: number; price: number };

// Swaps are saved per wallet before they're sent, so a reload while one is unconfirmed can't lead to buying it again.
const savedKey = (owner: string) => `stockmix:solana:unconfirmed:${owner}`;

function savedSwaps(owner: string): Record<string, Sent> {
  try { return JSON.parse(localStorage.getItem(savedKey(owner)) ?? "{}") as Record<string, Sent>; } catch { return {}; }
}

function saveSwap(owner: string, symbol: string, sent: Sent | null) {
  const all = savedSwaps(owner);
  if (sent) all[symbol] = sent; else delete all[symbol];
  try { localStorage.setItem(savedKey(owner), JSON.stringify(all)); } catch {}
}

/**
 * Buys a basket one swap at a time, stopping at the first failure so nothing is bought twice on a retry. A swap whose
 * result is unknown is followed until it lands or expires, and is confirmed before anything else is bought.
 */
export function useBasketOrder(holdings: Holding[]) {
  const wallet = useEmbeddedWallet();
  const [amount, setAmount] = useState("25");
  const [fills, setFills] = useState<Record<string, Fill>>({});
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState<Balances | null>(null);
  const address = wallet?.solana.address ?? null;
  const balances = read && read.owner === address ? read : null;

  const refresh = useCallback(async () => {
    if (!address) return;
    const response = await fetch(`/api/solana/wallet?owner=${address}`).catch(() => null);
    if (response?.ok) setRead({ owner: address, ...await response.json() as Omit<Balances, "owner"> });
  }, [address]);

  // Accounts made before Solana was added have no Solana wallet: open (and create) one so there are balances to read.
  useEffect(() => {
    if (!wallet?.ready || !wallet.signedIn || address) return;
    void wallet.solana.open().catch(() => {});
  }, [wallet, address]);

  useEffect(() => {
    if (!address) return;
    const saved = Object.entries(savedSwaps(address)).map(([symbol, sent]) => [symbol, { state: "checking" as const, ...sent }]);
    const restore = setTimeout(() => { if (saved.length) setFills((current) => ({ ...Object.fromEntries(saved), ...current })); }, 0);
    return () => clearTimeout(restore);
  }, [address]);

  useEffect(() => {
    const poll = () => void refresh();
    const first = setTimeout(poll, 0);
    const timer = setInterval(poll, 15_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [refresh]);

  const total = Number(amount) || 0;
  const left = holdings.filter((h) => fills[h.symbol]?.state !== "done");
  const checking = Object.values(fills).some((fill) => fill.state === "checking");
  const needed = left.filter((h) => fills[h.symbol]?.state !== "checking").reduce((sum, h) => sum + total * h.weight, 0);
  const smallest = holdings.length ? Math.min(...holdings.map((h) => h.weight)) : 0;
  const minimum = smallest ? Math.ceil(MIN_ORDER_USD / smallest) : MIN_ORDER_USD;
  const blocker = holdings.find((h) => !canBuy(verdictFor(h.stock).verdict));

  async function buy() {
    if (busy || !wallet || !address) return;
    setBusy(true);
    const owner = address;
    const set = (symbol: string, fill: Fill) => setFills((current) => ({ ...current, [symbol]: fill }));
    /** Waits for a sent swap's outcome; true only once it has landed. */
    const confirm = async (symbol: string, sent: Sent) => {
      set(symbol, { state: "checking", ...sent });
      const status = await settle(sent.signedTransaction);
      if (!status) return false;
      saveSwap(owner, symbol, null);
      set(symbol, status.state === "landed"
        ? { state: "done", signature: status.signature, shares: sent.shares, price: sent.price }
        : { state: "failed", error: "The swap didn’t go through. Nothing was charged for it." });
      return status.state === "landed";
    };

    const unconfirmed = Object.entries(fills).flatMap(([symbol, fill]) => fill.state === "checking" ? [{ symbol, fill }] : []);
    if (unconfirmed.length) {
      for (const { symbol, fill: { signedTransaction, shares, price } } of unconfirmed) await confirm(symbol, { signedTransaction, shares, price });
    } else {
      for (const { symbol, weight, stock } of left) {
        try {
          set(symbol, { state: "buying" });
          const taker = await wallet.solana.open();
          const quote = await post<{ transaction: string; requestId: string; shares: number; price: number }>(
            "/api/solana/order", { mint: stock.address, usdc: Math.floor(total * weight * 1e6) / 1e6, taker });
          const sent = { signedTransaction: toBase64(await wallet.solana.sign(toBytes(quote.transaction))), shares: quote.shares, price: quote.price };
          saveSwap(owner, symbol, sent);
          let filled: { signature: string; shares?: number; price?: number };
          try {
            filled = await post("/api/solana/execute", { signedTransaction: sent.signedTransaction, requestId: quote.requestId, mint: stock.address });
          } catch (error) {
            if (!(error instanceof OrderError && error.unsure)) { saveSwap(owner, symbol, null); throw error; }
            if (await confirm(symbol, sent)) continue;
            break;
          }
          saveSwap(owner, symbol, null);
          set(symbol, { state: "done", signature: filled.signature, shares: filled.shares ?? sent.shares, price: filled.price ?? sent.price });
        } catch (error) {
          set(symbol, { state: "failed", error: error instanceof Error ? error.message : "Something went wrong. Try again." });
          break;
        }
      }
    }
    setBusy(false);
    void refresh();
  }

  return {
    amount, setAmount, total, minimum, needed, fills, busy, checking, balances, blocker, buy,
    bought: holdings.filter((h) => fills[h.symbol]?.state === "done").length,
    owned: holdings.filter((h) => balances?.tokens[h.stock.address]).map((h) => ({ token: h.stock.token, shares: balances!.tokens[h.stock.address] })),
    reset: () => setFills((current) => Object.fromEntries(Object.entries(current).filter(([, fill]) => fill.state === "checking"))),
  };
}

export function SolanaTicket({ order, count, locked }: { order: ReturnType<typeof useBasketOrder>; count: number; locked: boolean }) {
  const wallet = useEmbeddedWallet();
  const account = useStore((s) => s.account);
  const ready = useStore((s) => s.ready);
  const [funding, setFunding] = useState(false);
  const { total, minimum, needed, balances, busy, checking, bought, blocker } = order;
  const signedIn = Boolean(account && wallet?.signedIn);
  const short = Boolean(balances && balances.usdc < needed);
  const complete = count > 0 && bought === count;

  const label = busy ? `Buying ${Math.min(bought + 1, count)} of ${count}…`
    : complete ? "Basket bought"
    : checking ? "Check the last swap"
    : bought ? "Buy the rest"
    : `Buy ${count} ${count === 1 ? "stock" : "stocks"} for ${usd(total, total % 1 ? 2 : 0)}`;
  const problem = !count ? "" : blocker ? (verdictFor(blocker.stock).verdict === "unchecked"
      ? "Liquidity can’t be checked right now, so buying is off."
      : `${blocker.stock.token} failed its check, so this basket can’t be bought.`)
    : total < minimum ? `The smallest order for this basket is ${usd(minimum, 0)}.` : "";

  return (
    <aside aria-label="Buy this basket" className="border-t border-line px-4 py-5 max-lg:pb-24 sm:px-5 lg:border-t-0">
      <div className="grid gap-4 lg:sticky lg:top-[80px]">
        <div>
          <label htmlFor="solana-amount" className="text-[13px] font-medium text-ink-3">Amount</label>
          <div className="mt-1.5 flex items-baseline gap-2 rounded-xl border border-line px-4 py-3 focus-within:border-brand">
            <span aria-hidden className="text-[28px] font-semibold text-ink-3">$</span>
            <input id="solana-amount" inputMode="decimal" value={order.amount} disabled={locked || busy || checking}
              onChange={(e) => { if (/^\d{0,5}(\.\d{0,2})?$/.test(e.target.value)) { order.setAmount(e.target.value); order.reset(); } }}
              className="num w-full min-w-0 bg-transparent text-[28px] font-semibold outline-none" />
            <span className="text-[13px] font-semibold text-ink-3">USDC</span>
          </div>
        </div>

        <div className="max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(56px+env(safe-area-inset-bottom))] max-lg:z-20 max-lg:border-t max-lg:border-line max-lg:bg-paper max-lg:px-4 max-lg:py-2.5">
        {!ready || wallet === null || (wallet && !wallet.ready) ? <Skeleton className="h-12 w-full rounded-full" />
          : wallet === undefined ? <button type="button" disabled className={BUY_BUTTON}>Sign-in isn’t set up here</button>
          : !signedIn ? <SignInLink next="/solana" className={`${BUY_BUTTON} grid place-items-center`}>Sign in to buy</SignInLink>
          : short && !complete && !checking ? <button type="button" className={BUY_BUTTON} aria-expanded={funding} onClick={() => setFunding(!funding)}>Add USDC</button>
          : <button type="button" className={BUY_BUTTON} disabled={locked || busy || (!checking && (complete || Boolean(problem) || !count || !balances))} onClick={() => void order.buy()}>{label}</button>}
        </div>

        {checking && !busy ? <p role="status" className="text-[13px] text-ink-3">An earlier swap may have gone through, so it’s confirmed before anything else is bought.</p>
          : problem && <p role="status" className="text-[13px] text-ink-3">{problem}</p>}
        {signedIn && balances && (
          <p className="num text-[13px] text-ink-3">
            You have {usd(balances.usdc)} USDC and {balances.sol.toFixed(4)} SOL for network fees.
          </p>
        )}
        {signedIn && funding && !complete && <FundWallet compact initial="solana" next="/solana" />}
        {order.owned.length > 0 && (
          <div className="border-t border-line pt-4">
            <h2 className="mb-2 text-[13px] font-semibold">In your wallet</h2>
            <ul className="num grid gap-1 text-[13px]">
              {order.owned.map((item) => <li key={item.token} className="flex justify-between"><span>{item.token}</span><span>{item.shares.toFixed(4)}</span></li>)}
            </ul>
          </div>
        )}
        <p className="text-[12px] leading-snug text-ink-3">
          Tokenized stocks track a share’s price but aren’t the share. Not available in the US, UK, Canada or Australia.
        </p>
        {!funding && <PrivyBadge />}
      </div>
    </aside>
  );
}
