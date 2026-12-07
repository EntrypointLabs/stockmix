"use client";

import Link from "next/link";
import { useState } from "react";
import { compactUsd, usd } from "@/lib/format";
import type { Index } from "@/lib/index-model";
import { useMarket } from "@/lib/market";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { profileSubject, ShareButton, ShareDialog } from "./share-card";
import { Delta, EmptyIcons, EmptyState, IndexMark, PRIMARY_PILL } from "./ui";

/** A creator's public page: every index they've published, with the same redaction as Explore. */
export function CreatorProfile({ handle, stocks, initialIndexes }: { handle: string; stocks: Stock[]; initialIndexes: Index[] }) {
  const [sharing, setSharing] = useState(false);
  const deskIndexes = useStore((state) => state.ready && !state.error ? state.indexes : undefined);
  const { stats } = useMarket(stocks);
  const rows = (deskIndexes ?? initialIndexes)
    .filter((index) => index.creator.toLowerCase() === handle.toLowerCase())
    .map((index) => ({ index, ...stats(index) }))
    .sort((a, b) => b.index.holders - a.index.holders || b.assets - a.assets);
  const name = rows[0]?.index.creator ?? handle;
  const holders = rows.reduce((total, row) => total + row.index.holders, 0);
  const assets = rows.reduce((total, row) => total + row.assets, 0);

  return (
    <section className="pt-8 sm:pt-12">
      <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-2 text-[13px] text-ink-3">
        <Link href="/explore" className="hover:text-ink">Markets</Link><span aria-hidden>›</span><span className="text-ink">@{name}</span>
      </nav>
      <div className="flex items-start justify-between gap-4">
        <h1 className="min-w-0 break-words text-[40px] font-bold leading-[1.05] tracking-[-0.035em]">@{name}</h1>
        <ShareButton onClick={() => setSharing(true)} />
      </div>
      {sharing && <ShareDialog onClose={() => setSharing(false)}
        subject={profileSubject(name, null, [["Indexes", String(rows.length)], ["Holders", holders.toLocaleString()], ["Assets", compactUsd(assets)]])} />}
      <dl className="mt-6 grid grid-cols-3 gap-2 rounded-2xl border border-line p-4 sm:gap-6 sm:p-6">
        {[["Indexes", String(rows.length)], ["Holders", holders.toLocaleString()], ["Assets", compactUsd(assets)]].map(([label, value]) => (
          <div key={label}><dt className="text-[13px] text-ink-3">{label}</dt><dd className="num mt-1 text-2xl font-semibold">{value}</dd></div>
        ))}
      </dl>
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
      ) : (
        <EmptyState icon={EmptyIcons.chart} title="No published indexes" body={`@${handle} hasn’t published an index yet.`}
          action={<Link href="/explore" className={PRIMARY_PILL}>Browse markets</Link>} className="mt-6 rounded-2xl border border-line" />
      )}
    </section>
  );
}
