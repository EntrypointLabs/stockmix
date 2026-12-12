"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { compactUsd, usd } from "@/lib/format";
import { hasRealHistory, historyLabel } from "@/lib/history";
import { useMarket } from "@/lib/market";
import type { Index } from "@/lib/index-model";
import { useStore } from "@/lib/store";
import { THEME_LABEL, type Stock, type Theme } from "@/lib/universe";
import { BasketGridSkeleton, BASKET_GRID } from "./skeletons";
import { Spark } from "./chart";
import { useMode } from "./mode";
import { Delta, EmptyIcons, EmptyState, IndexMark, GREY_PILL, PRIMARY_PILL, Pills, StockIcon } from "./ui";

type Filter = "all" | Theme;

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  ...(["robotics", "ai", "chips", "bigtech", "space", "crypto"] as Theme[]).map((t) => ({
    value: t,
    label: THEME_LABEL[t],
  })),
];

export function ExploreMarket({ stocks, initialIndexes }: {
  stocks: Stock[];
  /** The signed-out catalog, rendered on the server with gated baskets redacted. */
  initialIndexes: Index[];
}) {
  // Once the desk API has loaded, use its catalog: it is redacted for this reader, so creators and buyers see
  // (and can search) the baskets they're entitled to, and it also covers a page instance with its own database.
  const deskIndexes = useStore((state) => state.ready && !state.error ? state.indexes : undefined);
  const indexes = deskIndexes ?? initialIndexes;
  const { stats, bySymbol, stock } = useMarket(stocks);
  const [view, setView] = useState<"explore" | "mine">("explore");
  const account = useStore((state) => state.account);
  const ready = useStore((state) => state.ready);
  const error = useStore((state) => state.error);
  const held = useStore((state) => state.held);
  const [filter, setFilter] = useState<Filter>("all");
  const creatorMode = useMode() === "creator";

  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | "community" | "sample">("all");
  const hasCommunity = indexes.some((index) => !index.sample);
  // Indexes people hold come first; among the rest, Stockmix's samples lead so a throwaway listing can't top the page.
  const rows = indexes.map((index) => ({ index, ...stats(index) })).sort((a, b) =>
    b.assets - a.assets || b.index.holders - a.index.holders || Number(Boolean(b.index.sample)) - Number(Boolean(a.index.sample)));
  const creators = [...rows.filter(({ index }) => !index.sample).reduce((byCreator, { index, assets }) => {
    const entry = byCreator.get(index.creator) ?? { handle: index.creator, indexes: 0, holders: 0, assets: 0 };
    byCreator.set(index.creator, { ...entry, indexes: entry.indexes + 1, holders: entry.holders + index.holders, assets: entry.assets + assets });
    return byCreator;
  }, new Map<string, { handle: string; indexes: number; holders: number; assets: number }>()).values()]
    .sort((a, b) => b.holders - a.holders || b.assets - a.assets || b.indexes - a.indexes).slice(0, 5);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const filtered = rows.filter(({ index }) => {
    if (source !== "all" && Boolean(index.sample) !== (source === "sample")) return false;
    const searchable = [index.name, index.creator, ...index.themes.map((theme) => THEME_LABEL[theme]),
      ...shownSymbols(index)].join(" ").toLowerCase();
    return (filter === "all" || index.themes.includes(filter)) && terms.every((term) => searchable.includes(term));
  });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const shown = sort ? [...filtered].sort((a, b) => (value(a, sort.key) - value(b, sort.key)) * sort.dir) : filtered;
  const byD1 = [...rows].sort((a, b) => b.d1 - a.d1);
  const gainers = byD1.filter((r) => r.d1 > 0).slice(0, 3);
  const losers = [...byD1].reverse().filter((r) => r.d1 < 0).slice(0, 3);
  const mostHeld = [...rows].sort((a, b) => b.index.holders - a.index.holders || b.assets - a.assets).slice(0, 3);
  const hasHolders = rows.some((r) => r.index.holders > 0);
  const searching = query.trim().length > 0;
  const maxMove = Math.max(0.005, ...rows.map((r) => Math.abs(r.d1)));
  const owned = rows.filter(({ index }) => held[index.id]?.tokens > 0);
  const renderCards = (cards: BasketRow[]) => (
    <ul className={BASKET_GRID}>
      {cards.map((row) => (
        <li key={row.index.id} className="min-w-0">
          <BasketCard row={row} bySymbol={bySymbol} stock={stock} />
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <section className="flex flex-wrap items-center gap-x-10 gap-y-3 pb-5" aria-labelledby="explore-title">
        <h1 id="explore-title" className="sr-only">Markets</h1>
        <p className="text-[15px] text-ink-2">{creatorMode ? "Pick an index to remix into your own." : "Explore stock baskets and compare their performance."}</p>
        <div className={`relative ml-auto w-full sm:w-[340px] ${view === "mine" ? "invisible" : ""}`}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-3">
            <circle cx="7" cy="7" r="4.6" stroke="currentColor" strokeWidth="1.6" /><path d="m10.6 10.6 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input type="search" aria-label="Search indexes" placeholder="Search index, creator or stock"
            value={query} onChange={(event) => setQuery(event.target.value)}
            className="h-11 w-full rounded-full border border-transparent bg-tray pl-11 pr-4 text-[15px] outline-none placeholder:text-ink-3 focus:border-brand" />
        </div>
      </section>

      <div role="tablist" aria-label="Mix views" className="mb-5 flex gap-2">
        {(["explore", "mine"] as const).map((tab) => (
          <button key={tab} id={`basket-tab-${tab}`} type="button" role="tab"
            aria-selected={view === tab} aria-controls={`basket-panel-${tab}`} tabIndex={view === tab ? 0 : -1}
            onClick={() => setView(tab)}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? "explore" : event.key === "End" ? "mine" : tab === "mine" ? "explore" : "mine";
              setView(next);
              document.getElementById(`basket-tab-${next}`)?.focus();
            }}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${view === tab ? "bg-tray text-brand" : "text-ink-2 hover:bg-tray"}`}>
            {tab === "explore" ? "Explore" : "My Mix"}
          </button>
        ))}
      </div>

      <section id="basket-panel-mine" role="tabpanel" aria-labelledby="basket-tab-mine" hidden={view !== "mine"} tabIndex={0}>
        {view === "mine" && (!ready ? <BasketGridSkeleton /> : error ? (
          <EmptyState icon={EmptyIcons.pie} title="Couldn’t load your mix" body={error} />
        ) : !account ? (
          <EmptyState icon={EmptyIcons.pie} title="See your mix" body="Sign in to see the indexes you hold."
            action={<Link href="/account?next=%2Fexplore" className={PRIMARY_PILL}>Sign in</Link>} />
        ) : owned.length === 0 ? (
          <EmptyState icon={EmptyIcons.pie} title="No indexes in your mix yet" body="Your account positions appear here. View wallet-held vault shares in Portfolio."
            action={<Link href="/portfolio" className={GREY_PILL}>View portfolio</Link>} />
        ) : (
          <>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Your positions</h2>
              <Link href="/portfolio" className={GREY_PILL}>View portfolio</Link>
            </div>
            {renderCards(owned)}
          </>
        ))}
      </section>

      <section id="basket-panel-explore" role="tabpanel" aria-labelledby="basket-tab-explore" hidden={view !== "explore"} tabIndex={0}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Pills options={FILTERS} value={filter} onChange={setFilter} />
          <div className="flex flex-wrap items-center gap-2">
            <MarketSelect aria-label="Index source" value={source}
              onChange={(event) => setSource(event.target.value as typeof source)}>
              <option value="all">All indexes</option>
              <option value="community">Community</option>
              <option value="sample">Samples</option>
            </MarketSelect>
            <MarketSelect aria-label="Sort indexes" value={sort ? `${sort.key}:${sort.dir}` : ""}
              onChange={(event) => {
                const [key, dir] = event.target.value.split(":");
                setSort(key ? { key: key as SortKey, dir: dir === "1" ? 1 : -1 } : null);
              }}>
              <option value="">Default order</option>
              {SORT_OPTIONS.map(([key, label]) => (
                <optgroup key={key} label={label}>
                  <option value={`${key}:-1`}>{label}: high to low</option>
                  <option value={`${key}:1`}>{label}: low to high</option>
                </optgroup>
              ))}
            </MarketSelect>
          </div>
        </div>
        {shown.length > 0 ? renderCards(shown) : source === "community" && !hasCommunity ? (
          <EmptyState icon={EmptyIcons.users} title="No community indexes yet" body="Indexes people build and publish show up here."
            action={<Link href="/create" className={PRIMARY_PILL}>Build the first one</Link>} />
        ) : (
          <EmptyState icon={EmptyIcons.search} title="No matches" body="Try another index name, ticker or theme." />
        )}
        {shown.length > 0 && <p className="mt-4 text-xs text-ink-3">{hasRealHistory() ? "Charts backtest current holdings using historical stock closes. Assets without public trading history are held flat." : "Charts show simulated performance."}</p>}
        {/* Overview panels: who's up, who's down, who's held. A search hides them so results sit under the field. */}
        {!searching && rows.length > 0 && <div className="mt-10">
          <section className={`-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 md:mx-0 md:grid md:overflow-visible md:px-0 ${hasHolders ? "md:grid-cols-3" : "md:grid-cols-2"}`} aria-label="Market overview">
            <MoverPanel title="Top gainers" tag="1D" rows={gainers} metric={(r) => <Delta value={r.d1} />} empty="No index is up today." />
            <MoverPanel title="Top losers" tag="1D" rows={losers} metric={(r) => <Delta value={r.d1} />} empty="No index is down today." />
            {hasHolders && <MoverPanel title="Most held" tag="Holders" rows={mostHeld} metric={(r) => <span className="num font-semibold">{r.index.holders.toLocaleString()}</span>} empty="No holders yet." />}
          </section>

          <section className="mt-3 hidden rounded-2xl border border-line bg-panel p-4 md:block" aria-labelledby="heatmap-title">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="heatmap-title" className="text-[14px] font-semibold">Heatmap · 1D</h2>
              <span className="flex items-center gap-2 text-[11.5px] text-ink-3">
                <span className="num">−{(maxMove * 100).toFixed(1)}%</span>
                <span className="h-2 w-28 rounded-full" style={{ background: "linear-gradient(90deg, var(--down-line), var(--tray), var(--up-line))" }} />
                <span className="num">+{(maxMove * 100).toFixed(1)}%</span>
                {hasHolders && <span className="ml-2">Size: assets</span>}
              </span>
            </div>
            <ul className="flex flex-wrap gap-1.5">
              {rows.map(({ index, d1, assets }) => {
                const strength = Math.min(1, Math.abs(d1) / maxMove);
                return (
                  <li key={index.id} style={{ flex: `${Math.max(1, Math.sqrt(assets / 1000))} 1 150px` }}>
                    <Link href={`/i/${index.id}`} className="flex h-[84px] flex-col justify-between rounded-lg p-2.5 transition-[filter] hover:brightness-110"
                      style={{ background: `color-mix(in oklch, ${d1 >= 0 ? "var(--up-line)" : "var(--down-line)"} ${Math.round(18 + strength * 42)}%, var(--panel))` }}>
                      <span className="truncate text-[13px] font-semibold">{index.name}</span>
                      <span className="num text-[15px] font-bold">{d1 >= 0 ? "+" : "−"}{Math.abs(d1 * 100).toFixed(2)}%</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>}

        {creators.length > 0 && (
          <section className="mt-12" aria-labelledby="creators-title">
            <h2 id="creators-title" className="text-[20px] font-semibold tracking-[-0.01em]">Top creators</h2>
            <ol className="mt-3 border-t border-line">
              {creators.map((creator, place) => (
                <li key={creator.handle} className="border-b border-line">
                  <Link href={`/u/${encodeURIComponent(creator.handle)}`}
                    className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl px-1 py-3.5 text-[15px] transition-colors hover:bg-tray/70 sm:grid-cols-[28px_minmax(0,1fr)_110px_110px_96px]">
                    <span className="num text-ink-3">{place + 1}</span>
                    <span className="truncate font-medium">@{creator.handle}</span>
                    <span className="num hidden text-right text-[14px] text-ink-2 sm:block">{creator.indexes} {creator.indexes === 1 ? "index" : "indexes"}</span>
                    <span className="num text-right text-[14px] text-ink-2">{creator.holders.toLocaleString()} {creator.holders === 1 ? "holder" : "holders"}</span>
                    <span className="num hidden text-right text-[14px] text-ink-2 sm:block">{compactUsd(creator.assets)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}
      </section>
    </>
  );
}

function MarketSelect(props: ComponentProps<"select">) {
  return (
    <span className="relative inline-flex max-w-full items-center">
      <select {...props}
        className="h-10 max-w-full cursor-pointer appearance-none rounded-full border border-line bg-tray pl-4 pr-9 text-[13px] font-medium text-ink transition-colors hover:bg-tray-hover forced-colors:appearance-auto forced-colors:pr-4" />
      <svg aria-hidden viewBox="0 0 16 16" fill="none"
        className="pointer-events-none absolute right-3 size-4 text-ink-2 forced-colors:hidden">
        <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

type Row = { index: Index; nav: number; d1: number; d30: number; assets: number; weights: number[] };
type BasketRow = Row & { series: number[] };
const SORT_OPTIONS = [["price", "Price"], ["d1", "1D change"], ["d30", "30D change"], ["holders", "Holders"], ["assets", "Assets"]] as const;

type SortKey = "price" | "d1" | "d30" | "holders" | "assets";
const value = (row: Row, key: SortKey) =>
  key === "price" ? row.nav : key === "d1" ? row.d1 : key === "d30" ? row.d30 : key === "holders" ? row.index.holders : row.assets;

function MoverPanel({ title, tag, rows, metric, empty }: {
  title: string; tag: string; rows: Row[]; metric: (row: Row) => React.ReactNode; empty: string;
}) {
  return (
    <div className="min-w-[84%] snap-start rounded-2xl border border-line bg-panel p-4 md:min-w-0">
      <h2 className="flex items-center justify-between text-[14px] font-semibold">{title}<span className="rounded-md bg-tray px-1.5 py-0.5 text-[11px] font-medium text-ink-3">{tag}</span></h2>
      {rows.length ? (
        <ol className="mt-2">
          {rows.map((row, place) => (
            <li key={row.index.id}>
              <Link href={`/i/${row.index.id}`} className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-2 text-[13.5px] transition-colors hover:bg-tray">
                <span className="num w-3 text-[12px] text-ink-3">{place + 1}</span>
                <IndexMark weights={row.weights} hue={row.index.hue} size={22} />
                <span className="min-w-0 flex-1 truncate font-medium">{row.index.name}</span>
                <span className="num text-ink-2">{usd(row.nav)}</span>
                <span className="w-16 text-right">{metric(row)}</span>
              </Link>
            </li>
          ))}
        </ol>
      ) : <p className="mt-3 text-[13px] text-ink-3">{empty}</p>}
    </div>
  );
}

/** Symbols this reader may see: all of them, or only the teaser when the basket is gated. */
const shownSymbols = (index: Index) => index.locked ? index.locked.teaser.map((t) => t.symbol) : index.positions.map((p) => p.symbol);

function BasketCard({ row, bySymbol, stock }: {
  row: BasketRow;
  bySymbol: Map<string, Stock>;
  stock: ReturnType<typeof useMarket>["stock"];
}) {
  const { index, nav, d30, series } = row;
  const symbols = shownSymbols(index).slice(0, 3);
  const total = index.locked?.holdings ?? index.positions.length;
  const remaining = total - symbols.length;

  return (
    <Link href={`/i/${index.id}`}
      className="group flex h-full min-w-0 flex-col rounded-2xl border border-line bg-panel transition-colors hover:border-brand/40 hover:bg-brand-wash/40">
      <div className="px-4 pt-4 sm:px-5 sm:pt-5">
        <div className="flex h-8 items-center -space-x-1.5" aria-hidden>
          {symbols.map((symbol) => (
            <span key={symbol} className="rounded-full ring-2 ring-panel">
              <StockIcon stock={bySymbol.get(symbol)} size={28} />
            </span>
          ))}
          {remaining > 0 && <span className="grid h-7 min-w-7 place-items-center rounded-full bg-tray px-1 text-xs font-semibold text-ink-2 ring-2 ring-panel">+{remaining}</span>}
        </div>
        <h2 className="mt-3 break-words text-base font-semibold leading-snug sm:text-lg">{index.name}</h2>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px]">
          <Delta value={d30} />
          <span className="text-ink-3">{historyLabel()} · 30D</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-2 text-xs text-ink-3">
          <span>{total} {total === 1 ? "stock" : "stocks"}</span>
          {!index.sample && <span className="min-w-0 truncate">@{index.creator}</span>}
        </div>
      </div>
      <div className="mt-auto pt-4">
        <div className="mx-3 h-20 sm:h-24">
          {series.length > 1 && <Spark values={series.slice(-31)} width={240} height={96} fill className="h-full w-full" />}
        </div>
        <div className="mx-2 mb-2 mt-2 flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl bg-tray px-2.5 py-2 text-xs">
          {symbols.slice(0, 2).map((symbol) => (
            <span key={symbol} className="inline-flex items-center gap-1 font-medium">
              {symbol}<Delta value={stock(symbol).d1} />
            </span>
          ))}
          <span className="num ml-auto font-semibold text-ink-2">{usd(nav)}</span>
        </div>
      </div>
    </Link>
  );
}
