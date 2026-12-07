"use client";

import Image from "next/image";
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
import { PriceChart, trendColor } from "./chart";
import { indexSubject, ShareDialog } from "./share-card";
import { PortfolioSkeleton } from "./skeletons";
import { Delta, EmptyIcons, EmptyState, IndexMark, PRIMARY_PILL } from "./ui";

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
  const [tab, setTab] = useState<"overview" | "transactions">("overview");
  const [sharing, setSharing] = useState<string | null>(null);
  const [open, setOpen] = useState({ list: true, cash: true, indexes: true, movers: true });

  // Vault shares on Base Sepolia, held by the wallets linked to this account or by its Stockmix wallet.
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

  if (error) return <p role="alert" className="px-5 pt-6 text-down">{error}</p>;
  if (!ready) return <PortfolioSkeleton />;
  if (!account) return <EmptyState icon={EmptyIcons.lock} title="Sign in to see your portfolio" body="Your balance, holdings and transactions are private to your account."
    action={<SignInLink next="/portfolio" className={PRIMARY_PILL}>Sign in</SignInLink>} className="pt-20" />;

  const returns = cost > 0 ? invested - cost : 0;
  const pctOf = (value: number) => (total ? value / total : 0);

  return (
    <div className="grid min-h-[calc(100svh-60px)] grid-cols-[minmax(0,1fr)] lg:grid-cols-[280px_minmax(0,1fr)]">
      {/* Second panel: balances by portfolio, funding and buying power */}
      <aside className="order-last lg:order-none lg:border-r lg:border-line" aria-label="Balances">
        <div className="hidden p-2 lg:block">
          <a href="#overview" className="flex items-center gap-3 rounded-lg bg-tray px-3 py-2.5 text-[14px] font-semibold">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-paper text-ink"><PieIcon /></span>
            <span className="flex-1">Total balance</span>
            <span className="num">{usd(total)}</span>
          </a>
        </div>
        <div className="hidden border-t border-line px-2 py-2 lg:block">
          <button type="button" onClick={() => setOpen((o) => ({ ...o, list: !o.list }))} aria-expanded={open.list}
            className="flex w-full items-center justify-between px-3 py-2 text-[14px] font-semibold">
            Portfolios <Chevron up={open.list} />
          </button>
          {open.list && (
            <ul className="grid gap-0.5 pb-1">
              {positions.map(({ index, value, weights }) => (
                <li key={index.id}>
                  <Link href={`/i/${index.id}`} className="flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] hover:bg-tray/60">
                    <IndexMark weights={weights} hue={index.hue} size={24} />
                    <span className="min-w-0 flex-1 truncate font-medium">{index.name}</span>
                    <span className="num text-ink-2">{usd(value)}</span>
                  </Link>
                </li>
              ))}
              <li>
                <a href="#cash" className="flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] hover:bg-tray/60">
                  <Image src="/brand/usdc.svg" alt="" width={24} height={24} className="h-6 w-6" />
                  <span className="flex-1 font-medium">Cash</span>
                  <span className="num text-ink-2">{usd(usdc)}</span>
                </a>
              </li>
            </ul>
          )}
        </div>
        <div className="flex gap-3 border-line px-5 py-4 lg:border-t">
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold">Fund your wallet</p>
            <p className="mt-1 text-[13px] leading-snug text-ink-3">Add USDC on Base to your Stockmix wallet. No outside wallet needed.</p>
            <Link href="/transfer" className="mt-2 inline-block text-[13px] font-semibold text-brand hover:underline">Transfer USDC</Link>
          </div>
          <Image src="/brand/usdc.svg" alt="" width={44} height={44} className="h-11 w-11 shrink-0" />
        </div>
        <div className="border-t border-line px-5 py-4">
          <p className="text-[14px] font-semibold">Buying power</p>
          <p className="mt-1 text-[13px] leading-snug text-ink-3">What you can use to buy indexes right now.</p>
          <p className="num mt-3 flex items-baseline justify-between text-[14px] font-semibold">{usd(usdc)} <span className="text-[12px] font-normal text-ink-3">USDC</span></p>
        </div>
        {onchain.length > 0 && (
          <div className="border-t border-line px-5 py-4">
            <p className="text-[14px] font-semibold">On-chain vaults</p>
            <ul className="mt-2 grid gap-2">
              {onchain.map((holding) => (
                <li key={holding.indexId}>
                  <Link href={`/i/${holding.indexId}`} className="flex items-center justify-between gap-3 text-[13px] hover:text-ink">
                    <span className="min-w-0 truncate text-ink-2">{indexes.find((index) => index.id === holding.indexId)?.name ?? holding.indexId}</span>
                    <span className="num shrink-0 font-semibold">{usd(holding.value)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>

      {/* Main: balance, tabs, then a collapsible section per asset class */}
      <div id="overview" className="min-w-0">
        <section className="flex flex-wrap items-end justify-between gap-4 border-b border-line px-5 pb-4 pt-5" aria-label="Total balance">
          <div>
            <h1 className="text-[14px] font-semibold text-ink-2">Total balance</h1>
            <div className="num mt-0.5 text-[32px] font-semibold leading-tight tracking-[-0.02em]" aria-live="polite">{usd(shown)}</div>
            <div className="num mt-1 flex flex-wrap items-center gap-x-2 text-[13px] font-medium">
              {chart.length > 1 ? (
                <>
                  <span style={{ color }}>{change >= 0 ? "+" : "−"}{usd(Math.abs(change))} ({signedPct(chart[0] ? change / chart[0] : 0)})</span>
                  <span className="text-ink-3">{hover === null ? rangeLabel : agoLabel(chart.length - 1 - hover)}</span>
                </>
              ) : <span className="text-ink-3">Buy an index to start tracking performance</span>}
            </div>
          </div>
          {chart.length > 1 && (
            <div className="flex w-full items-end gap-3 sm:w-[420px]">
              <div className="min-w-0 flex-1">
                <PriceChart values={chart} hover={hover} onHover={setHover} height={84} fill={false} label={(i) => agoLabel(chart.length - 1 - i)} />
              </div>
              <div className="flex shrink-0 flex-col gap-1" role="group" aria-label="Chart range">
                {RANGES.map((r) => (
                  <button key={r.value} type="button" aria-pressed={r.value === range} onClick={() => { setHover(null); setRange(r.value); }}
                    className={`num rounded-md px-2 py-0.5 text-[12px] font-semibold ${r.value === range ? "bg-tray text-ink" : "text-ink-3 hover:text-ink"}`}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <div role="tablist" aria-label="Portfolio views" className="flex gap-6 border-b border-line px-5">
          {(["overview", "transactions"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`-mb-px border-b-2 py-3 text-[14px] font-semibold capitalize ${tab === t ? "border-brand text-ink" : "border-transparent text-ink-3 hover:text-ink"}`}>
              {t}
            </button>
          ))}
        </div>

        {tab === "overview" ? (
          <>
            <Section id="cash" title="Cash" value={usd(usdc)} open={open.cash} onToggle={() => setOpen((o) => ({ ...o, cash: !o.cash }))}
              action={<Link href="/transfer" className="rounded-full bg-tray px-4 py-1.5 text-[13px] font-semibold hover:bg-[#2b2e35]">Transfer</Link>}>
              <Table head={["Name", "Balance", "Available", "Allocation"]}>
                <tr className="hover:bg-tray/50">
                  <Cell><span className="flex items-center gap-2.5"><Image src="/brand/usdc.svg" alt="" width={22} height={22} className="h-[22px] w-[22px]" /><span className="font-semibold">USDC</span></span></Cell>
                  <Cell right>{usd(usdc)}</Cell>
                  <Cell right muted>{usd(usdc)}</Cell>
                  <Cell right>{pct(pctOf(usdc))}</Cell>
                </tr>
              </Table>
            </Section>

            <Section id="indexes" title="Indexes" value={usd(invested)} open={open.indexes} onToggle={() => setOpen((o) => ({ ...o, indexes: !o.indexes }))}
              note={returns !== 0 ? <span className={returns >= 0 ? "text-up" : "text-down"}>{returns >= 0 ? "+" : "−"}{usd(Math.abs(returns))}</span> : undefined}
              action={<Link href="/explore" className="rounded-full bg-tray px-4 py-1.5 text-[13px] font-semibold hover:bg-[#2b2e35]">Trade</Link>}>
              {positions.length ? (
                <Table head={["Name", "Units", "Value", "Return", "Allocation", ""]} hideOnPhone={[1, 3]}>
                  {positions.map(({ index, value, cost, nav, weights }) => (
                    <tr key={index.id} className="hover:bg-tray/50">
                      <Cell>
                        <Link href={`/i/${index.id}`} className="flex items-center gap-2.5">
                          <IndexMark weights={weights} hue={index.hue} size={22} />
                          <span className="truncate font-semibold">{index.name}</span>
                        </Link>
                      </Cell>
                      <Cell right muted phoneHidden>{held[index.id].tokens.toFixed(4)}</Cell>
                      <Cell right>{usd(value)}</Cell>
                      <Cell right phoneHidden>{cost > 0 ? <Delta value={value / cost - 1} /> : "—"}</Cell>
                      <Cell right>{pct(pctOf(value))}</Cell>
                      <td className="w-12 py-2 pr-4 text-right">
                        <button type="button" aria-label={`Share your ${index.name} position`} onClick={() => setSharing(index.id)}
                          className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-tray hover:text-ink">
                          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden><path d="M8 10V2.5M5 5.5l3-3 3 3M3 9v4h10V9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        </button>
                      </td>
                    </tr>
                  ))}
                </Table>
              ) : <EmptyState icon={EmptyIcons.pie} title="No indexes yet" body="Buy an index from Markets and it will show here with its value and share of your balance."
                  action={<Link href="/explore" className={PRIMARY_PILL}>Browse markets</Link>} className="pb-8 pt-4" />}
            </Section>

            {movers.length > 0 && (
              <Section id="movers" title="What moved it" value={rangeLabel} open={open.movers} onToggle={() => setOpen((o) => ({ ...o, movers: !o.movers }))}>
                <ul className="space-y-2.5 px-5 pb-5">
                  {movers.map((m) => {
                    const up = m.change >= 0;
                    const w = `${(Math.abs(m.change) / moverMax) * 100}%`;
                    return (
                      <li key={m.name} className="num grid grid-cols-[minmax(0,140px)_1fr_1fr_84px] items-center gap-2 text-[13px]">
                        <span className="truncate font-medium text-ink-2">{m.name}</span>
                        <span className="flex h-3 justify-end">{!up && <span className="h-full rounded-l-sm bg-down-line" style={{ width: w }} />}</span>
                        <span className="flex h-3 border-l border-line">{up && <span className="h-full rounded-r-sm bg-up-line" style={{ width: w }} />}</span>
                        <span className={`text-right font-semibold ${up ? "text-up" : "text-down"}`}>{up ? "+" : "−"}{usd(Math.abs(m.change))}</span>
                      </li>
                    );
                  })}
                </ul>
              </Section>
            )}
          </>
        ) : (
          <Transactions orders={orders} />
        )}
        {(() => {
          const p = positions.find((x) => x.index.id === sharing);
          if (!p) return null;
          return <ShareDialog onClose={() => setSharing(null)}
            subject={indexSubject(p.index, p.weights, account.handle, p.nav, held[p.index.id], { change: p.d30, from: p.nav })} />;
        })()}
      </div>
    </div>
  );
}

/** Orders as a Coinbase Advanced table: time, name, side, amount, fee. */
export function Transactions({ orders }: { orders: ReturnType<typeof useStore.getState>["orders"] }) {
  if (!orders.length) return <EmptyState icon={EmptyIcons.orders} title="No orders yet" body="Your buys and sells will appear here with the price, amount and any creator fee." className="py-16" />;
  return (
    <Table head={["Time", "Name", "Side", "Price", "Amount", "Fee"]} hideOnPhone={[0, 3, 5]}>
      {orders.map((order) => (
        <tr key={order.id} className="hover:bg-tray/50">
          <Cell muted phoneHidden>{new Date(order.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</Cell>
          <Cell><Link href={`/i/${order.indexId}`} className="font-semibold hover:underline">{order.indexName}</Link></Cell>
          <Cell><span className={order.side === "buy" ? "font-semibold text-up" : "font-semibold text-down"}>{order.side === "buy" ? "Buy" : "Sell"}</span></Cell>
          <Cell right phoneHidden>{usd(order.price)}</Cell>
          <Cell right>{usd(order.amount)}</Cell>
          <Cell right muted phoneHidden>{order.fee > 0 ? usd(order.fee) : "—"}</Cell>
        </tr>
      ))}
    </Table>
  );
}

function Section({ id, title, value, note, action, open, onToggle, children }: {
  id: string; title: string; value: string; note?: React.ReactNode; action?: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  return (
    <section id={id} className="border-b border-line" aria-labelledby={`${id}-title`}>
      <div className="flex items-center gap-3 px-5 py-4">
        <h2 id={`${id}-title`} className="num min-w-0 flex-1 truncate text-[16px] font-semibold">
          {title} <span className="ml-1 font-medium text-ink-2">{value}</span>{note && <span className="ml-2 text-[13px] font-medium">{note}</span>}
        </h2>
        {action}
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${title}`}
          className="grid h-8 w-8 place-items-center rounded-full bg-tray text-ink-2 hover:text-ink"><Chevron up={open} /></button>
      </div>
      {open && children}
    </section>
  );
}

function Table({ head, hideOnPhone = [], children }: { head: string[]; hideOnPhone?: number[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto pb-3">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-[12px] text-ink-3">
            {head.map((h, i) => (
              <th key={h} className={`px-5 py-2 font-medium ${i === 0 ? "text-left" : "text-right"} ${hideOnPhone.includes(i) ? "hidden sm:table-cell" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="num">{children}</tbody>
      </table>
    </div>
  );
}

function Cell({ children, right, muted, phoneHidden }: { children: React.ReactNode; right?: boolean; muted?: boolean; phoneHidden?: boolean }) {
  return <td className={`px-5 py-2.5 ${right ? "text-right" : ""} ${muted ? "text-ink-3" : ""} ${phoneHidden ? "hidden sm:table-cell" : ""}`}>{children}</td>;
}

function Chevron({ up }: { up: boolean }) {
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden style={{ transform: up ? "rotate(180deg)" : undefined }}><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

const glyph = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
function PieIcon() { return <svg {...glyph}><path d="M21 12a9 9 0 1 1-9-9v9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" /></svg>; }

const RANGES = [
  { value: 7, label: "1W", long: "Past week" },
  { value: 30, label: "1M", long: "Past month" },
  { value: 90, label: "3M", long: "Past 3 months" },
];

const agoLabel = (days: number) => (days === 0 ? "Today" : days === 1 ? "1 day ago" : `${days} days ago`);
