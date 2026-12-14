"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Address, WalletClient } from "viem";
import { ChainError, MIN_GAS, RevertedError, confirmPayment, connectWallet, describeError, gasBalance, hasWallet, usdcReady, sendUsdc, usdcBalance } from "@/lib/chain";
import { exactPct, usd } from "@/lib/format";
import { REMIX_UNLOCK_CENTS } from "@/lib/remix";
import { LIVE } from "@/lib/network";
import { useStore, type Index } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./auth-shell";
import { useEmbeddedWallet } from "./embedded-wallet";
import { BUY_BUTTON, QUIET_BUTTON, Skeleton, StockIcon, Tray } from "./ui";

const MAX_SLOTS = 8;
const fee = usd(REMIX_UNLOCK_CENTS / 100);

export const remixHref = (index: Index) => `/create?remix=${encodeURIComponent(index.id)}`;

/**
 * What the index page offers a creator in place of the trade card: start a new index from this one. A gated
 * basket shows only its teaser, so the card first takes the unlock payment, then becomes the Remix action.
 */
export function RemixCard({ index, bySymbol, ready }: { index: Index; bySymbol: Map<string, Stock>; ready: boolean }) {
  const account = useStore((s) => s.account);
  const linked = useStore((s) => s.wallets);
  const transact = useStore((s) => s.transact);
  const embedded = useEmbeddedWallet();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [short, setShort] = useState(false);
  const [quote, setQuote] = useState<{ payee: Address; toCreator: boolean } | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [justUnlocked, setJustUnlocked] = useState(false);
  const confirmOpened = useRef(0);

  const locked = index.locked;
  const total = locked?.holdings ?? index.positions.length;
  const shown = locked ? locked.teaser.map((t) => t.symbol) : index.positions.map((p) => p.symbol);
  const hidden = total - shown.length;
  const mine = !!account && index.ownerId === account.id;
  const author = index.ownerId ? `@${index.creator}` : "Stockmix";
  const useEmbedded = Boolean(embedded?.signedIn && account);
  // Until both the session and Privy have loaded, there is no telling who is signed in or which wallet pays.
  const settled = ready && (embedded === undefined || Boolean(embedded?.ready));
  const canPay = usdcReady && (useEmbedded || hasWallet());
  const walletAddress = useEmbedded ? embedded?.address ?? null : null;
  const paidKey = `mandate-unlock:${account?.id}:${index.id}`;

  /** Server refusals are shown as written; left as plain errors, `describeError` would reword them as wallet failures. */
  const ask = <T extends object>(action: Parameters<typeof transact>[0]) => transact<T>(action).catch((cause) => {
    throw new ChainError(cause instanceof Error ? cause.message : "Try again.");
  });

  useEffect(() => {
    if (!locked || !walletAddress) return;
    let live = true;
    usdcBalance(walletAddress).then((value) => { if (live) setBalance(value); }, () => {});
    return () => { live = false; };
  }, [locked, walletAddress]);

  async function review() {
    confirmOpened.current = performance.now();
    setConfirming(true); setError(""); setShort(false);
    try {
      const next = await ask<{ payee?: Address; cents?: number; toCreator?: boolean }>({ action: "unlock-quote", indexId: index.id });
      if (!next.payee || next.cents !== REMIX_UNLOCK_CENTS) throw new ChainError("The unlock price changed. Refresh to review it.");
      setQuote({ payee: next.payee, toCreator: !!next.toCreator });
    } catch (cause) {
      setError(describeError(cause));
    }
  }

  async function linkAndFuel(client: WalletClient, address: Address) {
    const lower = address.toLowerCase() as Address;
    if (!linked.includes(lower)) {
      const { message } = await ask<{ message?: string }>({ action: "wallet-challenge", address: lower });
      if (!message) throw new ChainError("Couldn’t set up your wallet. Try again.");
      const signature = await client.signMessage({ account: address, message });
      await ask({ action: "wallet-link", address: lower, signature });
    }
    if (!LIVE && useEmbedded && await gasBalance(address) < MIN_GAS) await ask({ action: "gas", address: lower });
  }

  async function unlock() {
    // Pay sits where the first button was, so the second click of a double-click must not pay.
    if (busy || !quote || performance.now() - confirmOpened.current < 500) return;
    setBusy("Opening your wallet…"); setError(""); setShort(false);
    try {
      // The hash is kept from the moment the payment is broadcast, so a reload or a failed wait resumes that
      // payment instead of sending a second one.
      let hash = sessionStorage.getItem(paidKey) as `0x${string}` | null;
      if (!hash) {
        const { wallet: client, address } = await connectWallet(useEmbedded ? await embedded!.connect() : undefined);
        await linkAndFuel(client, address);
        const held = await usdcBalance(address);
        setBalance(held);
        if (Math.round(held * 100) < REMIX_UNLOCK_CENTS) { setShort(true); return; }
        setBusy("Paying…");
        hash = await sendUsdc(client, quote.payee, REMIX_UNLOCK_CENTS);
        sessionStorage.setItem(paidKey, hash);
      }
      setBusy("Confirming payment…");
      await confirmPayment(hash);
      setBusy("Unlocking…");
      await ask({ action: "unlock", indexId: index.id, hash });
      sessionStorage.removeItem(paidKey);
      setJustUnlocked(true);
      setConfirming(false);
    } catch (cause) {
      if (cause instanceof RevertedError) sessionStorage.removeItem(paidKey);
      setError(describeError(cause));
    } finally {
      setBusy("");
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
              {!mine && <Row k="Credited to" v={author} />}
            </dl>
            <Link href={remixHref(index)} className={`${BUY_BUTTON} mt-4 grid place-items-center`}>Remix this index</Link>
          </>
        ) : (
          <>
            <dl className="mt-3 divide-y divide-line text-sm">
              <Row k={`Unlock ${hidden} more`} v={fee} />
              {confirming && quote && <Row k="Paid to" v={quote.toCreator ? author : "Stockmix"} />}
              {balance !== null && <Row k="Wallet balance" v={`${usd(balance)} USDC`} />}
            </dl>
            {short && (
              <p className="mt-3 text-sm text-down">
                Your wallet needs {fee} in USDC. <Link href="/transfer" className="font-medium text-ink underline underline-offset-2">Add funds</Link>
              </p>
            )}
            {!settled ? (
              <Skeleton className="mt-4 h-12 rounded-full" />
            ) : !account ? (
              <SignInLink next={`/i/${index.id}`} className={`${BUY_BUTTON} mt-4 grid place-items-center`}>Sign in to unlock</SignInLink>
            ) : confirming ? (
              <>
                <button type="button" disabled={!!busy || !quote} onClick={() => void unlock()} className={`${BUY_BUTTON} mt-4`}>
                  {busy || `Pay ${fee}`}
                </button>
                <button type="button" disabled={!!busy} onClick={() => { setConfirming(false); setError(""); setShort(false); }} className={QUIET_BUTTON}>Back</button>
              </>
            ) : canPay ? (
              <>
                <button type="button" onClick={() => void review()} className={`${BUY_BUTTON} mt-4`}>
                  Unlock to remix · {fee}
                </button>
                <p className="mt-3 text-xs text-ink-2">One USDC payment from your wallet. The basket stays unlocked for you.</p>
              </>
            ) : usdcReady && embedded ? (
              <>
                <SignInLink next={`/i/${index.id}`} className={`${BUY_BUTTON} mt-4 grid place-items-center`}>Sign in again to pay</SignInLink>
                <p className="mt-3 text-xs text-ink-2">The {fee} unlock is paid in USDC from your Stockmix wallet.</p>
              </>
            ) : (
              <>
                <button type="button" disabled className={`${BUY_BUTTON} mt-4`}>Unlock to remix · {fee}</button>
                <p className="mt-3 text-xs text-ink-2">
                  {usdcReady ? `Install a browser wallet such as Coinbase Wallet to pay the ${fee} unlock in USDC.` : "Unlocking isn’t available right now."}
                </p>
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
