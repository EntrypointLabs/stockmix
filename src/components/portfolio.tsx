"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { readHoldings } from "@/lib/chain";
import { pct, signedPct, usd } from "@/lib/format";
import { historyLabel } from "@/lib/history";
import { useMarket } from "@/lib/market";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./auth-shell";
import { useEmbeddedWallet } from "./embedded-wallet";
import { PriceChart, Spark, trendColor } from "./chart";
import { Delta, IndexMark, sliceColor, Tray } from "./ui";

export function Portfolio({ stocks }: { stocks: Stock[] }) {
  const ready = useStore((s) => s.ready);
  const account = useStore((s) => s.account);
  const orders = useStore((s) => s.orders);
  const error = useStore((s) => s.error);
  const usdc = useStore((s) => s.usdc);
  const held = useStore((s) => s.held);
  const indexes = useStore((s) => s.indexes);
  const { stats } = useMarket(stocks);
  const [range, setRange] = useState(30);
  const [hover, setHover] = useState<number | null>(null);

  // Vault shares on Base Sepolia, held by the wallets linked to this account or by its Mandate wallet.
  const linked = useStore((s) => s.wallets);
  const embedded = useEmbeddedWallet();
  const wallets = [...new Set([...linked, ...(embedded?.address ? [embedded.address.toLowerCase() as Address] : [])])];
  const walletKey = wallets.join(",");
  const indexKey = indexes.map((index) => index.id).join(",");
  const [onchain, setOnchain] = useState<Awaited<ReturnType<typeof readHoldings>>>([]);
  useEffect(() => {
    if (!walletKey) return;
    let live = true;
    readHoldings(indexKey.split(","), walletKey.split(",") as Address[]).then((found) => { if (live) setOnchain(found); }, () => {});
    return () => { live = false; };
  }, [walletKey, indexKey]);

  const positions = indexes
    .filter((i) => held[i.id]?.tokens)
    .map((index) => {
      const st = stats(index);
      const h = held[index.id];
      return { index, ...st, value: h.tokens * st.nav, cost: h.cost };
    });
  const holdings = (positions[0]?.series ?? []).map((_, i) =>
    positions.reduce((total, position) => total + position.series[i] * held[position.index.id].tokens, 0),
  ).slice(-(range + 1));
  // Cash is held flat, so the line is today's account with its current holdings carried back over the range.
  const chart = holdings.map((value) => value + usdc);
  const invested = positions.reduce((a, p) => a + p.value, 0);
  const cost = positions.reduce((a, p) => a + p.cost, 0);
  const total = invested + usdc;
  const shown = chart.length > 1 ? chart[hover ?? chart.length - 1] : total;
  const change = chart.length > 1 ? shown - chart[0] : 0;
  const rangeLabel = RANGES.find((r) => r.value === range)?.long ?? "";
  const movers = positions.map((p) => {
    const series = p.series.slice(-(range + 1));
    return { name: p.index.name, change: series.length > 1 ? (series[series.length - 1] - series[0]) * held[p.index.id].tokens : 0 };
  }).sort((a, b) => b.change - a.change);
  const moverMax = Math.max(1e-9, ...movers.map((m) => Math.abs(m.change)));
  const color = chart.length > 1 ? trendColor(chart.slice(0, (hover ?? chart.length - 1) + 1)) : undefined;

  if (!ready || error) return <p role="status" className="pt-10">{error || "Loading portfolio…"}</p>;
  if (!account) return <section className="pt-10">
    <h1 className="text-3xl font-semibold">Portfolio</h1>
    <p className="my-3 text-sm text-ink-2">Sign in to see your positions, buying power, and order history.</p>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <SignInLink next="/portfolio" className="inline-flex rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-paper">Sign in to view portfolio</SignInLink>
      <Link href="/explore" className="text-sm font-semibold underline underline-offset-4">Browse indexes first</Link>
    </div>
  </section>;

  return (
    <div className="grid gap-x-12 pt-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 lg:col-start-1 lg:row-start-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-[14px] font-medium text-ink-3">Portfolio value</h1>
          <Link href="/account" className="text-[13px] font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">Account</Link>
        </div>
        <div className="num mt-1 text-[40px] font-semibold leading-none tracking-[-0.025em] sm:text-[44px]" aria-live="polite">{usd(shown)}</div>
        <div className="num mt-2.5 flex flex-wrap items-center gap-x-2 text-[14px] font-medium">
          {chart.length > 1 ? (
            <>
              <span style={{ color }}>{change >= 0 ? "+" : "−"}{usd(Math.abs(change))} ({signedPct(chart[0] ? change / chart[0] : 0)})</span>
              <span className="text-ink-3">{hover === null ? rangeLabel : agoLabel(chart.length - 1 - hover)}</span>
            </>
          ) : cost > 0 ? (
            <><Delta value={invested / cost - 1} /><span className="text-ink-3">All time</span></>
          ) : (
            <span className="text-ink-3">Buy an index to start tracking performance</span>
          )}
        </div>

        {chart.length > 1 && (
          <section className="mt-10" aria-label="Portfolio performance">
            <PriceChart values={chart} hover={hover} onHover={setHover} height={260} fill={false} label={(i) => agoLabel(chart.length - 1 - i)} />
            <div className="mt-4 flex items-end justify-between gap-4 border-b border-line">
              <div className="flex gap-1" role="group" aria-label="Chart range">
                {RANGES.map((r) => {
                  const on = r.value === range;
                  return (
                    <button key={r.value} type="button" aria-pressed={on}
                      onClick={() => { setHover(null); setRange(r.value); }}
                      className={`num -mb-px border-b-2 px-2.5 pb-3 pt-1 text-[13px] font-semibold transition-colors ${on ? "" : "border-transparent text-ink-3 hover:text-ink"}`}
                      style={on ? { color, borderColor: color } : undefined}>
                      {r.label}
                    </button>
                  );
                })}
              </div>
              <span className="hidden pb-3 text-[12px] text-ink-3 sm:block">{historyLabel()} history of current holdings</span>
            </div>
            <p className="mt-2 text-[12px] text-ink-3 sm:hidden">{historyLabel()} history of current holdings</p>
          </section>
        )}

        <details className="group mt-6 border-b border-line">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
            Buying power
            <span className="num flex items-center gap-2">
              {usd(usdc)}
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className="text-ink-3 transition-transform group-open:rotate-180">
                <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </summary>
          <dl className="num grid max-w-sm grid-cols-[1fr_auto] gap-y-2 pb-5 text-[14px]">
            <dt className="text-ink-2">Cash</dt><dd className="text-right">{usd(usdc)}</dd>
            <dt className="text-ink-2">In indexes</dt><dd className="text-right">{usd(invested)}</dd>
            <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{usd(total)}</dd>
          </dl>
        </details>
        {positions.length > 0 && (
          <section className="mt-8" aria-labelledby="allocation-heading">
            <h2 id="allocation-heading" className="text-[15px] font-semibold">Allocation</h2>
            <div className="mt-3 flex h-3 w-full gap-[2px] overflow-hidden rounded-full" role="img"
              aria-label={[...positions.map((p) => `${p.index.name} ${pct(p.value / total)}`), `Cash ${pct(usdc / total)}`].join(", ")}>
              {positions.map((p) => <span key={p.index.id} style={{ flexGrow: p.value, flexBasis: 0, background: sliceColor(p.index.hue, 1, 4) }} />)}
              {usdc > 0 && <span className="bg-ink/15" style={{ flexGrow: usdc, flexBasis: 0 }} />}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
              {positions.map((p) => (
                <li key={p.index.id} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: sliceColor(p.index.hue, 1, 4) }} />
                  <span className="font-medium">{p.index.name}</span><span className="num text-ink-3">{pct(p.value / total)}</span>
                </li>
              ))}
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-ink/15" /><span className="font-medium">Cash</span><span className="num text-ink-3">{pct(usdc / total)}</span></li>
            </ul>
          </section>
        )}

        {movers.length > 0 && (
          <section className="mt-8" aria-labelledby="movers-heading">
            <h2 id="movers-heading" className="text-[15px] font-semibold">What moved it · {rangeLabel.toLowerCase()}</h2>
            <ul className="mt-3 space-y-2">
              {movers.map((m) => {
                const up = m.change >= 0;
                const w = `${(Math.abs(m.change) / moverMax) * 100}%`;
                return (
                  <li key={m.name} className="num grid grid-cols-[minmax(0,140px)_1fr_1fr_80px] items-center gap-2 text-[13px]">
                    <span className="truncate font-semibold">{m.name}</span>
                    <span className="flex h-3.5 justify-end">{!up && <span className="h-full rounded-l-sm bg-down-line" style={{ width: w }} />}</span>
                    <span className="flex h-3.5 border-l border-line">{up && <span className="h-full rounded-r-sm bg-up-line" style={{ width: w }} />}</span>
                    <span className={`text-right font-semibold ${up ? "text-up" : "text-down"}`}>{up ? "+" : "−"}{usd(Math.abs(m.change))}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <aside className="mt-10 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0" aria-label="Your holdings">
        <div className="lg:sticky lg:top-6">
          <Tray label="Indexes" aside={positions.length ? `${positions.length} held` : undefined}>
            {positions.length ? (
              <ul className="divide-y divide-line">
                {positions.map(({ index, value, cost, series, weights }) => (
                  <li key={index.id}>
                    <Link href={`/i/${index.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-tray/70">
                      <IndexMark weights={weights} hue={index.hue} size={28} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-semibold">{index.name}</div>
                        <div className="num text-[12px] text-ink-3">{held[index.id].tokens.toFixed(4)} units</div>
                      </div>
                      <Spark values={series.slice(-range)} className="h-7 w-[60px] shrink-0" />
                      <div className="w-[84px] shrink-0 text-right">
                        <div className="num text-[14px] font-semibold">{usd(value)}</div>
                        <Delta value={value / cost - 1} className="text-[12px]" />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-4 py-5 text-[14px] text-ink-2">
                <p>You don&apos;t hold an index yet.</p>
                <Link href="/explore" className="mt-3 inline-flex rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-paper">Explore indexes</Link>
              </div>
            )}
          </Tray>

          {onchain.length > 0 && (
            <Tray label="On-chain" aside="Base Sepolia testnet" className="mt-4">
              <ul className="divide-y divide-line">
                {onchain.map((holding) => (
                  <li key={holding.indexId}>
                    <Link href={`/i/${holding.indexId}`} className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-tray/70">
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-semibold">{indexes.find((index) => index.id === holding.indexId)?.name ?? holding.indexId}</span>
                        <span className="num block text-[12px] text-ink-3">{holding.shares.toFixed(4)} shares</span>
                      </span>
                      <span className="num shrink-0 text-[14px] font-semibold">{usd(holding.value)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Tray>
          )}
        </div>
      </aside>

      <section className="mt-10 min-w-0 lg:col-start-1 lg:row-start-2" aria-labelledby="history-heading">
        <h2 id="history-heading" className="text-[20px] font-semibold tracking-[-0.01em]">History</h2>
        {orders.length ? (
          <ul className="mt-2 divide-y divide-line border-b border-line">
            {orders.map((order) => (
              <li key={order.id}>
                <Link href={`/i/${order.indexId}`} className="flex items-center justify-between gap-4 py-4 hover:bg-tray/40">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{order.indexName}</span>
                    <span className="num block text-[13px] text-ink-3">
                      {order.side === "buy" ? "Buy" : "Sell"} · {order.units.toFixed(4)} units at {usd(order.price)} · {new Date(order.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="num block text-[15px] font-semibold">{order.side === "buy" ? "−" : "+"}{usd(order.amount + order.fee)}</span>
                    {order.fee > 0 && <span className="num block text-[12px] text-ink-3">Includes {usd(order.fee)} creator fee</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-ink-2">Your filled buy and sell orders will appear here.</p>}
      </section>
    </div>
  );
}

const RANGES = [
  { value: 7, label: "1W", long: "Past week" },
  { value: 30, label: "1M", long: "Past month" },
  { value: 90, label: "3M", long: "Past 3 months" },
];

const agoLabel = (days: number) => (days === 0 ? "Today" : days === 1 ? "1 day ago" : `${days} days ago`);
