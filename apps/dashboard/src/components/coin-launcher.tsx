"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Address, WalletClient } from "viem";
import { confirmPrepared, connectBase, describeLaunchError, launchCost, openCoinSession, sendPrepared, stillFresh, type CoinSession } from "@/lib/base-chain";
import {
  coinTicker, coinUrl, dividendBasket, launchForm, MAX_BASKET_SLOTS, MAX_TRADE_FEE_BPS,
  type BasketSlot, type LaunchForm, type UnsignedTx, type Verdict,
} from "@/lib/basestonk";
import { ChainError, hasWallet, RevertedError } from "@/lib/chain";
import { usd } from "@/lib/format";
import type { Index } from "@/lib/index-model";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { useEmbeddedWallet } from "./embedded-wallet";
import { PRIMARY_PILL, sliceColor } from "./ui";

type Review = {
  form: LaunchForm; token: Address; tx: UnsignedTx; approvalTx: UnsignedTx | null; verdict: Verdict; expiresAtBlock: string;
  basket: BasketSlot[] | null; unavailable: string[]; holdings: number; wallet: Address; cost: { eth: number; affordable: boolean } | null;
};
/** A launch that was broadcast but not yet saved on the index, kept so a closed tab can't orphan the coin. */
type Pending = { address: Address; tx: `0x${string}` };

const pendingKey = (indexId: string) => `stockmix.coin.${indexId}`;
const noop = () => () => {};
const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const percent = (bps: number) => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
const FIELD = "mt-1 flex items-center rounded-lg border border-line bg-panel px-2.5 focus-within:border-brand";
const INPUT = "w-full min-w-0 bg-transparent py-2 text-[14px] font-semibold outline-none";
const ACTION = "h-10 rounded-full px-5 text-[13.5px] font-semibold transition-colors";

