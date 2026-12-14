"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { FEE_NOTICE_DAYS, feeDate, feeLabel, feePercent, MAX_FEE_BPS, parseFeePercent } from "@/lib/fees";
import { compactUsd, usd } from "@/lib/format";
import type { Index } from "@/lib/index-model";
import { useMarket } from "@/lib/market";
import { LIVE } from "@/lib/network";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./auth-shell";
import { Spark } from "./chart";
import { CoinButton, CoinLauncher } from "./coin-launcher";
import { DashboardSkeleton } from "./skeletons";
import { BUY_BUTTON, Delta, EmptyIcons, EmptyState, IndexMark, Info, PRIMARY_PILL, Toggle } from "./ui";

const DAYS = 30;

export function CreatorStudio({ stocks }: { stocks: Stock[] }) {
  const { ready, account, creator, indexes, error } = useStore();
  const market = useMarket(stocks);
  const [metric, setMetric] = useState<"fees" | "volume">("fees");
  const [open, setOpen] = useState<{ id: string; panel: "settings" | "coin" } | null>(null);
  // Read the clock on the client only; prerendering cannot use the current time.
  const today = useSyncExternalStore(noop, currentDay, () => 0);
  if (error) return <p role="alert" className="pt-10 text-down">{error}</p>;
  if (!ready || !today) return <DashboardSkeleton label="Loading your studio" />;

  if (!account) return (
    <section className="pt-10">
      <h1 className="text-3xl font-semibold tracking-tight">Studio</h1>
      <p className="mt-2 max-w-xl text-sm text-ink-2">Track who holds your indexes, what they’ve bought, and the fees you’ve earned.</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <SignInLink next="/creator" className="inline-flex rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-deep">Sign in</SignInLink>
        <p className="basis-full text-sm text-ink-3">You can <Link href="/create" className="text-ink underline underline-offset-4">build and preview an index</Link> without an account. You sign in when you publish.</p>
      </div>
    </section>
  );

  const shown = (id: string, panel: "settings" | "coin") => open?.id === id && open.panel === panel;
  const toggle = (id: string, panel: "settings" | "coin") => setOpen(shown(id, panel) ? null : { id, panel });

  const rows = creator.flatMap((item) => {
    const index = indexes.find((candidate) => candidate.id === item.indexId);
    return index ? [{ item, index, ...market.stats(index) }] : [];
  });
  const earnings = creator.reduce((total, item) => total + item.earnings, 0);
  const purchases = creator.reduce((total, item) => total + item.purchases, 0);
  const volume = creator.reduce((total, item) => total + item.buyVolume, 0);
  const holders = creator.reduce((total, item) => total + item.holders.length, 0);
  const assets = rows.reduce((total, row) => total + row.assets, 0);

  // One value per day for the last 30 days, all indexes together.
  const days = Array.from({ length: DAYS }, (_, i) => today - (DAYS - 1 - i));
  const perDay = days.map((day) => creator.reduce((acc, item) => {
    const hit = item.daily?.find((d) => d.day === day);
    return { fees: acc.fees + (hit?.fees ?? 0), volume: acc.volume + (hit?.volume ?? 0), buys: acc.buys + (hit?.buys ?? 0) };
  }, { fees: 0, volume: 0, buys: 0 }));

  const latest = creator.flatMap((item) => item.recentPurchases.map((p) => ({ ...p, index: indexes.find((i) => i.id === item.indexId)?.name ?? item.indexId })))
    .sort((a, b) => b.at - a.at).slice(0, 8);
  const topHolders = [...creator.flatMap((item) => item.holders.map((h) => {
    const row = rows.find((r) => r.item === item);
    return { handle: h.handle, value: h.units * (row?.nav ?? 0), index: row?.index.name ?? "" };
  }))].sort((a, b) => b.value - a.value).slice(0, 6);

  const board = [...indexes.filter((i) => !i.sample).reduce((map, index) => {
    const entry = map.get(index.creator) ?? { handle: index.creator, holders: 0, assets: 0, indexes: 0 };
    map.set(index.creator, { ...entry, holders: entry.holders + index.holders, assets: entry.assets + market.stats(index).assets, indexes: entry.indexes + 1 });
    return map;
  }, new Map<string, { handle: string; holders: number; assets: number; indexes: number }>()).values()]
    .sort((a, b) => b.assets - a.assets || b.holders - a.holders);
  // Only creators someone actually holds are ranked; a lone row at $0 is not a leaderboard.
  const ranked = board.filter((c) => c.assets > 0 || c.holders > 0);
  const myRank = ranked.findIndex((c) => c.handle === account.handle);

  const header = (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-[15px] font-medium text-ink-2">@{account.handle}</h1>
      {myRank >= 0 && ranked.length > 1 && <span className="num rounded-full bg-tray px-3 py-1.5 text-[13px] font-semibold">Rank #{myRank + 1} of {ranked.length}</span>}
    </div>
  );
  const firstIndex = rows[0]?.index.id;
  const steps: Step[] = [
    { title: "Publish your first index", body: "Pick the stocks and rules, then set an optional fee from 0% to 5%.", done: rows.length > 0, href: "/create", cta: "Build an index" },
    { title: "Get your first buyer", body: "Share your index link. Other accounts’ buys show up here.", done: purchases > 0, href: firstIndex ? `/i/${firstIndex}` : undefined, cta: "Open your index" },
    { title: "Earn your first fee", body: "You earn your creator fee on every buy.", done: earnings > 0 },
  ];
  const leaderboard = (
    <Panel title="Creator leaderboard" aside="By assets">
      {ranked.length ? <ol className="divide-y divide-line">
        {ranked.slice(0, 6).map((c, i) => (
          <li key={c.handle}>
            <Link href={`/u/${encodeURIComponent(c.handle)}`} className={`grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-2 px-4 py-2.5 text-[13px] hover:bg-tray ${c.handle === account.handle ? "bg-tray" : ""}`}>
              <span className={`num text-[12px] font-semibold ${i < 3 ? "text-ink" : "text-ink-3"}`}>{i + 1}</span>
              <span className="truncate font-semibold">@{c.handle}{c.handle === account.handle && <span className="ml-1.5 text-[12px] font-medium text-ink-3">You</span>}</span>
              <span className="num text-right"><span className="font-semibold">{compactUsd(c.assets)}</span><span className="ml-2 text-[11.5px] text-ink-3">{c.holders} holders</span></span>
            </Link>
          </li>
        ))}
      </ol> : <EmptyState icon={EmptyIcons.chart} title="No rankings yet" body="Creators rank here once people hold their indexes." className="py-7" />}
    </Panel>
  );

  if (rows.length === 0) return (
    <section>
      {header}
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Checklist steps={steps} />
        {leaderboard}
      </div>
    </section>
  );

  return (
    <section>
      {header}
      {steps.some((step) => !step.done) && <div className="mb-3"><Checklist steps={steps} /></div>}

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-3">
          <section className="rounded-2xl border border-line bg-panel" aria-labelledby="daily-title">
            <div className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="daily-title" className="flex items-center gap-1 text-[15px] font-semibold">
                  {metric === "fees" ? "Fees earned" : "Buy volume"}
                  <Info text={metric === "fees"
                    ? LIVE ? "Creator fees from other accounts’ buys, plus unlocks of your baskets, paid in USDC to the first wallet you linked."
                    : "Creator fees from other accounts’ buys, credited to your buying power, plus USDC paid to your linked wallet to unlock your baskets for remixing."
                    : "Total dollars other accounts have put into your indexes."} label={metric === "fees" ? "Fees earned" : "Buy volume"} />
                </h2>
                <div className="flex rounded-full bg-tray p-0.5 text-[12.5px] font-semibold" role="group" aria-label="Chart metric">
                  {(["fees", "volume"] as const).map((m) => (
                    <button key={m} type="button" aria-pressed={metric === m} onClick={() => setMetric(m)}
                      className={`min-h-9 rounded-full px-3.5 py-1 transition-colors ${metric === m ? "bg-brand text-white" : "text-ink-2 hover:text-ink"}`}>{m === "fees" ? "Fees" : "Volume"}</button>
                  ))}
                </div>
              </div>
              <DailyBars values={perDay.map((d) => d[metric])} days={days} />
            </div>
            <dl className="grid grid-cols-2 divide-x divide-y divide-line border-t border-line sm:grid-cols-4 sm:divide-y-0">
              <Stat label="Buy volume" value={usd(volume)} />
              <Stat label="Buyers’ orders" value={purchases.toLocaleString()} />
              <Stat label="Holders" value={holders.toLocaleString()} />
              <Stat label="In your indexes" value={compactUsd(assets)} />
            </dl>
          </section>

          <section className="overflow-hidden rounded-2xl border border-line bg-panel" aria-labelledby="indexes-title">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <h2 id="indexes-title" className="text-[15px] font-semibold">Your indexes</h2>
              <span className="num text-[12px] text-ink-3">{rows.length} published</span>
            </div>
            {rows.length === 0 ? (
              <EmptyState icon={EmptyIcons.plus} title="Publish your first index"
                body="Pick the stocks and rules, set an optional fee from 0% to 5%, then share the link so others can buy it."
                action={<Link href="/create" className={PRIMARY_PILL}>Build an index</Link>} />
            ) : (
              <>
                <div className="hidden grid-cols-[minmax(0,1.5fr)_90px_80px_90px_70px_90px_140px] 2xl:grid-cols-[minmax(0,1.5fr)_90px_80px_90px_70px_90px_196px] gap-3 px-5 pb-2 pt-3 text-[11px] font-medium uppercase tracking-wide text-ink-3 md:grid">
                  <span>Index</span><span className="text-right">Price</span><span className="text-right">30D</span><span className="text-right">Assets</span><span className="text-right">Holders</span><span className="text-right">Fees</span><span />
                </div>
                <ul className="divide-y divide-line">
                  {rows.map(({ item, index, nav, d30, series, weights, assets: indexAssets }) => (
                    <li key={index.id}>
                      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-3 px-5 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.5fr)_90px_80px_90px_70px_90px_140px] 2xl:grid-cols-[minmax(0,1.5fr)_90px_80px_90px_70px_90px_196px]">
                        <div className="flex min-w-0 items-center gap-3">
                          <IndexMark weights={weights} hue={index.hue} size={30} />
                          <div className="min-w-0">
                            <Link href={`/i/${index.id}`} className="block truncate text-[14px] font-semibold hover:underline">{index.name}</Link>
                            <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-3">
                              {feeLabel(index.mandate.feeBps)} fee · {index.publicBasket ? "public" : "buyers only"}
                              {index.pending && <span className="rounded bg-tray px-1.5 py-0.5 font-semibold text-ink">Trim needs approval</span>}
                            </span>
                          </div>
                        </div>
                        <span className="num hidden text-right text-[14px] font-semibold md:block">{usd(nav)}</span>
                        <span className="hidden justify-end md:flex"><Delta value={d30} className="text-[13px]" /></span>
                        <span className="num hidden text-right text-[14px] md:block">{compactUsd(indexAssets)}</span>
                        <span className="num hidden text-right text-[14px] md:block">{item.holders.length}</span>
                        <span className="num hidden text-right text-[14px] font-semibold text-up md:block">{usd(item.earnings)}</span>
                        <div className="flex items-center gap-2 pl-[42px] sm:justify-end sm:pl-0">
                          <Spark values={series.slice(-30)} className="hidden h-6 w-12 2xl:block" />
                          <CoinButton index={index} open={shown(index.id, "coin")} onToggle={() => toggle(index.id, "coin")} />
                          <button type="button" aria-expanded={shown(index.id, "settings")} onClick={() => toggle(index.id, "settings")}
                            className="rounded-full border border-line px-3 py-1.5 text-[12.5px] font-semibold transition-colors hover:bg-tray">
                            {shown(index.id, "settings") ? "Close" : "Manage"}
                          </button>
                        </div>
                      </div>
                      {shown(index.id, "settings") && <div className="px-5 pb-5"><IndexSettings index={index} /></div>}
                      {shown(index.id, "coin") && <div className="px-5 pb-5"><CoinLauncher index={index} stocks={stocks} /></div>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>

        <aside className="space-y-3">
          <Panel title="Latest buys" aside="Other accounts">
            {latest.length ? (
              <ul className="divide-y divide-line">
                {latest.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">@{p.handle}</span>
                      <span className="block truncate text-[11.5px] text-ink-3">{p.index} · {new Date(p.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                    </span>
                    <span className="num shrink-0 text-right">
                      <span className="block font-semibold text-up">+{usd(p.amount)}</span>
                      <span className="block text-[11.5px] text-ink-3">{usd(p.fee)} fee</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : <EmptyState icon={EmptyIcons.cart} title="No buys yet" body="When someone buys one of your indexes, it shows up here with the fee you earned." className="py-7" />}
          </Panel>

          <Panel title="Top holders" aside="By position value">
            {topHolders.length ? (
              <ul className="space-y-1 px-2 py-2">
                {topHolders.map((h, i) => (
                  <li key={`${h.handle}-${h.index}`} className="relative flex items-center justify-between rounded-md px-2 py-1.5 text-[13px]">
                    <span aria-hidden className="absolute inset-y-0.5 left-0 rounded-md bg-tray" style={{ width: `${(h.value / topHolders[0].value) * 100}%` }} />
                    <span className="relative flex min-w-0 items-center gap-2"><span className="num w-3 text-[11px] text-ink-3">{i + 1}</span><span className="truncate font-semibold">@{h.handle}</span></span>
                    <span className="num relative font-semibold">{usd(h.value)}</span>
                  </li>
                ))}
              </ul>
            ) : <EmptyState icon={EmptyIcons.users} title="No holders yet" body="Share your index link. The largest positions in your indexes will rank here." className="py-7" />}
          </Panel>

          {leaderboard}
        </aside>
      </div>
    </section>
  );
}

function Panel({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {aside && <span className="text-[11.5px] text-ink-3">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-5 py-3.5">
      <dt className="text-[12px] text-ink-3">{label}</dt>
      <dd className="num mt-0.5 text-[16px] font-semibold">{value}</dd>
    </div>
  );
}

type Step = { title: string; body: string; done: boolean; href?: string; cta?: string };

/** Where a new creator is and the one thing to do next. Only the first unfinished step carries a button. */
function Checklist({ steps }: { steps: Step[] }) {
  const doneCount = steps.filter((step) => step.done).length;
  const next = steps.findIndex((step) => !step.done);
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-panel" aria-labelledby="start-title">
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h2 id="start-title" className="text-[15px] font-semibold">Get started</h2>
        <span className="num text-[12px] text-ink-3">{doneCount} of {steps.length}</span>
      </div>
      <ol className="divide-y divide-line">
        {steps.map((step, i) => (
          <li key={step.title} className="flex items-center gap-4 px-5 py-4">
            <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold ${step.done ? "bg-up text-white" : i === next ? "bg-brand text-white" : "bg-tray text-ink-3"}`}>
              {step.done ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-[14px] font-semibold ${step.done ? "text-ink-3 line-through" : ""}`}>{step.title}</p>
              {!step.done && <p className="text-[13px] text-ink-3">{step.body}</p>}
            </div>
            {i === next && step.href && step.cta && <Link href={step.href} className={`${PRIMARY_PILL} shrink-0`}>{step.cta}</Link>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Daily bars with a hover readout; the latest day is marked in brand red. */
function DailyBars({ values, days }: { values: number[]; days: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...values, 0);
  const at = hover ?? values.length - 1;
  const total = values.reduce((a, b) => a + b, 0);
  const label = (day: number) => new Date(day * 86_400_000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <div className="mt-4">
      <div className="num flex items-baseline gap-3">
        <span className="text-[26px] font-semibold">{usd(hover === null ? total : values[at])}</span>
        <span className="text-[12.5px] text-ink-3">{hover === null ? "Total, 30 days" : label(days[at])}</span>
      </div>
      <div className="mt-4 flex h-40 items-end gap-[3px]" onMouseLeave={() => setHover(null)} role="img"
        aria-label={`Daily totals over 30 days, ${usd(total)} in all`}>
        {values.map((v, i) => (
          <div key={days[i]} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
            <div className="w-full rounded-t-[3px] transition-colors"
              style={{ height: max ? `${Math.max(2, (v / max) * 100)}%` : "2px", background: i === at ? "var(--brand)" : v ? "color-mix(in oklch, var(--brand) 45%, transparent)" : "var(--tray)" }} />
          </div>
        ))}
      </div>
      <div className="num mt-2 flex justify-between text-[11px] text-ink-3"><span>{label(days[0])}</span><span>{label(days[days.length - 1])}</span></div>
    </div>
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
          <span className="mt-1 flex w-28 items-center rounded-lg border border-line bg-panel px-2.5 focus-within:border-brand">
            <input inputMode="decimal" aria-label={`Creator fee for ${index.name}, percent`} value={text} maxLength={5}
              onChange={(event) => setText(event.target.value.replace(/[^\d.]/g, ""))}
              className="num w-full py-1.5 text-right font-semibold outline-none" />
            <span className="pl-1 text-ink-2">%</span>
          </span>
        </label>
        <button type="submit" disabled={busy || next === null || (next === current && !pending)}
          className="h-10 rounded-full bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:bg-paper disabled:text-ink-3">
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

const noop = () => () => {};
const currentDay = () => Math.floor(Date.now() / 86_400_000);
