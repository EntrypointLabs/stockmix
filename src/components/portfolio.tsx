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

  if (!ready || error) return <p role="status" className="pt-4">{error || "Loading portfolio…"}</p>;
  if (!account) return <section className="max-w-md pt-4">
    <p className="text-[15px] text-ink-2">Sign in to see your balance, holdings and transactions.</p>
    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SignInLink next="/portfolio" className="inline-flex rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white">Sign in</SignInLink>
      <Link href="/explore" className="text-sm font-semibold text-brand hover:underline">Browse indexes</Link>
    </div>
  </section>;

  const allocation = [...positions.map((p) => ({ id: p.index.id, name: p.index.name, value: p.value, color: sliceColor(p.index.hue, 1, 4) })),
    { id: "cash", name: "Cash", value: usdc, color: "var(--line)" }];
  const returns = cost > 0 ? invested - cost : 0;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-6">
        {/* Balance and chart */}
        <section className="rounded-2xl border border-line bg-panel p-6" aria-label="Balance">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-[13px] font-medium text-ink-3">Your balance</h2>
              <div className="num mt-1 text-[40px] font-bold leading-none tracking-[-0.03em]" aria-live="polite">{usd(shown)}</div>
              <div className="num mt-2 flex flex-wrap items-center gap-x-2 text-[14px] font-semibold">
                {chart.length > 1 ? (
                  <>
                    <span style={{ color }}>{change >= 0 ? "▲" : "▼"} {usd(Math.abs(change))} ({signedPct(chart[0] ? change / chart[0] : 0)})</span>
                    <span className="font-medium text-ink-3">{hover === null ? rangeLabel : agoLabel(chart.length - 1 - hover)}</span>
                  </>
                ) : <span className="font-medium text-ink-3">Buy an index to start tracking performance</span>}
              </div>
            </div>
            {chart.length > 1 && (
              <div className="flex gap-1 rounded-full bg-tray p-1" role="group" aria-label="Chart range">
                {RANGES.map((r) => (
                  <button key={r.value} type="button" aria-pressed={r.value === range} onClick={() => { setHover(null); setRange(r.value); }}
                    className={`num rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${r.value === range ? "bg-panel text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "text-ink-3 hover:text-ink"}`}>
                    {r.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {chart.length > 1 && (
            <div className="mt-6">
              <PriceChart values={chart} hover={hover} onHover={setHover} height={240} label={(i) => agoLabel(chart.length - 1 - i)} />
              <p className="mt-2 text-[12px] text-ink-3">{historyLabel()} history of current holdings</p>
            </div>
          )}
          <div className="mt-5 grid border-t border-line sm:grid-cols-2">
            <Summary icon={<PieIcon />} label="Indexes" value={usd(invested)} note={cost > 0 ? <Delta value={invested / cost - 1} /> : "None yet"} href="#assets" />
            <Summary icon={<CashIcon />} label="Cash" value={usd(usdc)} note="Ready to invest" href="/explore" />
          </div>
        </section>

        {/* Assets table */}
        <section id="assets" className="rounded-2xl border border-line bg-panel" aria-labelledby="assets-heading">
          <div className="flex items-center justify-between px-6 pb-2 pt-5">
            <h2 id="assets-heading" className="text-[17px] font-semibold">My assets</h2>
            {returns !== 0 && <span className="num text-[13px] text-ink-3">Total return <span className={returns >= 0 ? "font-semibold text-up" : "font-semibold text-down"}>{returns >= 0 ? "+" : "−"}{usd(Math.abs(returns))}</span></span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead>
                <tr className="text-left text-[12px] font-medium text-ink-3">
                  <th className="px-4 py-2 sm:px-6 font-medium">Name</th>
                  <th className="px-3 py-2 text-right font-medium">Balance</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Price</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">30D</th>
                  <th className="px-4 py-2 sm:px-6 text-right font-medium">Allocation</th>
                </tr>
              </thead>
              <tbody className="num">
                {positions.map(({ index, value, nav, d30, weights }) => (
                  <tr key={index.id} className="border-t border-line hover:bg-tray/60">
                    <td className="px-4 py-3.5 sm:px-6">
                      <Link href={`/i/${index.id}`} className="flex items-center gap-3">
                        <IndexMark weights={weights} hue={index.hue} size={32} />
                        <span className="min-w-0"><span className="block truncate font-semibold">{index.name}</span>
                          <span className="block text-[12px] text-ink-3">{held[index.id].tokens.toFixed(4)} units</span></span>
                      </Link>
                    </td>
                    <td className="px-3 py-3.5 text-right font-semibold">{usd(value)}</td>
                    <td className="hidden px-3 py-3.5 text-right sm:table-cell">{usd(nav)}</td>
                    <td className="hidden px-3 py-3.5 text-right sm:table-cell"><Delta value={d30} /></td>
                    <td className="px-4 py-3.5 sm:px-6"><AllocationCell share={total ? value / total : 0} color={sliceColor(index.hue, 1, 4)} /></td>
                  </tr>
                ))}
                <tr className="border-t border-line">
                  <td className="px-4 py-3.5 sm:px-6"><span className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-full bg-tray text-ink-2"><CashIcon /></span><span className="font-semibold">Cash</span></span></td>
                  <td className="px-3 py-3.5 text-right font-semibold">{usd(usdc)}</td>
                  <td className="hidden px-3 py-3.5 text-right text-ink-3 sm:table-cell">$1.00</td>
                  <td className="hidden px-3 py-3.5 text-right text-ink-3 sm:table-cell">—</td>
                  <td className="px-4 py-3.5 sm:px-6"><AllocationCell share={total ? usdc / total : 0} color="var(--ink-3)" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          {!positions.length && <p className="border-t border-line px-6 py-4 text-[14px] text-ink-2">You don&apos;t hold an index yet. <Link href="/explore" className="font-semibold text-brand hover:underline">Explore indexes</Link></p>}
        </section>

        {movers.length > 0 && (
          <section className="rounded-2xl border border-line bg-panel p-6" aria-labelledby="movers-heading">
            <h2 id="movers-heading" className="text-[17px] font-semibold">What moved it <span className="font-medium text-ink-3">· {rangeLabel.toLowerCase()}</span></h2>
            <ul className="mt-4 space-y-2.5">
              {movers.map((m) => {
                const up = m.change >= 0;
                const w = `${(Math.abs(m.change) / moverMax) * 100}%`;
                return (
                  <li key={m.name} className="num grid grid-cols-[minmax(0,140px)_1fr_1fr_84px] items-center gap-2 text-[13px]">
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

        {/* Transactions */}
        <section className="rounded-2xl border border-line bg-panel" aria-labelledby="history-heading">
          <h2 id="history-heading" className="px-6 pb-2 pt-5 text-[17px] font-semibold">Transactions</h2>
          {orders.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {orders.map((order) => (
                <li key={order.id}>
                  <Link href={`/i/${order.indexId}`} className="flex items-center gap-3 px-4 py-3.5 sm:px-6 hover:bg-tray/60">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${order.side === "buy" ? "bg-brand-wash text-brand" : "bg-tray text-ink-2"}`}>
                      {order.side === "buy" ? <ArrowIcon down /> : <ArrowIcon />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold">{order.side === "buy" ? "Bought" : "Sold"} {order.indexName}</span>
                      <span className="num block text-[12px] text-ink-3">{new Date(order.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · {order.units.toFixed(4)} units at {usd(order.price)}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="num block text-[14px] font-semibold">{order.side === "buy" ? "−" : "+"}{usd(order.amount + order.fee)}</span>
                      {order.fee > 0 && <span className="num block text-[12px] text-ink-3">{usd(order.fee)} creator fee</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="border-t border-line px-6 py-4 text-sm text-ink-2">Your buys and sells will appear here.</p>}
        </section>
      </div>

      {/* Right rail */}
      <aside className="grid grid-cols-[minmax(0,1fr)] content-start gap-6 lg:sticky lg:top-[88px] lg:self-start" aria-label="Buying power and actions">
        <section className="rounded-2xl border border-line bg-panel p-6">
          <h2 className="text-[13px] font-medium text-ink-3">Buying power</h2>
          <div className="num mt-1 text-[28px] font-bold tracking-[-0.02em]">{usd(usdc)}</div>
          <div className="mt-5 flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-tray" role="img"
            aria-label={allocation.map((a) => `${a.name} ${pct(total ? a.value / total : 0)}`).join(", ")}>
            {allocation.filter((a) => a.value > 0).map((a) => <span key={a.id} style={{ flexGrow: a.value, flexBasis: 0, background: a.color }} />)}
          </div>
          <ul className="mt-4 grid gap-2 text-[13px]">
            {allocation.map((a) => (
              <li key={a.id} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: a.color }} />
                <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
                <span className="num text-ink-3">{pct(total ? a.value / total : 0)}</span>
              </li>
            ))}
          </ul>
          <Link href="/explore" className="mt-6 flex h-11 items-center justify-center rounded-full bg-brand text-[14px] font-semibold text-white hover:bg-brand-deep">Buy an index</Link>
        </section>

        <nav aria-label="Quick actions" className="rounded-2xl border border-line bg-panel py-2">
          <Action href="/explore" icon={<SearchIcon />} label="Find an index" note="Browse every index and its returns" />
          <Action href="/create" icon={<PlusIcon />} label="Build your own" note="Earn a fee when others buy it" />
          <Action href="/profile" icon={<UserIcon />} label="Profile" note={`@${account.handle}`} />
        </nav>

        {onchain.length > 0 && (
          <Tray label="On-chain" aside="Base Sepolia testnet">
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
      </aside>
    </div>
  );
}

function Summary({ icon, label, value, note, href }: { icon: React.ReactNode; label: string; value: string; note: React.ReactNode; href: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 py-4 pr-4 hover:bg-tray/50 sm:[&:last-child]:border-l sm:[&:last-child]:border-line sm:[&:last-child]:pl-5">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-tray text-ink-2">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-ink-3">{label}</span>
        <span className="num block text-[16px] font-semibold">{value}</span>
      </span>
      <span className="num text-right text-[13px] text-ink-3">{note}</span>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="text-ink-3"><path d="m6 3.5 4.5 4.5L6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </Link>
  );
}

function AllocationCell({ share, color }: { share: number; color: string }) {
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="num w-12 text-right">{pct(share)}</span>
      <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-tray sm:block"><span className="block h-full rounded-full" style={{ width: `${share * 100}%`, background: color }} /></span>
    </span>
  );
}

function Action({ href, icon, label, note }: { href: string; icon: React.ReactNode; label: string; note: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 px-5 py-3 hover:bg-tray/60">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-wash text-brand">{icon}</span>
      <span className="min-w-0"><span className="block text-[14px] font-semibold">{label}</span><span className="block truncate text-[12px] text-ink-3">{note}</span></span>
    </Link>
  );
}

const glyph = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
function PieIcon() { return <svg {...glyph}><path d="M21 12a9 9 0 1 1-9-9v9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" /></svg>; }
function CashIcon() { return <svg {...glyph}><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /></svg>; }
function SearchIcon() { return <svg {...glyph}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>; }
function PlusIcon() { return <svg {...glyph}><path d="M12 5v14M5 12h14" /></svg>; }
function UserIcon() { return <svg {...glyph}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>; }
function ArrowIcon({ down }: { down?: boolean }) { return <svg {...glyph} style={{ transform: down ? "rotate(180deg)" : undefined }}><path d="M12 19V5M6 11l6-6 6 6" /></svg>; }

const RANGES = [
  { value: 7, label: "1W", long: "Past week" },
  { value: 30, label: "1M", long: "Past month" },
  { value: 90, label: "3M", long: "Past 3 months" },
];

const agoLabel = (days: number) => (days === 0 ? "Today" : days === 1 ? "1 day ago" : `${days} days ago`);
