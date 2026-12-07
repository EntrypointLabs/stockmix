"use client";

import Link from "next/link";
import { useState } from "react";
import { FEE_NOTICE_DAYS, feeDate, feeLabel, feePercent, MAX_FEE_BPS, parseFeePercent } from "@/lib/fees";
import { usd } from "@/lib/format";
import type { Index } from "@/lib/index-model";
import { useMarket } from "@/lib/market";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./account-form";
import { BUY_BUTTON, IndexMark, Toggle, Tray } from "./ui";

export function CreatorStudio({ stocks }: { stocks: Stock[] }) {
  const { ready, account, creator, indexes, error } = useStore();
  const market = useMarket(stocks);
  if (!ready || error) return <p role="status" className="pt-10">{error || "Loading creator studio…"}</p>;
  const earnings = creator.reduce((total, item) => total + item.earnings, 0);
  const purchases = creator.reduce((total, item) => total + item.purchases, 0);
  const volume = creator.reduce((total, item) => total + item.buyVolume, 0);

  return (
    <section className="pt-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Creator studio</h1>
          <p className="mt-2 max-w-xl text-sm text-ink-2">Track who holds your indexes, what they’ve bought, and the demo fees you’ve earned.</p>
        </div>
        {account && <Link href="/create" className="rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-white">Create index</Link>}
      </div>
      {!account ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Link href="/create" className="inline-flex rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-white">Build an index</Link>
          <SignInLink next="/creator" className="text-sm font-semibold underline underline-offset-4">Sign in to view your studio</SignInLink>
          <p className="basis-full text-sm text-ink-3">You can build and preview an index without an account. You sign in when you publish.</p>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-2 rounded-2xl border border-line p-4 sm:gap-6 sm:p-6">
            <Metric label="Fees earned" value={usd(earnings)} />
            <Metric label="Other buyers’ orders" value={String(purchases)} />
            <Metric label="Buy volume" value={usd(volume)} />
          </dl>
          <p className="mt-2 text-xs text-ink-3">Creator fees are credited to your demo buying power as purchases fill.</p>
          <div className="mt-8 space-y-4">
            {creator.length === 0 && (
              <Tray label="Your published indexes">
                <div className="p-5">
                  <h2 className="font-semibold">Publish your first index</h2>
                  <p className="my-3 text-sm text-ink-2">Set an optional purchase fee, from 0% to 5%. Share your index link so other demo accounts can find and buy it.</p>
                  <Link href="/create" className={`${BUY_BUTTON} grid max-w-52 place-items-center`}>Build an index</Link>
                </div>
              </Tray>
            )}
            {creator.map((item) => {
              const index = indexes.find((candidate) => candidate.id === item.indexId);
              if (!index) return null;
              const { weights, assets } = market.stats(index);
              return <Tray key={index.id}>
                <article className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <IndexMark weights={weights} hue={index.hue} />
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words font-semibold">{index.name}</h2>
                      <p className="text-xs text-ink-2">{feeLabel(index.mandate.feeBps)} fee · {index.publicBasket ? "public basket" : "basket for buyers only"}{index.pending ? " · Trim needs approval" : ""}</p>
                    </div>
                    <Link href={`/i/${index.id}`} className="rounded-full border border-line px-3 py-2 text-sm font-medium">View index</Link>
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-2 border-y border-line py-3 sm:gap-6">
                    <Metric label="Fees earned" value={usd(item.earnings)} />
                    <Metric label="External holders" value={String(item.holders.length)} />
                    <Metric label="Demo assets" value={usd(assets)} />
                  </dl>
                  <IndexSettings index={index} />
                  <details className="mt-4 text-sm">
                    <summary className="cursor-pointer font-medium">Who holds this index</summary>
                    {item.holders.length ? <ul className="mt-2 divide-y divide-line">
                      {item.holders.map((holder) => <li key={holder.handle} className="flex justify-between gap-3 py-2">
                        <span>@{holder.handle}</span><span className="num">{holder.units.toFixed(4)} units</span>
                      </li>)}
                    </ul> : <p className="mt-2 text-ink-2">As other accounts buy this index, their active positions appear here.</p>}
                  </details>
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer font-medium">Recent purchases</summary>
                    {item.recentPurchases.length ? <ul className="mt-2 divide-y divide-line">
                      {item.recentPurchases.map((purchase) => <li key={purchase.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2">
                        <span>@{purchase.handle} <span className="text-xs text-ink-3">{new Date(purchase.at).toLocaleDateString("en-US")}</span></span>
                        <span className="num">{usd(purchase.amount)} buy · {usd(purchase.fee)} fee</span>
                      </li>)}
                    </ul> : <p className="mt-2 text-ink-2">Purchases by other accounts will appear here.</p>}
                  </details>
                  <p className="mt-4 text-xs text-ink-3">{item.purchases} purchases by other accounts · {usd(item.buyVolume)} total buy volume</p>
                </article>
              </Tray>;
            })}
          </div>
        </>
      )}
    </section>
  );
}

