"use client";

import Link from "next/link";
import { useState } from "react";
import { compactUsd, exactPct } from "@/lib/format";
import { historyLabel } from "@/lib/history";
import type { Index } from "@/lib/index-model";
import type { useMarket } from "@/lib/market";
import type { FeedPost } from "@/lib/social";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { timeAgo } from "@/lib/use-now";
import { SignInLink } from "./auth-shell";
import { PinnedChart } from "./chart";
import { CopyDialog, CopyTicket } from "./copy-dialog";
import { Face, FollowButton, PersonLink } from "./person";
import { Delta, GREY_PILL, PRIMARY_PILL, sliceColor, StockIcon } from "./ui";

export type FeedRow = { post: FeedPost; index: Index; photo?: string };
type Market = ReturnType<typeof useMarket>;

const DAY = 86_400_000;
const TAGS = {
  publish: { label: "New index", tone: "var(--ink)" },
  buy: { label: "Bought", tone: "var(--up)" },
  sell: { label: "Sold", tone: "var(--down)" },
} as const;
const SINCE = { publish: "since launch", buy: "since buying", sell: "since selling" } as const;

/** The number worth showing: the move since the post, or the past month while the post is too new to have one. */
function headline({ post, index }: FeedRow, market: Market) {
  const { nav, d30 } = market.stats(index);
  const since = nav / post.price - 1;
  return Math.abs(since) >= 0.0005 ? { value: since, label: SINCE[post.kind], short: "since" } : { value: d30, label: "past month", short: "1M" };
}

function Byline({ row: { post, photo }, now, size, hideFollow = false }: { row: FeedRow; now: number; size: number; hideFollow?: boolean }) {
  const { label, tone } = TAGS[post.kind];
  return (
    <div className="flex items-center gap-2.5">
      <Face handle={post.handle} photo={photo} size={size} />
      <p className="flex min-w-0 flex-1 items-center gap-2 text-[15px]">
        <PersonLink handle={post.handle} className="relative z-10 min-w-0 truncate" />
        <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[12px] font-semibold" style={{ color: tone, background: `color-mix(in oklch, ${tone} 11%, transparent)` }}>{label}</span>
        <time dateTime={new Date(post.at).toISOString()} className="num shrink-0 text-[13px] text-ink-3">{timeAgo(post.at, now)}</time>
        {post.fresh && <span className="h-2 w-2 shrink-0 rounded-full bg-brand"><span className="sr-only">New</span></span>}
      </p>
      {!hideFollow && <span className="relative z-10 shrink-0"><FollowButton quiet handle={post.handle} next="/feed" /></span>}
    </div>
  );
}

function Logos({ index, bySymbol, size }: { index: Index; bySymbol: Map<string, Stock>; size: number }) {
  const symbols = index.locked ? index.locked.teaser.map((t) => t.symbol) : index.positions.map((p) => p.symbol);
  const shown = symbols.slice(0, 4);
  const rest = (index.locked?.holdings ?? symbols.length) - shown.length;
  return (
    <span className="flex shrink-0 items-center -space-x-1.5" role="img" aria-label={`Holds ${shown.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`}>
      {shown.map((symbol) => <span key={symbol} className="rounded-full ring-2 ring-panel"><StockIcon stock={bySymbol.get(symbol)} size={size} /></span>)}
      {rest > 0 && <span className="num grid place-items-center rounded-full bg-tray text-[11px] font-semibold text-ink-2 ring-2 ring-panel" style={{ width: size, height: size }}>+{rest}</span>}
    </span>
  );
}

/** The index's price with the poster's face where they acted, and others in the feed who traded the same index. */
function Chart({ row, others = [], market, now, height, face }: {
  row: FeedRow; others?: FeedRow[]; market: Market; now: number; height: number; face: number;
}) {
  const { series } = market.stats(row.index);
  const daysAgo = (at: number) => Math.max(0, Math.floor((now - at) / DAY));
  const span = Math.min(series.length - 1, Math.max(30, daysAgo(row.post.at) + 7));
  const values = series.slice(-span - 1);
  const days = new Set<number>([daysAgo(row.post.at)]);
  const handles = new Set([row.post.handle]);
  const extra = others.filter(({ post }) => {
    const day = daysAgo(post.at);
    if (days.has(day) || handles.has(post.handle) || day > span) return false;
    days.add(day); handles.add(post.handle);
    return true;
  });
  const pin = ({ post, photo }: FeedRow, size: number) => ({
    key: post.id, size, i: Math.max(0, span - daysAgo(post.at)), mark: <Face handle={post.handle} photo={photo} size={size} />,
  });
  return <PinnedChart values={values} height={height} pins={[...extra.map((other) => pin(other, face * 0.65)), pin(row, face)]} />;
}

