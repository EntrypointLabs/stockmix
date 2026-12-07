"use client";

import { useMode } from "./mode";
import { DashboardSkeleton } from "./skeletons";
import { OnchainPanel } from "./onchain-panel";
import { LockIcon, RemixCard, remixHref } from "./remix-card";
import Link from "next/link";
import { useEffect, useState } from "react";
import { applyProposal, checkMandate, valueOf } from "@/lib/engine";
import { REMIX_UNLOCK_CENTS } from "@/lib/remix";
import { FEE_NOTICE_DAYS, feeDate, feeLabel, feePercent } from "@/lib/fees";
import { creatorFeeCents, type Order } from "@/lib/index-model";
import { SignInLink } from "./auth-shell";
import { hasRealHistory, HISTORY_DAYS, historyLabel } from "@/lib/history";
import { compactUsd, exactPct, pct, usd } from "@/lib/format";
import { shortName, useMarket } from "@/lib/market";
import { useStore, type Index } from "@/lib/store";
import { THEME_LABEL, type Stock } from "@/lib/universe";
import { PriceChart, Spark } from "./chart";
import { BUY_BUTTON, Chip, Delta, EmptyIcons, EmptyState, PRIMARY_PILL, IndexMark, Info, Pills, QUIET_BUTTON, StockIcon, Tabs, Tray, WeightBar, sliceColor } from "./ui";

const RANGES = [
  { value: 7, label: "1W" },
  { value: 30, label: "1M" },
  { value: HISTORY_DAYS, label: "3M" },
];

type DetailTab = "overview" | "holdings" | "rules" | "activity";

