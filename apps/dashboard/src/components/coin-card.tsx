"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { coinUrl, type CoinStats } from "@/lib/basestonk";
import { compactUsd, usd } from "@/lib/format";
import type { Index } from "@/lib/index-model";
import { Delta, EmptyIcons, EmptyState, PRIMARY_PILL, Skeleton, Tray } from "./ui";

type Reply = { stats: CoinStats | null; unavailable?: boolean };

/** Small prices need more digits than cents: a coin opening at a $5,000 cap trades near $0.000005. */
const coinPrice = (value: number) => value >= 1 ? usd(value)
  : `$${value.toLocaleString("en-US", { maximumSignificantDigits: 4, maximumFractionDigits: 12 })}`;

/**
 * The index's coin on BaseStonk: its price, market cap, holders and what the creator has earned from trades.
 * Readers see it only once a coin exists; the creator sees an invitation to launch one.
 */
export function CoinCard({ index, mine }: { index: Index; mine: boolean }) {
  const coin = index.coin;
  const [reply, setReply] = useState<Reply | null>(null);
  useEffect(() => {
    if (!coin) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      const next: Reply = document.hidden ? { stats: null, unavailable: true }
        : await fetch(`/api/coin?indexId=${encodeURIComponent(index.id)}`).then((response) => response.json() as Promise<Reply>).catch((): Reply => ({ stats: null, unavailable: true }));
      if (!live) return;
      // A hidden tab skips the request, and a failed one keeps the figures already on screen.
      if (!document.hidden) setReply((current) => !next.stats && current?.stats ? current : next);
      timer = setTimeout(() => void load(), next.stats ? 30_000 : 8_000);
    }
    void load();
    return () => { live = false; clearTimeout(timer); };
  }, [coin, index.id]);

  if (!coin) {
    if (!mine) return null;
    return (
      <Tray label="Index coin" aside="BaseStonk">
        <EmptyState icon={EmptyIcons.coin} title="No coin yet" className="py-7"
          body="Launch a coin for this index on Base. It pays its holders dividends in the index’s stocks."
          action={<Link href="/creator" className={PRIMARY_PILL}>Launch a coin</Link>} />
      </Tray>
    );
  }

  const stats = reply?.stats;
  return (
    <div id="coin" className="scroll-mt-20">
      <Tray label={`$${coin.symbol}`} aside="Index coin on Base">
        <div className="px-4 py-4 text-[14px] sm:px-5">
          {!reply ? <CoinSkeleton /> : stats ? (
            <>
              <p className="flex flex-wrap items-baseline gap-x-2.5">
                <span className="num text-[26px] font-semibold tracking-[-0.01em]">{coinPrice(stats.priceUsd)}</span>
                <Delta value={stats.change24hPct / 100} className="text-[13px]" /><span className="text-[12.5px] text-ink-3">24h</span>
              </p>
              <dl className="num mt-3 grid grid-cols-2 gap-y-2">
                <dt className="text-ink-3">Market cap</dt><dd className="text-right font-medium">{compactUsd(stats.marketCapUsd)}</dd>
                <dt className="text-ink-3">Holders</dt><dd className="text-right font-medium">{stats.holders.toLocaleString("en-US")}</dd>
                <dt className="text-ink-3">Creator fees earned</dt><dd className="text-right font-medium">{stats.creatorFeesUsd === null ? "—" : usd(stats.creatorFeesUsd)}</dd>
              </dl>
            </>
          ) : (
            <p className="text-ink-2">{reply.unavailable ? "BaseStonk’s figures aren’t loading right now." : "BaseStonk is still indexing this coin. Its price and holders appear here in a minute."}</p>
          )}
          <a href={coinUrl(coin.address)} target="_blank" rel="noreferrer" className="mt-4 flex h-11 items-center justify-center rounded-full bg-tray text-[14px] font-semibold transition-colors hover:bg-tray-hover">
            Trade on BaseStonk
          </a>
        </div>
      </Tray>
    </div>
  );
}

function CoinSkeleton() {
  return (
    <div role="status" aria-label="Loading the coin">
      <Skeleton className="h-8 w-40" />
      <div className="mt-4 grid gap-3">
        {[0, 1, 2].map((row) => <div key={row} className="flex justify-between"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-3.5 w-16" /></div>)}
      </div>
    </div>
  );
}