function RemoveButton({ id, onRemoved }: { id: string; onRemoved: () => void }) {
  const transact = useStore((s) => s.transact);
  const [state, setState] = useState<"" | "ask" | "busy">("");
  const [error, setError] = useState("");
  async function remove() {
    setState("busy"); setError("");
    try { await transact({ action: "post-remove", id }); onRemoved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Couldn’t remove your post. Try again."); setState("ask"); }
  }
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
      {state ? (
        <>
          <button type="button" disabled={state === "busy"} onClick={() => void remove()} className="font-semibold text-down hover:underline">{state === "busy" ? "Removing…" : "Remove post"}</button>
          <button type="button" disabled={state === "busy"} onClick={() => setState("")} className="font-semibold text-ink-2 hover:underline">Keep it</button>
        </>
      ) : <button type="button" onClick={() => setState("ask")} className="text-ink-3 underline underline-offset-2 hover:text-ink">Remove</button>}
      {error && <span role="alert" className="text-down">{error}</span>}
    </span>
  );
}

const copiedBy = (count: number) => `${count.toLocaleString()} ${count === 1 ? "person" : "people"} copied`;

/** Whether the reader may buy through this post. */
function useCanCopy(post: FeedPost) {
  const mine = useStore((s) => s.account?.handle === post.handle);
  const restricted = useStore((s) => s.restricted);
  return { mine, canCopy: post.kind !== "sell" && !mine && !restricted };
}

/** A post in full: who, why, the chart with their face on it, and one button. Used on phones and profiles. */
export function PostCard({ row, market, now, onRemoved, onCopied, hideFollow, className = "" }: {
  row: FeedRow; market: Market; now: number; onRemoved: () => void; onCopied: () => void; hideFollow?: boolean; className?: string;
}) {
  const { post, index } = row;
  const signedIn = useStore((s) => !!s.account);
  const { mine, canCopy } = useCanCopy(post);
  const [copying, setCopying] = useState(false);
  const figure = headline(row, market);
  const href = `/i/${post.indexId}`;
  return (
    <article className={`flex flex-col ${className}`}>
      <Byline row={row} now={now} size={40} hideFollow={hideFollow} />
      {post.note && <p className="mt-3 whitespace-pre-line break-words text-[18px] leading-snug">{post.note}</p>}
      <Link href={href} className="mt-4 block">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 break-words text-[17px] font-semibold leading-tight">{index.name}</span>
          <span className="shrink-0 text-right"><Delta value={figure.value} className="text-[17px] font-semibold leading-tight" /><span className="block text-[12px] text-ink-3">{figure.label}</span></span>
        </span>
        <span className="mt-2 block"><Chart row={row} market={market} now={now} height={132} face={32} /></span>
      </Link>
      <div className="mt-3 flex items-center gap-3">
        <Logos index={index} bySymbol={market.bySymbol} size={28} />
        <span className="num min-w-0 flex-1 truncate text-[13px] text-ink-3">{post.copies > 0 && copiedBy(post.copies)}</span>
        {!canCopy ? <Link href={href} aria-label={`View ${index.name}`} className={GREY_PILL}>View index</Link>
          : signedIn ? <button type="button" onClick={() => setCopying(true)} aria-label={`Copy: buy ${index.name}`} className={`${PRIMARY_PILL} min-h-10 items-center px-6 text-[14px]`}>Copy</button>
          : <SignInLink next="/feed" className={`${PRIMARY_PILL} min-h-10 items-center px-6 text-[14px]`}>Copy</SignInLink>}
      </div>
      {mine && post.kind !== "publish" && <div className="mt-2"><RemoveButton id={post.id} onRemoved={onRemoved} /></div>}
      {copying && <CopyDialog post={post} index={index} nav={market.stats(index).nav} bySymbol={market.bySymbol} onCopied={onCopied} onClose={() => setCopying(false)} />}
    </article>
  );
}

/** A post in the desktop list. Pressing it opens the post beside the list. */
export function PostListItem({ row, market, now, selected, onSelect }: {
  row: FeedRow; market: Market; now: number; selected: boolean; onSelect: () => void;
}) {
  const figure = headline(row, market);
  return (
    <article className={`relative px-5 py-4 transition-colors ${selected ? "bg-tray" : "hover:bg-tray/50"}`}>
      <button type="button" aria-pressed={selected} onClick={onSelect} aria-label={`Show ${row.index.name}, posted by @${row.post.handle}`} className="absolute inset-0 -outline-offset-2" />
      <Byline row={row} now={now} size={32} />
      <div className="mt-2 pl-[42px]">
        {row.post.note && <p className="line-clamp-3 break-words text-[15px] leading-snug">{row.post.note}</p>}
        <p className={`flex items-center gap-2 text-[14px] ${row.post.note ? "mt-2.5" : ""}`}>
          <Logos index={row.index} bySymbol={market.bySymbol} size={20} />
          <span className="min-w-0 flex-1 truncate font-semibold">{row.index.name}</span>
          <span className="flex shrink-0 items-baseline gap-1"><Delta value={figure.value} className="font-semibold" /><span className="text-[12px] text-ink-3">{figure.short}</span></span>
        </p>
      </div>
    </article>
  );
}