/** Edit the creator fee and basket visibility after publishing. The server enforces the notice period. */
function IndexSettings({ index }: { index: Index }) {
  const transact = useStore((s) => s.transact);
  const current = index.mandate.feeBps;
  const [text, setText] = useState(String(current / 100));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const next = parseFeePercent(text);
  const pending = index.feeChange;

  async function save(change: { feeBps: number } | { publicBasket: boolean }) {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await transact({ action: "settings", indexId: index.id, change });
      setMessage("feeBps" in change
        ? change.feeBps > current ? `Scheduled. Buyers pay ${feePercent(current)} until the rise takes effect.` : "Saved."
        : "Saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-3 rounded-xl bg-tray p-3 text-sm sm:p-4">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (next !== null) void save({ feeBps: next }); }}>
        <label className="min-w-0 flex-1">
          <span className="block font-medium">Creator fee per purchase</span>
          <span className="mt-1 flex w-28 items-center rounded-lg border border-line bg-white px-2.5 focus-within:border-ink">
            <input inputMode="decimal" aria-label={`Creator fee for ${index.name}, percent`} value={text} maxLength={5}
              onChange={(event) => setText(event.target.value.replace(/[^\d.]/g, ""))}
              className="num w-full py-1.5 text-right font-semibold outline-none" />
            <span className="pl-1 text-ink-2">%</span>
          </span>
        </label>
        <button type="submit" disabled={busy || next === null || (next === current && !pending)}
          className="h-9 rounded-full bg-ink px-4 font-semibold text-white disabled:opacity-40">
          {next !== null && next > current ? "Schedule rise" : next === current && pending ? "Cancel rise" : "Update fee"}
        </button>
      </form>
      <p className={next === null ? "text-down" : "text-ink-2"}>
        {next === null ? `Enter 0 to ${feePercent(MAX_FEE_BPS)}, up to two decimals.`
          : `Cuts apply immediately. Rises take effect after ${FEE_NOTICE_DAYS} days’ notice, shown on the index page, so nobody pays more than the fee they saw.`}
      </p>
      {pending && <p className="font-medium">Rising to {feePercent(pending.bps)} on {feeDate(pending.at)}. Set {feePercent(current)} again to cancel.</p>}
      <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
        <span>
          <span className="block font-medium">Show the full basket to everyone</span>
          <span className="text-ink-2">{index.publicBasket ? "Anyone can see every holding." : "Only buyers see every holding."}</span>
        </span>
        <Toggle on={!!index.publicBasket} onChange={(on) => void save({ publicBasket: on })} label={`Public basket for ${index.name}`} />
      </div>
      {message && <p role="status" className="text-up">{message}</p>}
      {error && <p role="alert" className="text-down">{error}</p>}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div>
    <dt className="text-xs text-ink-2">{label}</dt>
    <dd className="num mt-1 break-words text-sm font-semibold sm:text-lg">{value}</dd>
  </div>;
}