/** Launches a coin for a published index on BaseStonk: fill in the form, review what BaseStonk prepared, then sign. */
export function CoinLauncher({ index, stocks }: { index: Index; stocks: Stock[] }) {
  const embedded = useEmbeddedWallet();
  const account = useStore((s) => s.account);
  const refresh = useStore((s) => s.refresh);
  const stored = useSyncExternalStore(noop, () => localStorage.getItem(pendingKey(index.id)), () => null);
  const [name, setName] = useState(index.name);
  const [symbol, setSymbol] = useState(coinTicker(index.name));
  const [cap, setCap] = useState("5000");
  const [fee, setFee] = useState("1");
  const [share, setShare] = useState("50");
  const [pair, setPair] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [launched, setLaunched] = useState<Pending | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const session = useRef<CoinSession | null>(null);
  const client = useRef<{ wallet: WalletClient; address: Address } | null>(null);

  const pending = launched ?? (stored ? JSON.parse(stored) as Pending : null);
  const preview = dividendBasket(index.positions, stocks);
  const pairable = index.positions.filter((position) => stocks.some((stock) => stock.symbol === position.symbol && stock.address));
  const useEmbedded = Boolean(embedded?.signedIn && account);
  // Picking a wallet before Privy has restored the session would fall back to the browser extension.
  const walletLoading = embedded === null || embedded?.ready === false;

  const shortOfGas = review?.cost?.affordable === false;
  const canFund = shortOfGas && useEmbedded;
  useEffect(() => {
    if (!review || !shortOfGas) return;
    const timer = setInterval(() => {
      void launchCost(review.wallet, review.tx)
        .then((cost) => setReview((current) => current?.tx === review.tx ? { ...current, cost } : current))
        .catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [review, shortOfGas]);

  const bps = (text: string) => text.trim() === "" || !Number.isFinite(Number(text)) ? NaN : Math.round(Number(text) * 100);
  const draft = launchForm.safeParse({
    name, symbol, marketCapUsd: Number(cap), tradeFeeBps: bps(fee), holderShareBps: pair ? 0 : bps(share), pairSymbol: pair,
  });
  const invalid = draft.success ? "" : problem(draft.error.issues[0]?.path[0]);

  async function connect() {
    if (!client.current) {
      if (!useEmbedded && !hasWallet()) throw new ChainError("Sign in again to launch from your Stockmix wallet.");
      client.current = await connectBase(useEmbedded ? await embedded!.connect(8453) : undefined);
    }
    const { wallet, address } = client.current;
    const current = session.current;
    if (!current || current.wallet !== address || current.expiresAt < Date.now() + 60_000) session.current = await openCoinSession(wallet, address);
    return { wallet, address, bearer: session.current!.bearer };
  }

  async function post<T>(body: object): Promise<T> {
    const response = await fetch("/api/coin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) session.current = null;
    if (!response.ok) throw Object.assign(new ChainError(payload.error ?? "That didn’t work. Try again."), { status: response.status });
    return payload as T;
  }

  async function prepare(form: LaunchForm): Promise<Review> {
    const { address, bearer } = await connect();
    const prepared = await post<Omit<Review, "form" | "wallet" | "cost">>({ action: "prepare", indexId: index.id, bearer, form });
    const cost = await launchCost(address, prepared.tx).catch(() => null);
    return { ...prepared, form, wallet: address, cost };
  }

  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(label); setError("");
    try {
      await action();
    } catch (cause) {
      setError(describeLaunchError(cause));
    } finally {
      setBusy("");
    }
  }

  async function addEth() {
    try {
      await embedded!.addFunds("eip155:8453", "native-currency");
    } catch (cause) {
      if (!(cause instanceof Error && /closed|cancel/i.test(cause.message))) throw cause;
    }
  }

  function forget() {
    localStorage.removeItem(pendingKey(index.id));
    setLaunched(null);
  }

  async function attach(coin: Pending) {
    await confirmPrepared(coin.tx).catch((cause) => {
      if (cause instanceof RevertedError) forget();
      throw cause;
    });
    const { bearer } = await connect();
    // BaseStonk indexes a launch from its receipt, which can take a few seconds to reach it.
    for (let attempt = 0; ; attempt++) {
      try {
        await post({ action: "record", indexId: index.id, bearer, address: coin.address, tx: coin.tx });
        break;
      } catch (cause) {
        if (attempt >= 5 || (cause as { status?: number }).status !== 409) throw cause;
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
    localStorage.removeItem(pendingKey(index.id));
    await refresh();
  }

  async function launch(current: Review) {
    const { wallet } = await connect();
    let ready = current;
    if (ready.approvalTx) {
      await confirmPrepared(await sendPrepared(wallet, ready.approvalTx));
      ready = await prepare(current.form);
    } else if (!await stillFresh(ready.expiresAtBlock).catch(() => true)) {
      ready = await prepare(current.form);
    }
    if (ready.approvalTx) throw new ChainError("BaseStonk still needs an approval. Review the launch again.");
    const tx = await sendPrepared(wallet, ready.tx);
    const coin = { address: ready.token, tx };
    localStorage.setItem(pendingKey(index.id), JSON.stringify(coin));
    setLaunched(coin);
    await attach(coin);
  }

  if (index.coin) {
    return (
      <Shell>
        <p className="text-[15px] font-semibold">${index.coin.symbol} is live on Base</p>
        <p className="mt-1 text-ink-2">Its price, holders and your fees are on the index page.</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link href={`/i/${index.id}#coin`} className={PRIMARY_PILL}>View the coin</Link>
          <a href={coinUrl(index.coin.address)} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-ink-2 underline underline-offset-4 hover:text-ink">Open on BaseStonk</a>
        </div>
      </Shell>
    );
  }

  if (pending && !busy.startsWith("launch")) {
    return (
      <Shell>
        <p className="text-[15px] font-semibold">Your launch was sent. One step left.</p>
        <p className="mt-1 text-ink-2">Sign once more to attach <span className="num">{short(pending.address)}</span> to this index. It’s free and sends no transaction.</p>
        <div className="mt-3"><button type="button" disabled={!!busy || walletLoading} onClick={() => void run("attach", () => attach(pending))} className={`${ACTION} bg-brand text-white hover:bg-brand-deep disabled:bg-panel disabled:text-ink-3`}>{busy ? "Attaching…" : "Attach the coin"}</button></div>
        {error && <p role="alert" className="mt-3 text-down">{error}</p>}
      </Shell>
    );
  }

  if (review) {
    const { form, basket, cost, verdict } = review;
    const short_eth = cost ? `${cost.eth.toLocaleString("en-US", { maximumSignificantDigits: 2 })} ETH` : "";
    return (
      <Shell>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-[15px] font-semibold">Launch ${form.symbol} on Base</p>
          <p className="flex items-center gap-1.5 text-[12.5px] text-up"><Check />{verdict.checks.length} of {verdict.checks.length} BaseStonk checks passed</p>
        </div>
        <dl className="num mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 border-y border-line py-3 text-[13.5px]">
          <dt className="text-ink-3">Opens at</dt><dd className="text-right font-medium">{usd(form.marketCapUsd, 0)} market cap</dd>
          <dt className="text-ink-3">Trade fee</dt><dd className="text-right font-medium">{percent(form.tradeFeeBps)}{basket ? `, ${percent(form.holderShareBps)} of it to holders` : ""}</dd>
          <dt className="text-ink-3">Trades against</dt><dd className="text-right font-medium">{form.pairSymbol ?? "USDC"}</dd>
          <dt className="text-ink-3">Coin address</dt><dd className="truncate text-right font-medium" title={review.token}>{short(review.token)}</dd>
          <dt className="text-ink-3">Network fee</dt><dd className="text-right font-medium">{cost ? `About ${short_eth}` : "Shown by your wallet"}</dd>
        </dl>
        {basket && <BasketBar slots={basket} hue={index.hue} className="mt-3" />}
        <ul className="mt-3 space-y-1 text-[13px] text-ink-2">
          {review.unavailable.length > 0 && <li>{list(review.unavailable)} can’t be paid as a dividend on Base yet, so {review.unavailable.length > 1 ? "they’re" : "it’s"} left out.</li>}
          {basket && !index.publicBasket && <li>The dividend basket is public on Base, so anyone can see these holdings.</li>}
          {cost && !cost.affordable
            ? <li className="text-down">{canFund
              ? <>Your wallet needs about {short_eth} on Base to pay the network fee. Launch unlocks when it arrives.</>
              : <>Add about {short_eth} on Base to <span className="num select-all break-all">{review.wallet}</span> to pay the network fee. This updates when it arrives.</>}</li>
            : <li>This is a real transaction on Base. Once it’s sent it can’t be undone.</li>}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          {canFund ? (
            <button type="button" disabled={!!busy} onClick={() => void run("fund", addEth)}
              className={`${ACTION} bg-brand text-white hover:bg-brand-deep disabled:bg-panel disabled:text-ink-3`}>
              {busy === "fund" ? "Opening…" : "Add ETH on Base"}
            </button>
          ) : (
            <button type="button" disabled={!!busy || cost?.affordable === false} onClick={() => void run("launch", () => launch(review))}
              className={`${ACTION} bg-brand text-white hover:bg-brand-deep disabled:bg-panel disabled:text-ink-3`}>
              {busy === "launch" ? (launched ? "Waiting for Base…" : "Confirm in your wallet…") : "Launch on Base"}
            </button>
          )}
          <button type="button" disabled={!!busy} onClick={() => { setReview(null); setError(""); }} className={`${ACTION} bg-panel text-ink hover:bg-tray-hover`}>Back</button>
        </div>
        {error && <p role="alert" className="mt-3 text-down">{error}</p>}
      </Shell>
    );
  }

  return (
    <Shell>
      <form onSubmit={(event) => { event.preventDefault(); if (draft.success) void run("review", async () => setReview(await prepare(draft.data))); }}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <label className="col-span-2 font-medium sm:col-span-1">Coin name
            <span className={FIELD}><input value={name} maxLength={64} onChange={(event) => setName(event.target.value)} className={INPUT} /></span>
          </label>
          <label className="col-span-2 font-medium sm:col-span-1">Ticker
            <span className={FIELD}><span className="pr-0.5 text-ink-3">$</span>
              <input value={symbol} maxLength={10} autoCapitalize="characters" onChange={(event) => setSymbol(event.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase())} className={`num ${INPUT}`} /></span>
          </label>
          <label className="font-medium">Opening cap
            <span className={FIELD}><span className="pr-0.5 text-ink-3">$</span>
              <input inputMode="numeric" value={cap} maxLength={9} onChange={(event) => setCap(event.target.value.replace(/\D/g, ""))} className={`num ${INPUT}`} /></span>
          </label>
          <label className="font-medium">Trade fee
            <span className={FIELD}><input inputMode="decimal" value={fee} maxLength={5} onChange={(event) => setFee(event.target.value.replace(/[^\d.]/g, ""))} className={`num text-right ${INPUT}`} />
              <span className="pl-1 text-ink-2">%</span></span>
          </label>
        </div>

        <fieldset className="mt-4 border-t border-line pt-3">
          <legend className="sr-only">What holders earn</legend>
          <div className="flex w-fit max-w-full rounded-full bg-panel p-0.5 text-[12.5px] font-semibold" role="group" aria-label="What holders earn">
            {[{ value: false, label: "Pays index dividends" }, { value: true, label: "Paired with a stock" }].map((option) => (
              <button key={option.label} type="button" aria-pressed={!!pair === option.value} disabled={option.value && !pairable.length}
                onClick={() => { setPair(option.value ? pair ?? pairable[0].symbol : null); setError(""); }}
                className={`min-h-9 rounded-full px-3.5 py-1 transition-colors ${!!pair === option.value ? "bg-ink text-paper" : "text-ink-2 hover:text-ink"}`}>{option.label}</button>
            ))}
          </div>
          {pair ? (
            <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-2">
              <label className="font-medium">Stock
                <span className={FIELD}>
                  <select value={pair} onChange={(event) => setPair(event.target.value)} className={`num ${INPUT} pr-1`}>
                    {pairable.map((position) => <option key={position.symbol} value={position.symbol}>{position.symbol}</option>)}
                  </select>
                </span>
              </label>
              <p className="min-w-0 flex-1 basis-56 pb-2 text-ink-2">The coin trades against {pair}’s token. A stock-paired coin pays no dividends.</p>
            </div>
          ) : (
            <div className="mt-3 grid items-end gap-x-4 gap-y-3 sm:grid-cols-[112px_minmax(0,1fr)]">
              <label className="font-medium">Paid to holders
                <span className={FIELD}><input inputMode="numeric" value={share} maxLength={3} onChange={(event) => setShare(event.target.value.replace(/\D/g, ""))} className={`num text-right ${INPUT}`} />
                  <span className="pl-1 text-ink-2">%</span></span>
              </label>
              {preview.slots.length > 0 && <BasketBar slots={preview.slots} hue={index.hue} className="pb-1" />}
              <p className="text-ink-2 sm:col-span-2">
                BaseStonk can’t pair a coin with a stock and also pay dividends, so this one trades against USDC and pays holders that share of its fees in
                {preview.holdings > MAX_BASKET_SLOTS ? ` the index’s ${MAX_BASKET_SLOTS} largest stocks.` : " the index’s stocks."}
              </p>
            </div>
          )}
        </fieldset>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="submit" disabled={!!busy || !draft.success || walletLoading} className={`${ACTION} bg-brand text-white hover:bg-brand-deep disabled:bg-panel disabled:text-ink-3`}>
            {busy ? "Checking with BaseStonk…" : "Review launch"}
          </button>
          <p className={`min-w-0 flex-1 basis-56 text-[13px] ${invalid ? "text-down" : "text-ink-3"}`}>{invalid || (walletLoading ? "Getting your wallet ready…" : "Nothing is sent yet. You sign once to let BaseStonk check the launch.")}</p>
        </div>
        {error && <p role="alert" className="mt-3 text-down">{error}</p>}
      </form>
    </Shell>
  );
}

/** The row's entry point: opens the launcher, or links to the coin once there is one. */
export function CoinButton({ index, open, onToggle }: { index: Index; open: boolean; onToggle: () => void }) {
  const restricted = useStore((s) => s.restricted);
  if (index.coin) return <Link href={`/i/${index.id}#coin`} aria-label={`$${index.coin.symbol}, the coin for ${index.name}`} className="num max-w-[104px] truncate rounded-full bg-tray px-3 py-1.5 text-[12.5px] font-semibold transition-colors hover:bg-tray-hover">${index.coin.symbol}</Link>;
  if (restricted) return null;
  return (
    <button type="button" aria-expanded={open} aria-label={open ? "Close the coin launcher" : `Launch a coin for ${index.name}`} onClick={onToggle}
      className="whitespace-nowrap rounded-full bg-tray px-3 py-1.5 text-[12.5px] font-semibold transition-colors hover:bg-tray-hover">
      {open ? "Close" : "+ Coin"}
    </button>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl bg-tray p-3 text-sm sm:p-4">{children}</div>;
}

/** The dividend basket as one bar in the index's own shades, with each stock's share underneath. */
function BasketBar({ slots, hue, className = "" }: { slots: BasketSlot[]; hue: number; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`Dividend basket: ${slots.map((slot) => `${slot.symbol} ${percent(slot.weightBps)}`).join(", ")}`}>
        {slots.map((slot, i) => <span key={slot.symbol} className="h-full" style={{ flexGrow: slot.weightBps, flexBasis: 0, background: sliceColor(hue, i, slots.length) }} />)}
      </div>
      <p className="num mt-1.5 truncate text-[12px] text-ink-3" aria-hidden>{slots.map((slot) => `${slot.symbol} ${Math.round(slot.weightBps / 100)}%`).join(" · ")}</p>
    </div>
  );
}

function Check() {
  return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
}

const list = (items: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(items);

function problem(field: PropertyKey | undefined) {
  switch (field) {
    case "name": return "Give the coin a name.";
    case "symbol": return "Use 2 to 10 letters or digits for the ticker.";
    case "marketCapUsd": return "Enter an opening market cap in dollars.";
    case "tradeFeeBps": return `Enter a trade fee from 0.01% to ${MAX_TRADE_FEE_BPS / 100}%.`;
    case "holderShareBps": return "Pay holders between 1% and 100% of the fees.";
    default: return "Check the form.";
  }
}