/** The chosen post on a desktop: everything needed to decide, with the ticket already open. */
export function PostDetail({ row, others, market, now, onRemoved, onCopied }: {
  row: FeedRow; others: FeedRow[]; market: Market; now: number; onRemoved: () => void; onCopied: () => void;
}) {
  const { post, index } = row;
  const { mine, canCopy } = useCanCopy(post);
  const { nav, parts, cashWeight, assets } = market.stats(index);
  const figure = headline(row, market);
  const href = `/i/${post.indexId}`;
  const hidden = index.locked ? index.locked.holdings - index.locked.teaser.length : 0;
  const top = Math.max(...parts.map((part) => part.weight), cashWeight);
  const holdings = parts.map((part, i) => ({ ...part, color: sliceColor(index.hue, i, parts.length + hidden) })).sort((a, b) => b.weight - a.weight);
  return (
    <div className="p-6 xl:p-8">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <h2 className="break-words text-[28px] font-semibold leading-tight tracking-[-0.02em]">{index.name}</h2>
          <p className="num mt-1 text-[14px] text-ink-3">
            By <PersonLink handle={index.creator} className="text-ink-2" />{index.holders > 0 && `, ${index.holders.toLocaleString()} ${index.holders === 1 ? "holder" : "holders"}, ${compactUsd(assets)} invested`}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <Delta value={figure.value} className="text-[28px] font-semibold leading-tight tracking-[-0.02em]" />
          <p className="mt-1 text-[14px] text-ink-3">{figure.label}</p>
        </div>
      </div>

      <div className="mt-5"><Chart row={row} others={others} market={market} now={now} height={260} face={40} /></div>
      <p className="mt-2 text-[12px] text-ink-3">{historyLabel() === "Backtest" ? "Backtest of today’s holdings on real daily closes" : "Simulated performance"}</p>

      <div className="mt-6 grid gap-8 border-t border-line pt-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <section aria-labelledby="inside-title" className="min-w-0 max-xl:order-2">
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="inside-title" className="text-[16px] font-semibold">What’s inside</h3>
            {canCopy && <Link href={href} className="text-[13px] font-semibold text-ink-2 underline underline-offset-4 hover:text-ink">View index</Link>}
          </div>
          <ul className="mt-3 grid gap-3">
            {holdings.slice(0, 6).map((part) => (
              <li key={part.symbol} className="flex items-center gap-3 text-[14px]">
                <StockIcon stock={market.bySymbol.get(part.symbol)} size={28} />
                <span className="w-14 shrink-0 font-semibold">{part.symbol}</span>
                <span className="h-2 flex-1"><span className="block h-full rounded-full" style={{ width: `${(part.weight / top) * 100}%`, background: part.color }} /></span>
                <span className="num w-12 shrink-0 text-right font-medium">{exactPct(part.weight)}</span>
              </li>
            ))}
            {cashWeight >= 0.0005 && (
              <li className="flex items-center gap-3 text-[14px]">
                <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full bg-tray font-semibold text-ink-2">$</span>
                <span className="w-14 shrink-0 font-semibold">Cash</span>
                <span className="h-2 flex-1"><span className="block h-full rounded-full bg-ink/20" style={{ width: `${(cashWeight / top) * 100}%` }} /></span>
                <span className="num w-12 shrink-0 text-right font-medium">{exactPct(cashWeight)}</span>
              </li>
            )}
          </ul>
          {(hidden > 0 || holdings.length > 6) && <p className="mt-3 text-[13px] text-ink-3">{hidden > 0 ? `${hidden} more, shown once you buy` : `${holdings.length - 6} more`}</p>}
        </section>
        <section aria-label={canCopy ? `Copy @${post.handle}` : "This post"} className="max-xl:order-1">
          {canCopy ? (
            <>
              <h3 className="mb-3 truncate text-[16px] font-semibold">Copy @{post.handle}</h3>
              <CopyTicket key={post.id} post={post} index={index} nav={nav} bySymbol={market.bySymbol} onCopied={onCopied} />
            </>
          ) : (
            <>
              <h3 className="text-[16px] font-semibold">{mine ? "This is your post" : post.kind === "sell" ? `@${post.handle} sold this` : "Not available in your region"}</h3>
              <Link href={href} className={`${GREY_PILL} mt-3 min-h-11 w-full items-center justify-center text-[14px]`}>View index</Link>
              {mine && post.kind !== "publish" && <div className="mt-4 text-center [&>span]:justify-center"><RemoveButton key={post.id} id={post.id} onRemoved={onRemoved} /></div>}
            </>
          )}
          {post.copies > 0 && <p className="num mt-3 text-center text-[13px] text-ink-3">{copiedBy(post.copies)} this</p>}
        </section>
      </div>
    </div>
  );
}
