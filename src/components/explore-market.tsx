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
import { Delta, IndexMark, Pills } from "./ui";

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

  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | "community" | "sample">("all");
  const hasCommunity = indexes.some((index) => !index.sample);
  // Indexes people hold come first; among the rest, Mandate's samples lead so a throwaway listing can't top the page.
  const rows = indexes.map((index) => ({ index, ...stats(index) })).sort((a, b) =>
    b.assets - a.assets || b.index.holders - a.index.holders || Number(Boolean(b.index.sample)) - Number(Boolean(a.index.sample)));
  const creators = [...rows.filter(({ index }) => !index.sample).reduce((byCreator, { index, assets }) => {
    const entry = byCreator.get(index.creator) ?? { handle: index.creator, indexes: 0, holders: 0, assets: 0 };
    byCreator.set(index.creator, { ...entry, indexes: entry.indexes + 1, holders: entry.holders + index.holders, assets: entry.assets + assets });
    return byCreator;
  }, new Map<string, { handle: string; indexes: number; holders: number; assets: number }>()).values()]
    .sort((a, b) => b.holders - a.holders || b.assets - a.assets || b.indexes - a.indexes).slice(0, 5);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const shown = rows.filter(({ index }) => {
    if (source !== "all" && Boolean(index.sample) !== (source === "sample")) return false;
    const searchable = [index.name, index.creator, ...index.themes.map((theme) => THEME_LABEL[theme]),
      ...shownSymbols(index)].join(" ").toLowerCase();
    return (filter === "all" || index.themes.includes(filter)) && terms.every((term) => searchable.includes(term));
  });

  return (
    <>
      <section className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 pb-8 pt-8 sm:pt-12" aria-labelledby="explore-title">
        <div>
          <h1 id="explore-title" className="text-[40px] font-bold leading-[1.05] tracking-[-0.035em] sm:text-[56px]">Explore indexes</h1>
          <p className="mt-3 text-[15px] text-ink-2">Compare each index’s rules, fee and performance. Buy one to see its full basket.</p>
        </div>
        <div className="relative w-full sm:w-[340px]">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-3">
            <circle cx="7" cy="7" r="4.6" stroke="currentColor" strokeWidth="1.6" /><path d="m10.6 10.6 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input type="search" aria-label="Search indexes" placeholder="Search index, creator or stock"
            value={query} onChange={(event) => setQuery(event.target.value)}
            className="h-12 w-full rounded-full bg-tray pl-11 pr-4 text-[15px] placeholder:text-ink-3" />
        </div>
      </section>

      <section aria-label="Index market">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Pills options={[
            { value: "all", label: "All indexes" },
            { value: "community", label: "Community" },
            { value: "sample", label: "Samples" },
          ]} value={source} onChange={setSource} />
          <span className="text-xs tabular-nums text-ink-3" aria-live="polite">
            {shown.length} {shown.length === 1 ? "index" : "indexes"}
          </span>
        </div>
        <div className="mb-3">
          <Pills options={FILTERS} value={filter} onChange={setFilter} />
        </div>

        <div className="mt-5">
          <div className="grid grid-cols-[minmax(0,1fr)_68px_56px] items-center gap-x-3 border-b border-line px-1 pb-2.5 text-[13px] font-medium text-ink-3 lg:grid-cols-[minmax(0,1.6fr)_96px_84px_150px_90px_96px]">
            <span>Index</span>
            <span className="text-right">Price</span>
            <span className="text-right">1D</span>
            <span className="hidden text-center lg:block">{historyLabel()} · 30D</span>
            <span className="hidden text-right lg:block">Holders</span>
            <span className="hidden text-right lg:block">Assets</span>
          </div>
          <ul>
            {shown.map(({ index, nav, d1, series, assets, weights }) => (
              <li key={index.id} className="border-b border-line last:border-0">
                <Link
                  href={`/i/${index.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_68px_56px] items-center gap-x-3 rounded-xl px-1 py-4 transition-colors hover:bg-tray/70 lg:grid-cols-[minmax(0,1.6fr)_96px_84px_150px_90px_96px]"
                >
                  <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                    <IndexMark weights={weights} hue={index.hue} size={30} />
                    <div className="min-w-0">
                      <span className="block break-words text-[14px] font-medium leading-snug sm:text-[15px]">{index.name}</span>
                      <span className="block truncate text-[13px] text-ink-3">{index.sample ? "Mandate sample" : `@${index.creator}`}</span>
                      <span className="block text-[11px] text-ink-3 sm:text-[12px]">{basketLine(index)}</span>
                    </div>
                  </div>
                  <span className="num text-right text-[15px] font-medium">{usd(nav)}</span>
                  <Delta value={d1} className="justify-end text-[14px]" />
                  <Spark values={series.slice(-30)} className="mx-auto hidden h-9 w-[120px] lg:block" />
                  <span className="num hidden text-right text-[14px] text-ink-2 lg:block">
                    {index.holders.toLocaleString()}
                  </span>
                  <span className="num hidden text-right text-[14px] text-ink-2 lg:block">{compactUsd(assets)}</span>
                </Link>
              </li>
            ))}
            {shown.length === 0 && (
              <li className="px-3 sm:px-5 py-10 text-center text-[15px] text-ink-3">
                {source === "community" && !hasCommunity ? "No community indexes yet." : "No indexes match your search."}{" "}
                <Link href="/create" className="font-medium text-ink underline underline-offset-4">
                  Create an index
                </Link>
              </li>
            )}
          </ul>
        </div>
        <p className="mt-4 text-xs text-ink-3">{hasRealHistory() ? "Charts are a backtest: each index’s current holdings over the underlying stocks’ real daily closes. Tokens of companies that aren’t publicly traded are held flat." : "Charts show simulated performance."} Holders and assets reflect demo trades.</p>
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

/** Symbols this reader may see: all of them, or only the teaser when the basket is gated. */
const shownSymbols = (index: Index) => index.locked ? index.locked.teaser.map((t) => t.symbol) : index.positions.map((p) => p.symbol);

function basketLine(index: Index) {
  const total = index.locked?.holdings ?? index.positions.length;
  const symbols = shownSymbols(index).slice(0, 3);
  if (!symbols.length) return `${total} stocks · unlocks after you buy`;
  return `${symbols.join(" · ")}${total > symbols.length ? ` +${total - symbols.length}` : ""}`;
}