const dayLabel = (daysAgo: number, now: number) =>
  daysAgo === 0
    ? "Today"
    : new Date(now - daysAgo * 86_400_000).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function IndexView({ id, shared, stocks }: { id: string; shared: Index | null; stocks: Stock[] }) {
  const ready = useStore((s) => s.ready);
  const saved = useStore((s) => s.indexes.find((i) => i.id === id));
  const index = saved ?? shared;
  const indexes = useStore((s) => s.indexes);
  const account = useStore((s) => s.account);
  const transact = useStore((s) => s.transact);
  const deskError = useStore((s) => s.error);
  const market = useMarket(stocks);
  const [range, setRange] = useState(30);
  const [hover, setHover] = useState<number | null>(null);
  const [shareLink, setShareLink] = useState("");
  const [shareStatus, setShareStatus] = useState("");
  const [now] = useState(() => Date.now());
  const [tab, setTab] = useState<DetailTab>("overview");

  const creatorMode = useMode() === "creator";
  const [operationError, setOperationError] = useState("");
  const [working, setWorking] = useState(false);

  async function simulate(action: "approve" | "move" | "reset", options?: { symbol: string; factor: number }) {
    if (working) return;
    setWorking(true);
    setOperationError("");
    try { await transact({ action, indexId: id, ...options }); }
    catch (cause) { setOperationError(cause instanceof Error ? cause.message : "Try again."); }
    finally { setWorking(false); }
  }

  if (!index)
    return ready ? (
      <EmptyState icon={EmptyIcons.search} title={deskError || "This index doesn’t exist"} body="It may have been removed, or the link is mistyped."
        action={<Link href="/explore" className={PRIMARY_PILL}>Browse markets</Link>} className="pt-20" />
    ) : <DashboardSkeleton label="Loading index" />;

  const { bySymbol } = market;
  const prices = market.pricesFor(index);
  const { nav, weights, cashWeight, series, parts, assets, d1, d30 } = market.stats(index);
  const m = index.mandate;
  const mine = !!account && index.ownerId === account.id;
  const locked = index.locked;
  const holdingCount = locked?.holdings ?? index.positions.length;
  const fee = m.feeBps ? `${feePercent(m.feeBps)} ${index.snapshotPrices ? "per year (archived)" : "per buy"}` : "None";
  const feeChange = index.snapshotPrices ? null : index.feeChange;
  const permission = m.autoTrim ? `Auto-trim up to ${pct(m.maxAutoTrade, 0)} per rebalance` : "Creator approval required";
  const proposal = index.pending ? checkMandate(index.positions, index.cash, prices, m) : null;
  const after = proposal ? applyProposal(index.positions, index.cash, prices, proposal) : null;
  const projected = after ? valueOf(after.positions, after.cash, prices) : null;

  const share = async () => {
    try {
      const url = new URL(location.href);
      url.hash = "";
      if (!index.snapshotPrices) url.search = "";
      setShareLink(url.href);
      try {
        await navigator.clipboard.writeText(url.href);
        setShareStatus("Link copied");
      } catch {
        setShareStatus("Copy the link below");
      }
    } catch {
      setShareLink("");
      setShareStatus("Couldn’t create a share link.");
    }
  };
  const shownRange = series.slice(-Math.min(range + 1, series.length));
  const shown = shownRange[hover ?? shownRange.length - 1];
  const delta = shown / shownRange[0] - 1;
  const ageDays = Math.max(0, Math.round((now - index.createdAt) / 86_400_000));
  const rangeLabel = RANGES.find((r) => r.value === range)?.label ?? "";
  const d3m = series[series.length - 1] / series[0] - 1;
  const live = !index.snapshotPrices;
  // In the Creator section the page is for remixing; a saved snapshot has nothing to remix or trade.
  const remixing = creatorMode && live;
  const source = index.remixOf && (indexes.find((i) => i.id === index.remixOf!.id) ?? index.remixOf);
  const basket = {
    rows: (locked ? locked.teaser : parts).map((p) => ({ symbol: p.symbol, weight: p.weight, i: index.positions.findIndex((q) => q.symbol === p.symbol) })),
    hidden: locked ? locked.holdings - locked.teaser.length : 0,
    cash: cashWeight,
  };
  const largest = [...basket.rows].sort((a, b) => b.weight - a.weight)[0];

  const tabs: { value: DetailTab; label: string }[] = [
    { value: "overview", label: "Overview" },
    { value: "holdings", label: "Holdings" },
    { value: "rules", label: "Rules" },
    ...(index.log.length ? [{ value: "activity" as const, label: "Activity" }] : []),
  ];

  const basketPanel = (
    <BasketPanel index={index} rows={basket.rows} hidden={basket.hidden} cash={basket.cash} weights={weights} />
  );

  return (
    <div className="pb-24 pt-4 lg:pb-0">
      <nav className="mb-4 flex items-center gap-2 text-[13px] font-medium text-ink-3">
        <Link href="/explore" className="hover:text-ink">Explore</Link>
        <span aria-hidden>›</span>
        <span className="truncate text-ink">{index.name}</span>
      </nav>

      {/* Ticker strip: the figures traders look for first, in one row. */}
      <section className="rounded-2xl border border-line bg-panel" aria-label="Index summary">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <IndexMark weights={weights} hue={index.hue} size={44} />
            <div className="min-w-0">
              <h1 className="truncate text-[20px] font-semibold tracking-[-0.01em]">{index.name}</h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px]">
                {index.snapshotPrices
                  ? <span className="text-ink-3">{index.creator === "you" ? "Shared by creator" : `@${index.creator}`}</span>
                  : <Link href={`/u/${encodeURIComponent(index.creator)}`} className="font-semibold text-brand hover:underline">@{index.creator}</Link>}
                {source && (
                  <span className="text-ink-3">remix of <Link href={`/i/${source.id}`} className="font-semibold text-ink-2 hover:text-ink hover:underline">{source.name}</Link></span>
                )}
                {index.themes.map((t) => <Chip key={t}>{THEME_LABEL[t]}</Chip>)}
              </div>
            </div>
          </div>
          <dl className="num flex flex-1 flex-wrap items-center gap-x-7 gap-y-3">
            <Figure k="Price" v={<span className="text-[20px] font-semibold">{usd(nav)}</span>} />
            <Figure k="1D" v={<Delta value={d1} />} />
            <Figure k="1M" v={<Delta value={d30} />} />
            <Figure k="3M" v={<Delta value={d3m} />} />
            {live && index.holders > 0 && <Figure k="Holders" v={index.holders.toLocaleString()} />}
            {live && index.holders > 0 && <Figure k="Assets" v={compactUsd(assets)} />}
            <Figure k="Fee" v={m.feeBps ? feePercent(m.feeBps) : "None"} info={`Creator fee ${fee}. It is shown in your order review and credited to the creator.`} />
          </dl>
          <button type="button" onClick={() => void share()}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line px-3.5 text-[13px] font-semibold transition-colors hover:bg-tray">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M8 10V2.5M5 5.5l3-3 3 3M3 9v4h10V9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Share
          </button>
        </div>
        {shareStatus && (
          <div className="border-t border-line px-5 py-3 text-sm">
            <p role="status" className="font-medium">{shareStatus}</p>
            {shareLink && (
              <>
                <p className="mt-1 text-ink-2">{index.snapshotPrices ? "Anyone with this link can view the saved snapshot."
                  : index.publicBasket ? "Anyone with this link can view this index, including its full basket, and sign in to trade."
                  : "Anyone with this link can see the rules, fee and performance. The full basket unlocks after they buy."}</p>
                <input aria-label="Share link" readOnly value={shareLink} onFocus={(event) => event.currentTarget.select()}
                  className="mt-2 w-full rounded-lg border border-line bg-paper px-2 py-1 outline-none focus:border-brand" />
              </>
            )}
          </div>
        )}
      </section>
      {index.snapshotPrices && <p className="mt-3 text-sm font-medium text-ink-2">Shared snapshot · allocations and quotes captured at sharing</p>}

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[250px_minmax(0,1fr)_340px]">
        <aside className="hidden xl:sticky xl:top-4 xl:block" aria-label="Basket">{basketPanel}</aside>

        <div className="min-w-0 space-y-4">
          {(locked?.pendingTrim || (proposal && projected)) && (
            <ApprovalPanel index={index} weights={weights} cashWeight={cashWeight}
              proposal={proposal} projected={projected} mine={mine} working={working} approve={() => void simulate("approve")} />
          )}

          {/* Chart panel */}
          <section className="rounded-2xl border border-line bg-panel p-5" aria-label="Performance">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="num text-[34px] font-semibold leading-none tracking-[-0.02em]" aria-live="polite">{usd(shown)}</div>
                <div className="num mt-2 flex items-center gap-2 text-[13px] font-medium">
                  <Delta value={delta} />
                  <span className={delta >= 0 ? "text-up" : "text-down"}>{delta >= 0 ? "+" : "−"}{usd(Math.abs(shown - shownRange[0]))}</span>
                  <span className="text-ink-3">{hover == null ? `Past ${rangeLabel}` : dayLabel(shownRange.length - 1 - hover, now)}</span>
                </div>
              </div>
              <div className="flex gap-1 rounded-full bg-tray p-0.5" role="group" aria-label="Chart range">
                {RANGES.map((r) => (
                  <button key={r.value} type="button" aria-pressed={r.value === range} onClick={() => { setHover(null); setRange(r.value); }}
                    className={`num rounded-full px-3 py-1 text-[12.5px] font-semibold transition-colors ${r.value === range ? "bg-brand text-white" : "text-ink-2 hover:text-ink"}`}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-8">
              <PriceChart key={range} values={shownRange} hover={hover} onHover={setHover} height={280}
                label={(i) => dayLabel(shownRange.length - 1 - i, now)} />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-3">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 rounded-full" style={{ background: delta >= 0 ? "var(--up-line)" : "var(--down-line)" }} />
                {hasRealHistory() ? "Backtest of today’s holdings on real daily closes" : "Simulated performance"} · USD per unit
              </span>
              <span className="flex items-center gap-1.5"><span className="w-4 border-t border-dotted border-ink/50" />Start of range</span>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-panel" aria-label="Index details">
            <Tabs tabs={tabs} value={tab} onChange={setTab} label="Index details" className="px-3 pt-3" />
            <div className="p-5">
              {tab === "overview" && (
                <div className="space-y-7">
                  <p className="break-words text-[15px] leading-relaxed text-ink-2">{index.description || index.prompt}</p>
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
                    <StatTile k="Stocks" v={String(holdingCount)} info="How many companies the index holds." />
                    <StatTile k="Largest" v={largest ? `${largest.symbol} ${exactPct(largest.weight)}` : "—"} info={`The biggest holding right now. The cap is ${exactPct(m.maxWeight)} per company.`} tone={largest && largest.weight > m.maxWeight + m.tolerance ? "down" : undefined} />
                    <StatTile k="Cash" v={exactPct(cashWeight)} info={m.cashFloor ? `Kept uninvested. The rules keep at least ${exactPct(m.cashFloor)} after a rebalance.` : "Kept uninvested. This index has no cash minimum."} />
                    <StatTile k={`${historyLabel()} 3M`} v={<Delta value={d3m} />} info="Change in price per unit over the full chart history." />
                    {live && index.holders > 0 && <StatTile k="Holders" v={index.holders.toLocaleString()} info="Accounts that hold units of this index." />}
                    {live && index.holders > 0 && <StatTile k="Assets" v={compactUsd(assets)} info="Price per unit times all units held." />}
                    <StatTile k="Rebalancing" v={m.autoTrim ? "Automatic" : "Approval"} info={`${permission}. Rebalances only trade existing holdings and cash.`} />
                    {!index.sample && <StatTile k="Published" v={ageDays ? `${ageDays}d ago` : "Today"} info="When the creator locked these rules." />}
                  </dl>
                  <div className="xl:hidden">{basketPanel}</div>
                  {live && !locked && <Movers index={index} weights={weights} market={market} range={range} label={rangeLabel} />}
                </div>
              )}
              {tab === "holdings" && (locked ? <LockedHoldings index={index} bySymbol={bySymbol} remixing={remixing} /> : (
                <HoldingsTable index={index} weights={weights} cashWeight={cashWeight} prices={prices} market={market} bySymbol={bySymbol} />
              ))}
              {tab === "rules" && <RulesPanel index={index} largest={largest} cashWeight={cashWeight} fee={fee} permission={permission} feeChange={feeChange} />}
              {tab === "activity" && (
                <ol className="relative space-y-5 border-l border-line pl-5">
                  {index.log.map((e, i) => (
                    <li key={`${e.at}-${i}`} className="relative">
                      <span className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-panel ${e.kind === "needs-approval" ? "bg-brand" : "bg-ink-3"}`} />
                      <p className="num text-[12px] font-medium text-ink-3">{dayLabel(Math.max(0, Math.round((now - e.at) / 86_400_000)), now)}</p>
                      <p className={`mt-0.5 text-[14px] ${e.kind === "needs-approval" ? "text-down" : ""}`}>{e.text}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        </div>

        <div id="trade" className="flex scroll-mt-4 flex-col gap-4 lg:sticky lg:top-4">
          {remixing
            ? <RemixCard index={index} bySymbol={bySymbol} ready={ready && !!saved} />
            : <TradeCard index={index} nav={nav} weights={weights} cashWeight={cashWeight} ready={ready && !!saved} />}
          {(!remixing || mine) && <OnchainPanel index={index} mine={mine} />}
          {mine && !locked && (
            <>
              <Link href="/creator" className="block text-center text-sm font-semibold text-brand underline-offset-4 hover:underline">View holders and creator earnings</Link>
              <MarketCard index={index} working={working} simulate={simulate} />
            </>
          )}
          {operationError && <p role="alert" className="text-sm text-down">{operationError}</p>}
        </div>
      </div>

      {live && (remixing ? (
        <MobileActionBar label={locked ? "Unlock to remix" : "Start from this index"} value={locked ? usd(REMIX_UNLOCK_CENTS / 100) : `${holdingCount} holdings`}>
          {locked
            ? <a href="#trade" className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white">Unlock</a>
            : <Link href={remixHref(index)} className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white">Remix</Link>}
        </MobileActionBar>
      ) : (
        <MobileActionBar label="Price per unit" value={usd(nav)}>
          <a href="#trade" onClick={() => tradeSide("sell")} className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper">Sell</a>
          <a href="#trade" onClick={() => tradeSide("buy")} className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white">Buy</a>
        </MobileActionBar>
      ))}
    </div>
  );
}

/** Tells the trade card which side to open on, from the Buy and Sell buttons elsewhere on the page. */
const tradeSide = (side: "buy" | "sell") => window.dispatchEvent(new CustomEvent("mandate-trade-side", { detail: side }));

function Figure({ k, v, info }: { k: string; v: React.ReactNode; info?: string }) {
  return (
    <div>
      <dt className="flex items-center gap-1 text-[11.5px] font-medium text-ink-3">{k}{info && <Info text={info} label={k} />}</dt>
      <dd className="mt-0.5 text-[14px] font-semibold">{v}</dd>
    </div>
  );
}

function StatTile({ k, v, info, tone }: { k: string; v: React.ReactNode; info: string; tone?: "down" }) {
  return (
    <div>
      <dt className="flex items-center gap-1 whitespace-nowrap text-[12.5px] text-ink-3">{k}<Info text={info} label={k} /></dt>
      <dd className={`num mt-1 text-[17px] font-semibold ${tone === "down" ? "text-down" : ""}`}>{v}</dd>
    </div>
  );
}

/** Binance order-book style: each row carries a bar as wide as its weight. */
function BasketPanel({ index, rows, hidden, cash, weights }: {
  index: Index; rows: { symbol: string; weight: number; i: number }[]; hidden: number; cash: number; weights: number[];
}) {
  const m = index.mandate;
  const sorted = [...rows].sort((a, b) => b.weight - a.weight);
  const top = Math.max(m.maxWeight, ...sorted.map((r) => r.weight), cash);
  const count = sorted.length + hidden;
  return (
    <div className="rounded-2xl border border-line bg-panel">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-[14px] font-semibold">Basket</h2>
        <span className="num text-[12px] text-ink-3">{count} stocks</span>
      </div>
      <div className="flex justify-center py-4"><IndexMark weights={weights} hue={index.hue} size={96} /></div>
      <div className="grid grid-cols-[1fr_auto] px-4 pb-1 text-[11px] font-medium uppercase tracking-wide text-ink-3"><span>Stock</span><span>Weight</span></div>
      <ul className="pb-2">
        {sorted.map((r) => {
          const over = r.weight > m.maxWeight + m.tolerance;
          return (
            <li key={r.symbol} className="relative mx-2 flex items-center justify-between rounded-md px-2 py-1.5 text-[13px]">
              <span aria-hidden className="absolute inset-y-0.5 left-0 rounded-md"
                style={{ width: `${(r.weight / top) * 100}%`, background: over ? "var(--brand-wash)" : `color-mix(in oklch, ${sliceColor(index.hue, Math.max(0, r.i), index.positions.length || count)} 22%, transparent)` }} />
              <span className="relative flex items-center gap-2 font-semibold">
                <span className="h-2 w-2 rounded-full" style={{ background: over ? "var(--brand)" : sliceColor(index.hue, Math.max(0, r.i), index.positions.length || count) }} />
                {r.symbol}
              </span>
              <span className={`num relative font-semibold ${over ? "text-down" : ""}`}>{exactPct(r.weight)}</span>
            </li>
          );
        })}
        {hidden > 0 && (
          <li className="mx-2 flex items-center justify-between rounded-md px-2 py-1.5 text-[13px] text-ink-3">
            <span className="flex items-center gap-2"><LockIcon /> {hidden} more</span>
            <a href="#trade" onClick={() => tradeSide("buy")} className="font-semibold text-brand">Unlock</a>
          </li>
        )}
        {cash > 0 && (
          <li className="relative mx-2 flex items-center justify-between rounded-md px-2 py-1.5 text-[13px]">
            <span aria-hidden className="absolute inset-y-0.5 left-0 rounded-md bg-tray" style={{ width: `${(cash / top) * 100}%` }} />
            <span className="relative flex items-center gap-2 font-semibold"><span className="h-2 w-2 rounded-full bg-ink/30" />Cash</span>
            <span className="num relative font-semibold">{exactPct(cash)}</span>
          </li>
        )}
      </ul>
      <p className="flex items-center gap-1.5 border-t border-line px-4 py-2.5 text-[11.5px] text-ink-3">
        <span className="h-2.5 w-0.5 bg-brand" /> Cap {exactPct(m.maxWeight)} per stock
      </p>
    </div>
  );
}

/** What moved the index over the range: each stock's weight times its own return, as diverging bars. */
function Movers({ index, weights, market, range, label }: {
  index: Index; weights: number[]; market: ReturnType<typeof useMarket>; range: number; label: string;
}) {
  const rows = index.positions.map((p, i) => {
    const s = market.stock(p.symbol, index.priceFactors?.[p.symbol]).series.slice(-range);
    return { symbol: p.symbol, value: s.length > 1 && s[0] ? weights[i] * (s[s.length - 1] / s[0] - 1) : 0 };
  }).sort((a, b) => b.value - a.value);
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9);
  return (
    <div>
      <h3 className="flex items-center gap-1.5 text-[14px] font-semibold">What moved it · past {label}
        <Info label="what moved it" text="Each bar is the stock's weight times its own price change, in percentage points of the index." /></h3>
      <ul className="mt-3 space-y-1.5" role="list">
        {rows.map((r) => {
          const up = r.value >= 0;
          const w = `${(Math.abs(r.value) / max) * 100}%`;
          return (
            <li key={r.symbol} className="num grid grid-cols-[52px_1fr_1fr_64px] items-center gap-2 text-[12.5px]">
              <span className="font-semibold">{r.symbol}</span>
              <span className="flex h-3.5 justify-end">{!up && <span className="h-full rounded-l-sm bg-down-line" style={{ width: w }} />}</span>
              <span className="flex h-3.5 border-l border-line">{up && <span className="h-full rounded-r-sm bg-up-line" style={{ width: w }} />}</span>
              <span className={`text-right font-semibold ${up ? "text-up" : "text-down"}`}>{up ? "+" : "−"}{Math.abs(r.value * 100).toFixed(2)} pt</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function HoldingsTable({ index, weights, cashWeight, prices, market, bySymbol }: {
  index: Index; weights: number[]; cashWeight: number; prices: Record<string, number>; market: ReturnType<typeof useMarket>; bySymbol: Map<string, Stock>;
}) {
  const m = index.mandate;
  const scale = Math.max(m.maxWeight * 1.5, ...weights);
  return (
    <div>
      <WeightBar parts={index.positions.map((p, i) => ({ symbol: p.symbol, weight: weights[i] }))} cash={cashWeight} hue={index.hue} cap={m.maxWeight} height={10} />
      <div className="mt-5 hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1.6fr)_84px_84px] gap-4 pb-2 text-[11px] font-medium uppercase tracking-wide text-ink-3 sm:grid">
        <span>Stock</span><span>Weight vs cap</span><span className="text-right">Price</span><span className="text-right">30D</span>
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {index.positions.map((p, i) => {
          const s = bySymbol.get(p.symbol);
          const over = weights[i] > m.maxWeight + m.tolerance;
          const q = index.snapshotPrices ? null : market.stock(p.symbol, index.priceFactors?.[p.symbol]);
          return (
            <li key={p.symbol} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.6fr)_84px_84px]">
              <div className="flex min-w-0 items-center gap-3">
                <StockIcon stock={s} size={32} />
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1.5"><span className="truncate text-[14px] font-semibold">{s ? shortName(s.name) : p.symbol}</span><span className="text-[11px] font-medium text-ink-3">{p.symbol}</span></div>
                  {index.reasons[p.symbol]?.why && <div className="truncate text-[12px] text-ink-3">{index.reasons[p.symbol].why}</div>}
                </div>
              </div>
              <div className="col-span-2 row-start-2 flex items-center gap-3 sm:col-span-1 sm:row-start-auto">
                <div className="relative h-2 flex-1 rounded-full bg-tray">
                  <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(weights[i] / scale) * 100}%`, background: over ? "var(--brand)" : sliceColor(index.hue, i, index.positions.length) }} />
                  <span className="absolute -inset-y-1 w-0.5 rounded-full bg-ink/60" style={{ left: `${(m.maxWeight / scale) * 100}%` }} title={`Cap ${exactPct(m.maxWeight)}`} />
                </div>
                <span className={`num w-14 text-right text-[14px] font-semibold ${over ? "text-down" : ""}`}>{exactPct(weights[i])}</span>
              </div>
              <div className="num row-start-1 text-right text-[13px] sm:row-start-auto">
                <div>{usd(prices[p.symbol] ?? 0)}</div>
                {q && <Delta value={q.d1} className="text-[11.5px]" />}
              </div>
              <div className="hidden justify-end sm:flex">{q && <Spark values={q.series.slice(-30)} className="h-7 w-[76px]" />}</div>
            </li>
          );
        })}
        {cashWeight > 0 && (
          <li className="flex items-center justify-between py-3 text-[14px]">
            <span className="flex items-center gap-3 font-semibold"><span className="grid h-8 w-8 place-items-center rounded-full bg-tray text-ink-2">$</span>Cash</span>
            <span className="num font-semibold">{exactPct(cashWeight)}</span>
          </li>
        )}
      </ul>
      <p className="mt-3 flex items-center gap-2 text-[12px] text-ink-3"><span className="h-3 w-0.5 rounded-full bg-ink/60" />Cap of {exactPct(m.maxWeight)} per stock</p>
    </div>
  );
}

/** The rules as gauges and badges; the full wording sits behind each ⓘ. */
function RulesPanel({ index, largest, cashWeight, fee, permission, feeChange }: {
  index: Index; largest?: { symbol: string; weight: number }; cashWeight: number; fee: string; permission: string;
  feeChange: Index["feeChange"] | null;
}) {
  const m = index.mandate;
  const capScale = Math.max(m.maxWeight * 1.6, largest?.weight ?? 0);
  const cashScale = Math.max(m.cashFloor * 2, cashWeight, 0.1);
  const over = !!largest && largest.weight > m.maxWeight + m.tolerance;
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <RuleCard icon={<CapIcon />} title={`Max ${exactPct(m.maxWeight)} per stock`}
          info={`Target cap of ${exactPct(m.maxWeight)} per company. A trim is triggered after ${m.tolerance * 100} percentage point${m.tolerance === 0.01 ? "" : "s"} of drift past the cap.`}>
          <div className="relative mt-4 h-2.5 rounded-full bg-tray">
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(m.maxWeight / capScale) * 100}%`, background: "var(--up-line)", opacity: 0.25 }} />
            <span className="absolute inset-y-0 rounded-r-full" style={{ left: `${(m.maxWeight / capScale) * 100}%`, width: `${(m.tolerance / capScale) * 100}%`, background: "var(--brand)", opacity: 0.25 }} />
            {largest && <span className="absolute -top-1 h-4.5 w-1 -translate-x-1/2 rounded-full" style={{ left: `${Math.min(100, (largest.weight / capScale) * 100)}%`, background: over ? "var(--brand)" : "var(--ink)" }} />}
          </div>
          <p className="num mt-2 flex justify-between text-[12px] text-ink-3">
            <span>Largest: <b className={over ? "text-down" : "text-ink"}>{largest ? `${largest.symbol} ${exactPct(largest.weight)}` : "—"}</b></span>
            <span>Trims past {exactPct(m.maxWeight + m.tolerance)}</span>
          </p>
        </RuleCard>
        <RuleCard icon={<CashIcon />} title={m.cashFloor ? `Keep ${exactPct(m.cashFloor)} cash` : "No cash minimum"}
          info={m.cashFloor ? `At least ${exactPct(m.cashFloor)} cash after a rebalance, when proceeds allow.` : "The rules don't require a cash reserve."}>
          <div className="relative mt-4 h-2.5 rounded-full bg-tray">
            <span className="absolute inset-y-0 left-0 rounded-full bg-ink/35" style={{ width: `${Math.min(100, (cashWeight / cashScale) * 100)}%` }} />
            {m.cashFloor > 0 && <span className="absolute -inset-y-1 w-0.5 rounded-full bg-brand" style={{ left: `${(m.cashFloor / cashScale) * 100}%` }} />}
          </div>
          <p className="num mt-2 flex justify-between text-[12px] text-ink-3"><span>Now: <b className="text-ink">{exactPct(cashWeight)}</b></span>{m.cashFloor > 0 && <span>Minimum {exactPct(m.cashFloor)}</span>}</p>
        </RuleCard>
        <RuleCard icon={m.autoTrim ? <BoltIcon /> : <HandIcon />} title={m.autoTrim ? "Rebalances automatically" : "Creator approves trims"}
          info={`${permission}. Rebalances can only trade existing holdings and cash.`}>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[12px] font-medium">
            <span className="rounded-full bg-tray px-2.5 py-1">{m.autoTrim ? `Up to ${pct(m.maxAutoTrade, 0)} per rebalance` : "Nothing trades without approval"}</span>
            <span className="rounded-full bg-tray px-2.5 py-1">Existing holdings only</span>
          </div>
        </RuleCard>
        <RuleCard icon={<FeeIcon />} title={m.feeBps ? `${feePercent(m.feeBps)} fee per buy` : "No creator fee"}
          info={`Creator fee: ${fee}.${index.snapshotPrices ? "" : ` Shown in the order review and credited to the creator. Cuts apply at once; rises only after ${FEE_NOTICE_DAYS} days' notice.`}`}>
          {feeChange ? (
            <div className="mt-3 flex items-center gap-2 text-[12px]">
              <span className="num rounded-full bg-tray px-2.5 py-1 font-semibold">{feePercent(m.feeBps)} now</span>
              <span className="h-px flex-1 bg-line" />
              <span className="num rounded-full bg-brand-wash px-2.5 py-1 font-semibold text-brand">{feePercent(feeChange.bps)} from {feeDate(feeChange.at)}</span>
            </div>
          ) : <p className="mt-3 text-[12px] text-ink-3">Rises need {FEE_NOTICE_DAYS} days’ notice</p>}
        </RuleCard>
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-[12px] text-ink-3"><LockIcon /> Locked at publication{index.snapshotPrices ? "" : ", except fee changes"}</p>
      {index.flags.some((f) => f.kind !== "excluded") && (
        <div className="mt-4 rounded-xl bg-note p-4">
          <h3 className="text-[13px] font-semibold text-down">Asked for, but not possible</h3>
          <ul className="mt-2 space-y-2">
            {index.flags.filter((f) => f.kind !== "excluded").map((f) => (
              <li key={f.title}><div className="text-[14px] font-medium">{f.title}</div><div className="text-[13px] text-ink-2">{f.detail}</div></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function RuleCard({ icon, title, info, children }: { icon: React.ReactNode; title: string; info: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line p-4">
      <div className="flex items-center gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-wash text-brand">{icon}</span>
        <h3 className="flex-1 text-[14px] font-semibold">{title}</h3>
        <Info text={info} label={title} />
      </div>
      {children}
    </div>
  );
}

const iconProps = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const CapIcon = () => <svg {...iconProps}><path d="M2 13h12M4 13V8M8 13V4M12 13V9M2 5.5h12" strokeDasharray="0" /></svg>;
const CashIcon = () => <svg {...iconProps}><rect x="1.5" y="4" width="13" height="8" rx="1.5" /><circle cx="8" cy="8" r="1.8" /></svg>;
const BoltIcon = () => <svg {...iconProps}><path d="M9 1.5 3.5 9H8l-1 5.5L12.5 7H8z" /></svg>;
const HandIcon = () => <svg {...iconProps}><path d="M3 8.5 6.5 12 13 4.5" /></svg>;
const FeeIcon = () => <svg {...iconProps}><path d="M4 12 12 4" /><circle cx="4.5" cy="4.5" r="1.6" /><circle cx="11.5" cy="11.5" r="1.6" /></svg>;

/** A trim waiting for approval, shown as before/after bars against the cap rather than a table. */
function ApprovalPanel({ index, weights, cashWeight, proposal, projected, mine, working, approve }: {
  index: Index; weights: number[]; cashWeight: number;
  proposal: ReturnType<typeof checkMandate> | null; projected: ReturnType<typeof valueOf> | null;
  mine: boolean; working: boolean; approve: () => void;
}) {
  const m = index.mandate;
  if (!proposal || !projected) return (
    <section className="flex items-center gap-3 rounded-2xl border border-brand/25 bg-note p-4" aria-label="Rebalance approval">
      <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-white"><CapIcon /></span>
      <p className="text-[14px]"><b>Awaiting approval.</b> A holding is over the {exactPct(m.maxWeight)} cap. No trades have run.</p>
    </section>
  );
  const rows = [...index.positions.map((p, i) => ({ symbol: p.symbol, now: weights[i], after: projected.weights[i] })), { symbol: "Cash", now: cashWeight, after: projected.cashWeight }];
  const scale = Math.max(m.maxWeight * 1.4, ...rows.map((r) => r.now));
  return (
    <section className="rounded-2xl border border-brand/25 bg-note p-5" aria-label="Rebalance approval">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-brand"><span className="h-2 w-2 animate-pulse rounded-full bg-brand" />Awaiting approval</p>
          <h2 className="mt-1 text-[17px] font-semibold">{proposal.breaches.map((b) => `${b.symbol} at ${pct(b.weight)}`).join(", ")} · cap {exactPct(m.maxWeight)}</h2>
          <p className="mt-0.5 text-[13px] text-ink-2">{proposal.blockedBy ?? "This trim is awaiting review"}. No trades have run.</p>
        </div>
        <div className="num text-right"><p className="text-[11.5px] text-ink-3">Turnover</p><p className="text-[18px] font-semibold">{pct(proposal.turnover)}</p></div>
      </div>
      <ul className="mt-4 space-y-2">
        {rows.map((r) => {
          const over = r.symbol !== "Cash" && r.now > m.maxWeight + m.tolerance;
          return (
            <li key={r.symbol} className="num grid grid-cols-[48px_1fr_112px] items-center gap-3 text-[12.5px]">
              <span className="font-semibold">{r.symbol}</span>
              <div className="relative h-4">
                <span className="absolute left-0 top-0 h-1.5 rounded-full" style={{ width: `${(r.now / scale) * 100}%`, background: over ? "var(--brand)" : "color-mix(in oklch, var(--ink) 30%, transparent)" }} />
                <span className="absolute bottom-0 left-0 h-1.5 rounded-full bg-ink" style={{ width: `${(r.after / scale) * 100}%` }} />
                {r.symbol !== "Cash" && <span className="absolute -inset-y-0.5 w-0.5 bg-brand" style={{ left: `${(m.maxWeight / scale) * 100}%` }} />}
              </div>
              <span className="text-right"><span className={over ? "text-down" : "text-ink-3"}>{exactPct(r.now)}</span> → <b>{pct(r.after)}</b></span>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[11.5px] text-ink-3">
        <span className="flex gap-4"><span className="flex items-center gap-1.5"><span className="h-1.5 w-4 rounded-full bg-ink/30" />Now</span><span className="flex items-center gap-1.5"><span className="h-1.5 w-4 rounded-full bg-ink" />After trim</span><span className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-brand" />Cap</span></span>
        {mine && <button type="button" onClick={approve} disabled={working} className="h-10 rounded-full bg-brand px-5 text-[14px] font-semibold text-white disabled:opacity-50">Approve this trim</button>}
      </div>
    </section>
  );
}

/** The paywalled holdings list: the teaser rows from the server, then a card in place of the rest. */
function LockedHoldings({ index, bySymbol, remixing }: { index: Index; bySymbol: Map<string, Stock>; remixing: boolean }) {
  const locked = index.locked!;
  const hidden = locked.holdings - locked.teaser.length;
  return (
    <section aria-labelledby="holdings-title">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="holdings-title" className="text-[20px] font-semibold tracking-[-0.01em]">Holdings</h2>
        <span className="num text-sm text-ink-3">{locked.holdings} stocks{locked.cashWeight > 0 ? ` + ${exactPct(locked.cashWeight)} cash` : ""}</span>
      </div>
      <Tray>
        <ul>
          {locked.teaser.map((t, i) => (
            <li key={t.symbol} className="flex items-center gap-3.5 border-b border-line px-5 py-3.5">
              <StockIcon stock={bySymbol.get(t.symbol)} size={36} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="truncate text-[15px] font-medium">{bySymbol.get(t.symbol) ? shortName(bySymbol.get(t.symbol)!.name) : t.symbol}</span>
                  <span className="text-[12px] font-medium text-ink-3">{t.symbol} · {i === 0 ? "largest holding" : "second largest"}</span>
                </div>
                <div className="text-[13px] text-ink-2">{index.reasons[t.symbol]?.why}</div>
              </div>
              <div className="num text-[17px] font-semibold">{exactPct(t.weight)}</div>
            </li>
          ))}
          {hidden > 0 && (
            <li className="relative">
              {/* Placeholder rows only: the real holdings are never sent to this reader. */}
              <div aria-hidden className="select-none blur-[3px]">
                {Array.from({ length: Math.min(hidden, 3) }, (_, i) => (
                  <div key={i} className="flex items-center gap-3.5 border-b border-line px-5 py-3.5 last:border-0">
                    <span className="h-9 w-9 shrink-0 rounded-full bg-tray" />
                    <div className="flex-1 space-y-1.5"><div className="h-3 w-32 rounded bg-tray" /><div className="h-2.5 w-48 max-w-full rounded bg-tray" /></div>
                    <div className="h-4 w-12 rounded bg-tray" />
                  </div>
                ))}
              </div>
              <div className="absolute inset-0 grid place-items-center bg-paper/60 p-4">
                <div className="max-w-sm rounded-2xl border border-line bg-panel p-5 text-center shadow-[0_8px_30px_rgb(0_0_0/0.08)]">
                  <p className="text-[15px] font-semibold">{remixing ? "Unlock the full basket to remix it" : "Buy to see the full basket"}</p>
                  <p className="mt-1 text-[13px] text-ink-2">
                    {hidden} {locked.teaser.length ? "more " : ""}{hidden === 1 ? "stock" : "stocks"}, each with its weight and the reason it’s in.
                    {remixing ? ` One payment of ${usd(REMIX_UNLOCK_CENTS / 100)}.` : " Unlocks as soon as your first order fills."}
                  </p>
                  <a href="#trade" className="mt-3 inline-grid h-10 place-items-center rounded-full bg-brand px-5 text-[14px] font-semibold text-white">{remixing ? "Unlock to remix" : "Buy this index"}</a>
                </div>
              </div>
            </li>
          )}
          {locked.cashWeight > 0 && (
            <li className="flex items-center gap-3.5 border-t border-line px-5 py-3.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-tray text-[15px] font-semibold text-ink-2">$</span>
              <div className="flex-1 text-[15px] font-medium">Cash</div>
              <div className="num text-[17px] font-semibold">{exactPct(locked.cashWeight)}</div>
            </li>
          )}
        </ul>
      </Tray>
    </section>
  );
}

type Review = {
  id: string;
  cents: number;
  price: number;
  fee: number;
  /** The creator fee rate shown in this review; the server refuses the order if the fee is now higher. */
  bps: number;
  sellAll: boolean;
};

/** On phones, the page's main action stays on screen until the action card scrolls into view. */
function MobileActionBar({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const trade = document.getElementById("trade");
    if (!trade) return;
    const observer = new IntersectionObserver(([entry]) => setShow(!entry.isIntersecting && entry.boundingClientRect.top > 0));
    observer.observe(trade);
    return () => observer.disconnect();
  }, []);
  if (!show) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-3 border-t border-line bg-paper/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
      <div className="mr-auto"><p className="text-[11px] text-ink-3">{label}</p><p className="num text-[17px] font-semibold">{value}</p></div>
      {children}
    </div>
  );
}

function TradeCard({ index, nav, weights, cashWeight, ready }: {
  index: Index; nav: number; weights: number[]; cashWeight: number; ready: boolean;
}) {
  const account = useStore((s) => s.account);
  const buyingPower = useStore((s) => s.usdc);
  const held = useStore((s) => s.held[index.id]);
  const transact = useStore((s) => s.transact);
  const restricted = useStore((s) => s.restricted);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [sellAll, setSellAll] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [receipt, setReceipt] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const pick = (event: Event) => {
      const next = (event as CustomEvent<"buy" | "sell">).detail;
      setSide(next); setAmount(""); setSellAll(false); setError(""); setReview(null);
    };
    window.addEventListener("mandate-trade-side", pick);
    return () => window.removeEventListener("mandate-trade-side", pick);
  }, []);

  const holding = (held?.tokens ?? 0) * nav;
  const holdingCents = Math.round(holding * 100);
  const validAmount = /^\d+(\.\d{1,2})?$/.test(amount);
  const cents = side === "sell" && sellAll ? holdingCents : validAmount ? Math.round(Number(amount) * 100) : 0;
  const bps = index.ownerId && index.ownerId !== account?.id ? index.mandate.feeBps : 0;
  const fee = side === "buy" ? creatorFeeCents(cents, bps) : 0;
  const over = side === "buy" ? cents + fee > Math.round(buyingPower * 100) : cents > holdingCents;
  const canReview = ready && Number.isSafeInteger(cents) && cents > 0 && Number.isFinite(nav) && nav > 0 && !over;
  const verb = side === "buy" ? "Buy" : "Sell";
  const changedQuote = review !== null && Math.abs(nav / review.price - 1) > 0.005;

  async function submit() {
    if (!review || busy || changedQuote) return;
    setBusy(true); setError("");
    try {
      const { order } = await transact({ action: "trade", order: {
        orderId: review.id, indexId: index.id, side, cents: review.cents, sellAll: review.sellAll, quote: review.price,
        ...(side === "buy" ? { feeBps: review.bps } : {}),
      } });
      if (!order) throw new Error("Couldn’t retrieve your order receipt.");
      setReceipt(order);
      setReview(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (restricted && !index.snapshotPrices && !(held && held.tokens > 0)) return (
    <Tray>
      <div className="p-5">
        <h2 className="text-lg font-semibold">Not available in your region</h2>
        <p className="mt-2 text-sm text-ink-2">Buying indexes isn’t available in the United States. You can still explore every index, its rules and its performance.</p>
      </div>
    </Tray>
  );

  if (!account || index.snapshotPrices) return (
    <Tray>
      <div className="p-5">
        <h2 className="text-lg font-semibold">Trade {index.name}</h2>
        <p className="mt-2 text-sm text-ink-2">{index.snapshotPrices ? "This saved snapshot shows the basket at the time it was shared." : "Sign in to buy this index or sell units you own."}</p>
        {!index.snapshotPrices && <SignInLink next={`/i/${index.id}#trade`} className={`${BUY_BUTTON} mt-4 grid place-items-center`}>Sign in to trade</SignInLink>}
      </div>
    </Tray>
  );

  if (receipt) return (
    <Tray>
      <div className="p-5">
        <p className="text-sm font-semibold text-up">Order filled</p>
        <h2 className="mt-1 text-lg font-semibold">{receipt.side === "buy" ? "Bought" : "Sold"} {index.name}</h2>
        <dl className="mt-3 divide-y divide-line text-sm">
          <Row k="Units" v={receipt.units.toFixed(4)} />
          <Row k="Fill price" v={usd(receipt.price)} />
          <Row k="Creator fee" v={usd(receipt.fee)} />
          <Row k={receipt.side === "buy" ? "Total paid" : "Proceeds"} v={usd(receipt.amount + receipt.fee)} />
        </dl>
        <Link href="/portfolio" className={`${BUY_BUTTON} mt-4 grid place-items-center`}>View portfolio</Link>
        <button type="button" onClick={() => { setReceipt(null); setAmount(""); setSide("buy"); setSellAll(false); }} className={QUIET_BUTTON}>Done</button>
      </div>
    </Tray>
  );

  return (
    <Tray>
      <div className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 text-lg font-semibold">{review ? "Review order" : `Trade ${index.name}`}</h2>
          {!review && <Pills options={[{ value: "buy", label: "Buy" }, { value: "sell", label: "Sell" }]}
            value={side} onChange={(next) => { setSide(next); setAmount(""); setSellAll(false); setError(""); }} />}
        </div>
        <p className="mt-2 text-xs text-ink-2">Market order · USD</p>
        {error && <p role="alert" className="mt-3 text-sm text-down">{error}</p>}
        {review ? (
          <>
            <p className="mt-3 text-sm font-medium">{verb} {review.sellAll ? "your full position in" : usd(review.cents / 100) + " of"} {index.name}</p>
            <dl className="mt-2 divide-y divide-line text-sm">
              <Row k="Estimated price per unit" v={usd(review.price)} />
              <Row k="Estimated units" v={(review.sellAll ? held?.tokens ?? 0 : review.cents / 100 / review.price).toFixed(4)} />
              {side === "buy" && <Row k="Creator fee" v={usd(review.fee / 100)} />}
              <Row k={side === "buy" ? "Total debit" : "Estimated proceeds"} v={usd((review.cents + review.fee) / 100)} />
            </dl>
            {side === "buy" && (
              <details className="mt-3 rounded-xl bg-tray p-3 text-sm">
                <summary className="cursor-pointer font-medium">See what you’re buying</summary>
                {index.locked ? (
                  <>
                    <dl className="divide-y divide-line">
                      {index.locked.teaser.map((t) => <Row key={t.symbol} k={t.symbol} v={usd(review.cents / 100 * t.weight)} />)}
                      {index.locked.holdings > index.locked.teaser.length && (
                        <Row k={`${index.locked.teaser.length ? "Other " : ""}${index.locked.holdings - index.locked.teaser.length} stocks`}
                          v={usd(review.cents / 100 * (1 - cashWeight - index.locked.teaser.reduce((total, t) => total + t.weight, 0)))} />
                      )}
                      {cashWeight > 0 && <Row k="Cash" v={usd(review.cents / 100 * cashWeight)} />}
                    </dl>
                    <p className="mt-2 text-ink-2">
                      {index.locked.holdings} stocks, at most {exactPct(index.mandate.maxWeight)} each
                      {index.mandate.cashFloor > 0 ? `, at least ${exactPct(index.mandate.cashFloor)} in cash` : ""}.
                      The full list of holdings and weights unlocks as soon as your order fills, and stays visible after you sell.
                    </p>
                  </>
                ) : (
                  <dl className="divide-y divide-line">
                    {index.positions.map((position, i) => <Row key={position.symbol} k={position.symbol} v={usd(review.cents / 100 * weights[i])} />)}
                    {cashWeight > 0 && <Row k="Cash" v={usd(review.cents / 100 * cashWeight)} />}
                  </dl>
                )}
              </details>
            )}
            {changedQuote && <p className="mt-3 text-sm text-down">The quote changed. Edit to review a fresh estimate.</p>}
            <button type="button" disabled={busy || changedQuote} onClick={() => void submit()} className={`${BUY_BUTTON} mt-4`}>
              {busy ? "Placing order…" : `Confirm ${side}`}
            </button>
            <button type="button" disabled={busy} onClick={() => { setReview(null); setError(""); }} className={QUIET_BUTTON}>Edit order</button>
          </>
        ) : side === "sell" && !held ? (
          <p className="mt-4 text-sm text-ink-2">You have no units of this index to sell.</p>
        ) : (
          <>
            <label className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 focus-within:border-brand">
              <span className="text-sm font-medium">Amount in dollars</span>
              <input inputMode="decimal" aria-label="Amount in dollars" maxLength={12}
                value={sellAll ? (holdingCents / 100).toFixed(2) : amount}
                onChange={(event) => { setAmount(event.target.value.replace(/[^\d.]/g, "")); setSellAll(false); }}
                placeholder="0.00" className="num w-24 bg-transparent py-1 text-right text-lg font-semibold outline-none" />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {side === "buy" ? [25, 100, 500, 1000].map((preset) =>
                <button type="button" key={preset} onClick={() => setAmount(String(preset))}
                  className="rounded-full bg-tray px-3 py-1.5 text-xs font-medium">{usd(preset, 0)}</button>
              ) : <button type="button" onClick={() => setSellAll(true)} className="rounded-full bg-tray px-3 py-1.5 text-xs font-semibold">Sell all</button>}
            </div>
            <dl className="mt-2 divide-y divide-line text-sm">
              <Row k={side === "buy" ? "Buying power" : "Position value"} v={usd(side === "buy" ? buyingPower : holding)} />
              <Row k="Price per unit" v={usd(nav)} />
              {side === "buy" && <Row k="Creator fee" v={feeLabel(bps)} />}
            </dl>
            <button type="button" disabled={!canReview} onClick={() => {
              setError("");
              setReview({ id: crypto.randomUUID(), cents, price: nav, fee, bps: side === "buy" ? bps : 0, sellAll });
            }} className={`${BUY_BUTTON} mt-3`}>Review order</button>
            {over && <p className="mt-2 text-sm text-down">This exceeds your {side === "buy" ? "buying power" : "position value"}.</p>}
            {side === "buy" && index.locked && <p className="mt-3 text-xs text-ink-2">You’ll see the full basket once your order fills.</p>}
          </>
        )}
      </div>
      {!review && held && <div className="border-t border-line px-5 py-3 text-sm">
        <p className="font-semibold">Your position</p>
        <p className="num mt-1 text-ink-2">{held.tokens.toFixed(4)} units · {usd(holding)} <Delta value={held.cost ? holding / held.cost - 1 : 0} /></p>
      </div>}
    </Tray>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-ink-3">{k}</dt>
      <dd className="num font-medium">{v}</dd>
    </div>
  );
}

