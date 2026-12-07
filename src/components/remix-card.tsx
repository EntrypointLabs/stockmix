"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { exactPct, usd } from "@/lib/format";
import { REMIX_UNLOCK_CENTS } from "@/lib/remix";
import { useStore, type Index } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./auth-shell";
import { BUY_BUTTON, QUIET_BUTTON, StockIcon, Tray } from "./ui";

const MAX_SLOTS = 8;
const fee = usd(REMIX_UNLOCK_CENTS / 100);

export const remixHref = (index: Index) => `/create?remix=${encodeURIComponent(index.id)}`;

/**
 * What the index page offers a creator in place of the trade card: start a new index from this one. A gated
 * basket shows only its teaser, so the card first takes the unlock payment, then becomes the Remix action.
 */
export function RemixCard({ index, bySymbol, ready }: { index: Index; bySymbol: Map<string, Stock>; ready: boolean }) {
  const account = useStore((s) => s.account);
  const buyingPower = useStore((s) => s.usdc);
  const transact = useStore((s) => s.transact);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [justUnlocked, setJustUnlocked] = useState(false);
  const confirmOpened = useRef(0);

  const locked = index.locked;
  const total = locked?.holdings ?? index.positions.length;
  const shown = locked ? locked.teaser.map((t) => t.symbol) : index.positions.map((p) => p.symbol);
  const hidden = total - shown.length;
  const mine = !!account && index.ownerId === account.id;
  const payee = index.ownerId ? `@${index.creator}` : "Mandate";
  const short = Math.round(buyingPower * 100) < REMIX_UNLOCK_CENTS;

  async function unlock() {
    // Pay sits where the first button was, so the second click of a double-click must not pay.
    if (busy || performance.now() - confirmOpened.current < 500) return;
    setBusy(true); setError("");
    try {
      await transact({ action: "unlock", indexId: index.id, cents: REMIX_UNLOCK_CENTS });
      setJustUnlocked(true);
      setConfirming(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Tray>
      <div className="p-5">
        <h2 className="text-lg font-semibold">{confirming ? "Confirm unlock" : mine ? "Remix your index" : `Remix ${index.name}`}</h2>
        <p className="mt-1 text-sm text-ink-2">
          {confirming ? `See every holding in ${index.name}, then build on it.` : "Start a new index from this one, then add your own picks."}
        </p>

        <HoldingSlots shown={shown} hidden={hidden} bySymbol={bySymbol} />
        <p className="num mt-2.5 text-[13px] font-medium" role="status">
          {locked ? <>{shown.length} of {total} holdings shown</>
            : justUnlocked ? <span className="text-up">All {total} holdings unlocked</span>
            : <>{total} {total === 1 ? "holding" : "holdings"}, ready to remix</>}
        </p>

        {error && <p role="alert" className="mt-3 text-sm text-down">{error}</p>}

        {!locked ? (
          <>
            <dl className="mt-3 divide-y divide-line text-sm">
              <Row k="Max per company" v={exactPct(index.mandate.maxWeight)} />
              <Row k="Cash reserve" v={index.mandate.cashFloor > 0 ? exactPct(index.mandate.cashFloor) : "None"} />
              {!mine && <Row k="Credited to" v={payee} />}
            </dl>
            <Link href={remixHref(index)} className={`${BUY_BUTTON} mt-4 grid place-items-center`}>Remix this index</Link>
          </>
        ) : (
          <>
            <dl className="mt-3 divide-y divide-line text-sm">
              <Row k={`Unlock ${hidden} more`} v={fee} />
              <Row k="Paid to" v={payee} />
              {account && <Row k="Buying power" v={usd(buyingPower)} />}
            </dl>
            {!account ? (
              <SignInLink next={`/i/${index.id}`} className={`${BUY_BUTTON} mt-4 grid place-items-center`}>Sign in to unlock</SignInLink>
            ) : confirming ? (
              <>
                <button type="button" disabled={busy} onClick={() => void unlock()} className={`${BUY_BUTTON} mt-4`}>
                  {busy ? "Unlocking…" : `Pay ${fee}`}
                </button>
                <button type="button" disabled={busy} onClick={() => { setConfirming(false); setError(""); }} className={QUIET_BUTTON}>Back</button>
              </>
            ) : (
              <>
                <button type="button" disabled={!ready || short} onClick={() => { confirmOpened.current = performance.now(); setConfirming(true); }} className={`${BUY_BUTTON} mt-4`}>
                  Unlock to remix · {fee}
                </button>
                {short
                  ? <p className="mt-3 text-sm text-down">Not enough buying power. <Link href="/transfer" className="font-semibold text-ink underline underline-offset-4">Add funds</Link></p>
                  : <p className="mt-3 text-xs text-ink-2">One payment. The basket stays unlocked for you.</p>}
              </>
            )}
          </>
        )}
      </div>
    </Tray>
  );
}

/** One circle per holding: logos for the ones this reader can see, padlocks for the ones withheld. */
function HoldingSlots({ shown, hidden, bySymbol }: { shown: string[]; hidden: number; bySymbol: Map<string, Stock> }) {
  const total = shown.length + hidden;
  const room = total > MAX_SLOTS ? MAX_SLOTS - 1 : MAX_SLOTS;
  const logos = shown.slice(0, hidden ? Math.min(shown.length, room - 1) : room);
  const locks = Math.min(hidden, room - logos.length);
  const extra = total - logos.length - locks;
  return (
    <ul className="mt-4 flex flex-wrap items-center gap-1.5" aria-label={hidden ? `${shown.length} holdings shown, ${hidden} locked` : `${total} holdings`}>
      {logos.map((symbol) => (
        <li key={symbol} title={symbol}><StockIcon stock={bySymbol.get(symbol)} size={30} /></li>
      ))}
      {Array.from({ length: locks }, (_, i) => (
        <li key={i} aria-hidden className="grid h-[30px] w-[30px] place-items-center rounded-full border border-dashed border-ink-3/50 text-ink-3"><LockIcon /></li>
      ))}
      {extra > 0 && <li aria-hidden className="num pl-0.5 text-[12px] font-medium text-ink-3">+{extra}</li>}
    </ul>
  );
}

export function LockIcon() {
  return <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>;
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-ink-3">{k}</dt>
      <dd className="num font-medium">{v}</dd>
    </div>
  );
}
