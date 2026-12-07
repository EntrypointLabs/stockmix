"use client";

import Link from "next/link";
import { useState } from "react";
import { compactUsd, usd } from "@/lib/format";
import { hasRealHistory, historyLabel } from "@/lib/history";
import { useMarket } from "@/lib/market";
import type { Index } from "@/lib/index-model";
import { useStore } from "@/lib/store";
import { THEME_LABEL, type Stock, type Theme } from "@/lib/universe";
import { Spark } from "./chart";
import { useMode } from "./mode";
import { Delta, EmptyIcons, EmptyState, IndexMark, PRIMARY_PILL, Pills, Tabs } from "./ui";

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
  const { stats } = useMarket(stocks);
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
  const toggleSort = (key: SortKey) => setSort((current) =>
    !current || current.key !== key ? { key, dir: -1 } : current.dir === -1 ? { key, dir: 1 } : null);

  const byD1 = [...rows].sort((a, b) => b.d1 - a.d1);
  const gainers = byD1.filter((r) => r.d1 > 0).slice(0, 3);
  const losers = [...byD1].reverse().filter((r) => r.d1 < 0).slice(0, 3);
  const mostHeld = [...rows].sort((a, b) => b.index.holders - a.index.holders || b.assets - a.assets).slice(0, 3);
  const hasHolders = rows.some((r) => r.index.holders > 0);
  const searching = query.trim().length > 0;
  const columns = hasHolders ? "lg:grid-cols-[minmax(0,1.6fr)_96px_80px_80px_150px_84px_96px]" : "lg:grid-cols-[minmax(0,1.6fr)_96px_80px_80px_150px]";
  const maxMove = Math.max(0.005, ...rows.map((r) => Math.abs(r.d1)));

  const header = (key: SortKey, label: string, show = "inline-flex") => (
    <button type="button" onClick={() => toggleSort(key)} aria-label={`Sort by ${label}`}
      className={`${show} min-h-9 items-center justify-end gap-1 transition-colors hover:text-ink ${sort?.key === key ? "text-ink" : ""}`}>
      {label}
      <svg width="8" height="10" viewBox="0 0 8 10" aria-hidden>
        <path d="M4 0 7.5 4h-7z" style={{ fill: "currentColor", opacity: sort?.key === key && sort.dir === 1 ? 1 : 0.3 }} />
        <path d="M4 10 .5 6h7z" style={{ fill: "currentColor", opacity: sort?.key === key && sort.dir === -1 ? 1 : 0.3 }} />
      </svg>
    </button>
  );

  return (
    <>
      <section className="flex flex-wrap items-center justify-between gap-x-10 gap-y-3 pb-5" aria-labelledby="explore-title">
        <h1 id="explore-title" className="sr-only">Markets</h1>
        <p className="text-[15px] text-ink-2">{creatorMode ? "Pick an index to remix into your own." : "Every index, its price and how it moved."}</p>
        <div className="relative w-full sm:w-[340px]">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-3">
            <circle cx="7" cy="7" r="4.6" stroke="currentColor" strokeWidth="1.6" /><path d="m10.6 10.6 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input type="search" aria-label="Search indexes" placeholder="Search index, creator or stock"
            value={query} onChange={(event) => setQuery(event.target.value)}
            className="h-11 w-full rounded-full border border-transparent bg-tray pl-11 pr-4 text-[15px] outline-none placeholder:text-ink-3 focus:border-brand" />
        </div>
      </section>

      {/* Overview panels: who's up, who's down, who's held. A search hides them so results sit under the field. */}
      {!searching && <>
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
      </>}

      <section className={searching ? "" : "mt-6 md:mt-8"} aria-label="Index market">
        <Tabs label="Index source" tabs={[
          { value: "all", label: "All indexes" },
          { value: "community", label: "Community" },
          { value: "sample", label: "Samples" },
        ]} value={source} onChange={setSource} />
        <div className="mt-3 flex items-center justify-between gap-3">
          <Pills options={FILTERS} value={filter} onChange={setFilter} />
          <span className="hidden shrink-0 text-[13px] tabular-nums text-ink-3 sm:block" aria-live="polite">
            {shown.length} {shown.length === 1 ? "index" : "indexes"}
          </span>
        </div>

        <div className="mt-4">
          <div className={`grid grid-cols-[minmax(0,1fr)_76px_64px] items-center gap-x-3 border-b border-line px-1 pb-1 text-[13px] font-medium text-ink-3 ${columns}`}>
            <span>Index</span>
            {header("price", "Price")}
            {header("d1", "1D")}
            {header("d30", "30D", "hidden lg:inline-flex")}
            <span className="hidden text-center lg:block">{historyLabel()} · 30D</span>
            {hasHolders && header("holders", "Holders", "hidden lg:inline-flex")}
            {hasHolders && header("assets", "Assets", "hidden lg:inline-flex")}
          </div>
          <ul>
            {shown.map(({ index, nav, d1, d30, series, assets, weights }) => (
              <li key={index.id} className="border-b border-line last:border-0">
                <Link
                  href={`/i/${index.id}`}
                  className={`grid grid-cols-[minmax(0,1fr)_76px_64px] items-center gap-x-3 rounded-xl px-1 py-3.5 transition-colors hover:bg-tray/70 ${columns}`}
                >
                  <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                    <IndexMark weights={weights} hue={index.hue} size={30} />
                    <div className="min-w-0">
                      <span className="block break-words text-[14px] font-semibold leading-snug sm:text-[15px]">{index.name}</span>
                      <span className="block truncate text-[13px] text-ink-3">{index.sample ? "" : `@${index.creator} · `}{basketLine(index, creatorMode)}</span>
                    </div>
                  </div>
                  <span className="num text-right text-[15px] font-semibold">{usd(nav)}</span>
                  <Delta value={d1} className="justify-end text-[14px]" />
                  <span className="hidden justify-end lg:flex"><Delta value={d30} className="text-[14px]" /></span>
                  <Spark values={series.slice(-30)} className="mx-auto hidden h-9 w-[120px] lg:block" />
                  {hasHolders && <span className="num hidden text-right text-[14px] text-ink-2 lg:block">{index.holders.toLocaleString()}</span>}
                  {hasHolders && <span className="num hidden text-right text-[14px] text-ink-2 lg:block">{compactUsd(assets)}</span>}
                </Link>
              </li>
            ))}
            {shown.length === 0 && (
              <li>
                {source === "community" && !hasCommunity
                  ? <EmptyState icon={EmptyIcons.users} title="No community indexes yet" body="Indexes people build and publish show up here."
                      action={<Link href="/create" className={PRIMARY_PILL}>Build the first one</Link>} />
                  : <EmptyState icon={EmptyIcons.search} title="No matches" body="No index, creator or stock matches that search. Try a ticker like NVDA or a theme like chips." />}
              </li>
            )}
          </ul>
        </div>
        <p className="mt-4 text-xs text-ink-3">{hasRealHistory() ? "Charts are a backtest: each index’s current holdings over the underlying stocks’ real daily closes. Tokens of companies that aren’t publicly traded are held flat." : "Charts show simulated performance."}</p>
      </section>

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
    </>
  );
}

type Row = { index: Index; nav: number; d1: number; d30: number; assets: number; weights: number[] };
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

function basketLine(index: Index, creatorMode: boolean) {
  const total = index.locked?.holdings ?? index.positions.length;
  const symbols = shownSymbols(index).slice(0, 3);
  if (!symbols.length) return `${total} stocks · ${creatorMode ? "unlock to remix" : "unlocks after you buy"}`;
  return `${symbols.join(" · ")}${total > symbols.length ? ` +${total - symbols.length}` : ""}`;
}