const MOVES = [
  { label: "+15%", factor: 1.15 },
  { label: "+60%", factor: 1.6 },
  { label: "−20%", factor: 0.8 },
];

function MarketCard({ index, working, simulate }: {
  index: Index; working: boolean; simulate: (action: "move" | "reset", options?: { symbol: string; factor: number }) => Promise<void>;
}) {
  const moved = Object.keys(index.priceFactors ?? {}).length > 0;
  const [symbol, setSymbol] = useState(index.positions[0]?.symbol ?? "");

  return (
    <div className="rounded-2xl border border-dashed border-ink/20 p-4">
      <div className="flex items-center justify-between text-[13px] font-medium text-ink-3">
        <span>Move a stock price</span>
        {moved && (
          <button type="button" disabled={working} onClick={() => void simulate("reset")} className="font-semibold text-ink underline underline-offset-4">
            Reset
          </button>
        )}
      </div>
      <div className="mt-3 flex items-center gap-1.5">
        <select
          value={symbol}
          onChange={(e) => setSymbol(e.target.value)}
          aria-label="Stock to move"
          className="h-9 min-w-0 flex-1 rounded-full border border-transparent bg-tray px-3 text-[14px] font-medium outline-none focus:border-brand"
        >
          {index.positions.map((p) => (
            <option key={p.symbol}>{p.symbol}</option>
          ))}
        </select>
        {MOVES.map((mv) => (
          <button
            key={mv.label}
            type="button"
            disabled={working} onClick={() => void simulate("move", { symbol, factor: mv.factor })}
            className="num h-9 rounded-full bg-tray px-3 text-[13px] font-medium transition-colors hover:bg-ink hover:text-paper"
          >
            {mv.label}
          </button>
        ))}
      </div>
    </div>
  );
}
