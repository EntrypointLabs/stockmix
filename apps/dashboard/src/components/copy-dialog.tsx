"use client";

import { useEffect, useRef, useState } from "react";
import { feePercent } from "@/lib/fees";
import { usd } from "@/lib/format";
import { creatorFeeCents, type Index, type Order } from "@/lib/index-model";
import { LIVE } from "@/lib/network";
import type { FeedPost } from "@/lib/social";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./auth-shell";
import { LiveTicket } from "./live-ticket";
import { ShareTrade } from "./share-trade";
import { BUY_BUTTON } from "./ui";

const PRESETS = [25, 100, 500];

/** Buys the index in a post at the reader's own amount. The amount is filled in, so a test buy takes one press; a real one is reviewed first. */
export function CopyTicket(props: {
  post: FeedPost; index: Index; nav: number; bySymbol: Map<string, Stock>; onCopied: () => void; onDone?: () => void;
}) {
  const ready = useStore((s) => s.ready);
  const [round, setRound] = useState(0);
  if (!LIVE) return <TestTicket {...props} />;
  return <LiveTicket key={round} index={props.index} side="buy" holding={0} bySymbol={props.bySymbol} ready={ready} next="/feed" copyOf={props.post.id}
    onFilled={props.onCopied} onDone={() => { setRound((n) => n + 1); props.onDone?.(); }} />;
}

function TestTicket({ post, index, nav, onCopied, onDone }: {
  post: FeedPost; index: Index; nav: number; onCopied: () => void; onDone?: () => void;
}) {
  const account = useStore((s) => s.account);
  const buyingPower = useStore((s) => s.usdc);
  const transact = useStore((s) => s.transact);
  const [amount, setAmount] = useState(String(PRESETS[0]));
  // One id per amount: retrying the same buy after a dropped connection can't charge twice.
  const [orderId, setOrderId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Order | null>(null);

  const change = (next: string) => { setAmount(next); setOrderId(crypto.randomUUID()); setError(""); };
  const cents = /^\d+(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : 0;
  const bps = index.ownerId && index.ownerId !== account?.id ? index.mandate.feeBps : 0;
  const total = cents + creatorFeeCents(cents, bps);
  const over = !!account && total > Math.round(buyingPower * 100);

  async function buy() {
    setBusy(true); setError("");
    try {
      const { order } = await transact({ action: "trade", order: { orderId, indexId: index.id, side: "buy", cents, quote: nav, feeBps: bps, copyOf: post.id } });
      if (!order) throw new Error("Couldn’t retrieve your order receipt.");
      setReceipt(order);
      onCopied();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Try again.");
      setOrderId((id) => cause instanceof TypeError ? id : crypto.randomUUID());
    } finally { setBusy(false); }
  }

  if (receipt) return (
    <div>
      <p role="status" className="text-[16px] font-semibold">You bought {index.name}</p>
      <p className="num mt-0.5 text-[13px] text-ink-3">{receipt.units.toFixed(4)} units for {usd(receipt.amount + receipt.fee)}</p>
      <ShareTrade order={receipt} onDone={() => { setReceipt(null); setOrderId(crypto.randomUUID()); onDone?.(); }} />
    </div>
  );
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (account && !busy && cents && !over) void buy(); }}>
      <label className={`flex h-16 items-center rounded-xl border px-4 ${over ? "border-down" : "border-line focus-within:border-brand"}`}>
        <span aria-hidden className="text-[28px] font-semibold text-ink-3">$</span>
        <input inputMode="decimal" aria-label="Amount in dollars" aria-invalid={over || undefined} maxLength={10} value={amount} disabled={busy}
          onChange={(event) => change(event.target.value.replace(/[^\d.]/g, ""))}
          className="num h-full w-full min-w-0 bg-transparent pl-1 text-[28px] font-semibold outline-none" />
      </label>
      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Amounts">
        {PRESETS.map((preset) => (
          <button key={preset} type="button" disabled={busy} aria-pressed={amount === String(preset)} onClick={() => change(String(preset))}
            className={`num min-h-10 rounded-full text-[14px] font-semibold transition-colors ${amount === String(preset) ? "bg-ink text-paper" : "bg-tray text-ink hover:bg-tray-hover"}`}>${preset}</button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-[13px] text-down">{error}</p>}
      {account
        ? <button type="submit" disabled={busy || !cents || over} className={`${BUY_BUTTON} mt-3`}>{busy ? "Buying…" : `Buy for ${usd(total / 100)}`}</button>
        : <SignInLink next="/feed" className={`${BUY_BUTTON} mt-3 grid place-items-center`}>Sign in to copy</SignInLink>}
      <p className={`num mt-2 text-center text-[13px] ${over ? "text-down" : "text-ink-3"}`}>
        {over ? `You have ${usd(buyingPower)} to spend.` : bps ? `Includes a ${feePercent(bps)} creator fee` : "No creator fee"}
      </p>
    </form>
  );
}

/** The ticket as a sheet from the bottom of a phone. */
export function CopyDialog({ onClose, ...ticket }: { post: FeedPost; index: Index; nav: number; bySymbol: Map<string, Stock>; onCopied: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(event) => { if (event.target === dialog.current) close(); }} aria-labelledby="copy-title"
      className="mx-auto mb-0 mt-auto w-full max-w-none rounded-t-2xl border border-line bg-panel p-0 text-ink backdrop:bg-black/60 sm:m-auto sm:max-w-[400px] sm:rounded-2xl">
      <div className="p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="copy-title" className="min-w-0 truncate text-[18px] font-semibold">{ticket.index.name}</h2>
          <button type="button" onClick={close} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-tray text-ink-2 hover:text-ink">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <CopyTicket {...ticket} onDone={close} />
      </div>
    </dialog>
  );
}
