"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { readHoldings } from "@/lib/chain";
import { usd } from "@/lib/format";
import { historyLabel } from "@/lib/history";
import { useMarket } from "@/lib/market";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./account-form";
import { useEmbeddedWallet } from "./embedded-wallet";
import { PriceChart, Spark } from "./chart";
import { Delta, IndexMark, Pills, Tray } from "./ui";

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
  const chart = (positions[0]?.series ?? []).map((_, i) =>
    positions.reduce((total, position) => total + position.series[i] * held[position.index.id].tokens, 0),
  ).slice(-range);
  const chartValue = chart[hover ?? chart.length - 1];
  const invested = positions.reduce((a, p) => a + p.value, 0);
  const cost = positions.reduce((a, p) => a + p.cost, 0);

  if (!ready || error) return <p role="status" className="pt-10">{error || "Loading portfolio…"}</p>;
  if (!account) return <section className="pt-10">
    <h1 className="text-3xl font-semibold">Portfolio</h1>
    <p className="my-3 text-sm text-ink-2">Sign in to see your positions, buying power, and order history.</p>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <SignInLink next="/portfolio" className="inline-flex rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-white">Sign in to view portfolio</SignInLink>
      <Link href="/explore" className="text-sm font-semibold underline underline-offset-4">Browse indexes first</Link>
    </div>
  </section>;

  return (
    <div className="pt-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[14px] font-medium text-ink-3">Portfolio value · @{account.handle}</h1>
        <Link href="/account" className="text-sm font-medium underline-offset-4 hover:underline">Account</Link>
      </div>
      <div className="num mt-1 text-[36px] font-semibold leading-none tracking-[-0.02em]">{usd(invested + usdc)}</div>
      <div className="mt-2 flex items-center gap-2 text-[13px]">
        {cost > 0 && <Delta value={invested / cost - 1} className="font-medium" />}
        <span className="text-ink-3">
          {usd(invested)} in positions · {usd(usdc)} buying power
        </span>
      </div>

      {onchain.length > 0 && (
        <section className="mt-6 max-w-3xl" aria-label="On-chain holdings">
          <Tray label="On-chain holdings" aside="Base Sepolia testnet">
            <ul className="divide-y divide-line">
              {onchain.map((holding) => (
                <li key={holding.indexId}>
                  <Link href={`/i/${holding.indexId}`} className="flex items-center justify-between gap-4 px-4 py-3.5 text-[15px] hover:bg-tray/70 sm:px-5">
                    <span className="min-w-0 truncate font-medium">{indexes.find((index) => index.id === holding.indexId)?.name ?? holding.indexId}</span>
                    <span className="num shrink-0 text-right"><span className="font-semibold">{usd(holding.value)}</span> <span className="text-ink-3">· {holding.shares.toFixed(4)} shares</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          </Tray>
        </section>
      )}

      {chart.length > 1 && (
        <section className="mt-6 max-w-3xl" aria-label="Position performance">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <p className="font-medium">Current holdings · {historyLabel().toLowerCase()} history</p>
            <span className="num text-ink-2">{hover === null ? "Latest" : `${chart.length - 1 - hover} days ago`} · {usd(chartValue)}</span>
          </div>
          <PriceChart values={chart} hover={hover} onHover={setHover} height={190} />
          <div className="mt-3">
            <Pills options={[{ value: 7, label: "1W" }, { value: 30, label: "1M" }, { value: 90, label: "3M" }]}
              value={range} onChange={(value) => { setHover(null); setRange(value); }} />
          </div>
        </section>
      )}

      <h2 className="mb-3 mt-10 text-[20px] font-semibold tracking-[-0.01em]">Indexes you hold</h2>
      {positions.length ? (
        <Tray>
          <ul>
            {positions.map(({ index, value, cost, series, weights }) => (
              <li key={index.id} className="border-b border-line last:border-0">
                <Link href={`/i/${index.id}`} className="flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-tray/70">
                  <IndexMark weights={weights} hue={index.hue} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-medium">{index.name}</div>
                    <div className="text-[13px] text-ink-3">{held[index.id].tokens.toFixed(4)} units</div>
                  </div>
                  <Spark values={series.slice(-30)} className="hidden h-8 w-[100px] sm:block" />
                  <div className="w-28 text-right">
                    <div className="num text-[15px] font-medium">{usd(value)}</div>
                    <Delta value={value / cost - 1} className="text-[12px]" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Tray>
      ) : (
        <Empty text="You don't hold an index yet." href="/explore" cta="Explore indexes" />
      )}

      <h2 className="mb-3 mt-10 text-xl font-semibold">Order history</h2>
      {orders.length ? (
        <Tray>
          <ul className="divide-y divide-line">
            {orders.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                <div>
                  <Link href={`/i/${order.indexId}`} className="text-sm font-semibold hover:underline">{order.side === "buy" ? "Bought" : "Sold"} {order.indexName}</Link>
                  <p className="mt-1 text-xs text-ink-3">{order.units.toFixed(4)} units at {usd(order.price)} · {new Date(order.at).toLocaleDateString("en-US")}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="num font-semibold">{order.side === "buy" ? "−" : "+"}{usd(order.amount + order.fee)}</p>
                  {order.fee > 0 && <p className="text-xs text-ink-3">Includes {usd(order.fee)} creator fee</p>}
                </div>
              </li>
            ))}
          </ul>
        </Tray>
      ) : <p className="text-sm text-ink-2">Your filled buy and sell orders will appear here.</p>}

    </div>
  );
}

function Empty({ text, href, cta }: { text: string; href: string; cta: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line px-5 py-5 text-[15px] text-ink-2">
      {text}
      <Link href={href} className="rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-white">
        {cta}
      </Link>
    </div>
  );
}
