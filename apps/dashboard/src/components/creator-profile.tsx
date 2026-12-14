"use client";

import Link from "next/link";
import { useState } from "react";
import { compactUsd, usd } from "@/lib/format";
import type { Index } from "@/lib/index-model";
import { useMarket } from "@/lib/market";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { useFeed } from "@/lib/use-feed";
import { useNow } from "@/lib/use-now";
import { profileSubject, ShareButton, ShareDialog } from "./share-card";
import { useFeedRows } from "./feed";
import { PostCard } from "./feed-post";
import { Face, FollowButton } from "./person";
import { PostCardsSkeleton } from "./skeletons";
import { Delta, EmptyIcons, EmptyState, GREY_PILL, IndexMark, PRIMARY_PILL, Skeleton } from "./ui";

/** A creator's public page: every index they've published, with the same redaction as Explore. */
export function CreatorProfile({ handle, stocks, initialIndexes }: { handle: string; stocks: Stock[]; initialIndexes: Index[] }) {
  const [sharing, setSharing] = useState(false);
  const deskIndexes = useStore((state) => state.ready && !state.error ? state.indexes : undefined);
  const market = useMarket(stocks);
  const { stats } = market;
  const rows = (deskIndexes ?? initialIndexes)
    .filter((index) => index.creator.toLowerCase() === handle.toLowerCase())
    .map((index) => ({ index, ...stats(index) }))
    .sort((a, b) => b.index.holders - a.index.holders || b.assets - a.assets);
  const { feed, failed, loadingMore, loadMore, reload, refresh, drop } = useFeed(`only=trades&handle=${encodeURIComponent(handle.toLowerCase())}`);
  const trades = useFeedRows(feed);
  const now = useNow();
  const name = rows[0]?.index.creator ?? feed?.person?.handle ?? handle;
  const holders = rows.reduce((total, row) => total + row.index.holders, 0);
  const assets = rows.reduce((total, row) => total + row.assets, 0);

  return (
    <section className="pt-8 sm:pt-12">
      <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-2 text-[13px] text-ink-3">
        <Link href="/explore" className="hover:text-ink">Markets</Link><span aria-hidden>›</span><span className="text-ink">@{name}</span>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Face handle={name} photo={feed?.person?.avatar} size={56} />
          <div className="min-w-0">
            <h1 className="break-words text-[26px] font-bold leading-[1.05] tracking-[-0.035em] sm:text-[40px]">@{name}</h1>
            {feed?.person && <p className="num mt-1 text-[14px] text-ink-3">{feed.person.followers.toLocaleString()} {feed.person.followers === 1 ? "follower" : "followers"}</p>}
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          {feed?.person && <FollowButton handle={name} next={`/u/${encodeURIComponent(name)}`} onChange={reload} />}
          <ShareButton onClick={() => setSharing(true)} />
        </div>
      </div>
      {sharing && <ShareDialog onClose={() => setSharing(false)}
        subject={profileSubject(name, null, [["Indexes", String(rows.length)], ["Holders", holders.toLocaleString()], ["Assets", compactUsd(assets)]])} />}
      {rows.length > 0 && (
        <dl className="mt-6 grid grid-cols-3 gap-2 rounded-2xl border border-line p-4 sm:gap-6 sm:p-6">
          {[["Indexes", String(rows.length)], ["Holders", holders.toLocaleString()], ["Assets", compactUsd(assets)]].map(([label, value]) => (
            <div key={label}><dt className="text-[13px] text-ink-3">{label}</dt><dd className="num mt-1 text-xl font-semibold sm:text-2xl">{value}</dd></div>
          ))}
        </dl>
      )}
      {rows.length ? (
        <ul className="mt-6">
          {rows.map(({ index, nav, d1, weights }) => (
            <li key={index.id} className="border-b border-line last:border-0">
              <Link href={`/i/${index.id}`} className="grid grid-cols-[minmax(0,1fr)_76px_64px] items-center gap-x-3 rounded-xl px-1 py-4 transition-colors hover:bg-tray/70 sm:grid-cols-[minmax(0,1fr)_96px_84px_90px]">
                <div className="flex min-w-0 items-center gap-3">
                  <IndexMark weights={weights} hue={index.hue} size={30} />
                  <div className="min-w-0">
                    <span className="block break-words text-[15px] font-medium leading-snug">{index.name}</span>
                    <span className="block text-[13px] text-ink-3">{index.locked?.holdings ?? index.positions.length} stocks</span>
                  </div>
                </div>
                <span className="num text-right text-[15px] font-medium">{usd(nav)}</span>
                <Delta value={d1} className="justify-end text-[14px]" />
                <span className="num hidden text-right text-[14px] text-ink-2 sm:block">{index.holders > 0 ? `${index.holders.toLocaleString()} ${index.holders === 1 ? "holder" : "holders"}` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : feed && !trades.length && !feed.next && (
        <EmptyState icon={EmptyIcons.chart} title="No published indexes" body={`@${handle} hasn’t published an index yet.`}
          action={<Link href="/explore" className={PRIMARY_PILL}>Browse markets</Link>} className="mt-6 rounded-2xl border border-line" />
      )}
      {!feed && (failed ? (
        <EmptyState icon={EmptyIcons.users} title="Shared trades didn’t load" body="Check your connection, then try again."
          action={<button type="button" onClick={reload} className={GREY_PILL}>Try again</button>} className="mt-6" />
      ) : (
        <div role="status" aria-label="Loading shared trades" className="mt-10">
          <Skeleton className="h-5 w-32" />
          <ul className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3"><PostCardsSkeleton /></ul>
        </div>
      ))}
      {feed && (trades.length > 0 || feed.next) && (
        <section aria-labelledby="trades-title" className="mt-10">
          <h2 id="trades-title" className="text-[18px] font-semibold">Shared trades</h2>
          <ul className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {trades.map((row) => (
              <li key={row.post.id}><PostCard row={row} hideFollow market={market} now={now} onRemoved={() => drop(row.post.id)} onCopied={refresh} className="h-full rounded-2xl border border-line p-4 [&>div:nth-last-child(1)]:mt-auto [&>div:nth-last-child(1)]:pt-3" /></li>
            ))}
            {loadingMore && <PostCardsSkeleton />}
          </ul>
          {feed.next && <button type="button" disabled={loadingMore} onClick={loadMore} className={`${GREY_PILL} mt-5 disabled:opacity-50`}>Show more</button>}
        </section>
      )}
    </section>
  );
}
