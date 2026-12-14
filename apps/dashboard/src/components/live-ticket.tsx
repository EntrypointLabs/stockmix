"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { usd } from "@/lib/format";
import type { Index } from "@/lib/index-model";
import { useStore } from "@/lib/store";
import type { SwapReview } from "@/lib/swaps";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./auth-shell";
import { ShareTrade } from "./share-trade";
import { TicketSkeleton } from "./skeletons";
import { BUY_BUTTON, Delta, EmptyIcons, EmptyState, Pills, QUIET_BUTTON, StockIcon, Tray } from "./ui";
import { useOrder, type LegStatus } from "./use-order";

const PRESETS = [25, 100, 250];

/** The trade panel on an index page when the app trades real stocks. */
export function LiveTradeCard({ index, nav, bySymbol, ready }: { index: Index; nav: number; bySymbol: Map<string, Stock>; ready: boolean }) {
  const account = useStore((s) => s.account);
  const held = useStore((s) => s.held[index.id]);
  const restricted = useStore((s) => s.restricted);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  // Remounting the ticket is how a new side starts clean.
  const [round, setRound] = useState(0);
  useEffect(() => {
    const pick = (event: Event) => { setSide((event as CustomEvent<"buy" | "sell">).detail); setRound((n) => n + 1); };
    window.addEventListener("mandate-trade-side", pick);
    return () => window.removeEventListener("mandate-trade-side", pick);
  }, []);
  const holding = (held?.tokens ?? 0) * nav;

  if (index.snapshotPrices || (restricted && !holding)) return (
    <Tray>
      <div className="p-5">
        <h2 className="text-lg font-semibold">{index.snapshotPrices ? `Trade ${index.name}` : "Not available in your country"}</h2>
        <p className="mt-2 text-sm text-ink-2">{index.snapshotPrices ? "This saved snapshot shows the basket at the time it was shared."
          : "You can still explore every index, its rules and its performance."}</p>
      </div>
    </Tray>
  );
  return (
    <Tray>
      <div className="p-5">
        <LiveTicket key={`${side}-${round}`} index={index} side={restricted ? "sell" : side} holding={holding} bySymbol={bySymbol} ready={ready} next={`/i/${index.id}#trade`}
          header={restricted ? undefined : <Pills options={[{ value: "buy", label: "Buy" }, { value: "sell", label: "Sell" }]} value={side} onChange={setSide} />}
          onDone={() => { setSide("buy"); setRound((n) => n + 1); }} />
      </div>
      {account && holding > 0 && (
        <p className="num flex items-baseline justify-between border-t border-line px-5 py-3.5 text-sm">
          <span className="text-ink-2">You own</span>
          <span className="font-semibold">{usd(holding)} <Delta value={held.cost ? holding / held.cost - 1 : 0} /></span>
        </p>
      )}
    </Tray>
  );
}

/** Buys or sells an index with the person's own wallet: an amount, a live review, then each stock as it lands. */
export function LiveTicket({ index, side, holding, bySymbol, ready, next, header, copyOf, onFilled, onDone }: {
  index: Index; side: "buy" | "sell"; holding: number; bySymbol: Map<string, Stock>; ready: boolean; next: string;
  header?: ReactNode; copyOf?: string; onFilled?: () => void; onDone: () => void;
}) {
  const account = useStore((s) => s.account);
  const usdc = useStore((s) => s.usdc);
  const balancesUnknown = useStore((s) => s.balancesUnknown);
  const order = useOrder(index.id);
  const [amount, setAmount] = useState(copyOf ? "25" : "");
  const [all, setAll] = useState(false);

  const available = Math.floor((side === "buy" ? usdc : holding * order.reach) * 100);
  const cents = all ? available : /^\d+(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : 0;
  const over = !!account && cents > available && !balancesUnknown;

  if (order.review && (order.busy === "trading" || order.legs.some((leg) => leg.state !== "waiting"))) {
    return <Progress index={index} review={order.review} order={order} bySymbol={bySymbol} onDone={() => { if (order.order) onFilled?.(); onDone(); }} />;
  }
  if (order.review) return <Review index={index} review={order.review} order={order} bySymbol={bySymbol} />;

  const broke = !!account && ready && side === "buy" && !balancesUnknown && available < 100;
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      if (account && cents && !over && !order.busy) void order.start(side === "buy" ? { side, cents, copyOf } : { side, fraction: all ? 1 : Math.min(1, cents / available) });
    }}>
      {header}
      {side === "sell" && !ready ? <TicketSkeleton /> : side === "sell" && !available ? (
        <EmptyState icon={EmptyIcons.pie} title="Nothing to sell yet" body={`Buy ${index.name} and you can sell it here anytime.`} className="pb-4" />
      ) : (
        <>
          <label className={`flex items-center border-b ${header ? "mt-5" : ""} pb-2 ${over ? "border-down" : "border-line focus-within:border-brand"}`}>
            <span aria-hidden className={`text-[40px] font-semibold leading-none ${cents ? "" : "text-ink-3"}`}>$</span>
            <input inputMode="decimal" aria-label="Amount in dollars" aria-invalid={over || undefined} maxLength={9} placeholder="0" disabled={!!order.busy}
              value={all ? (available / 100).toFixed(2) : amount} onChange={(event) => { setAll(false); setAmount(event.target.value.replace(/[^\d.]/g, "")); }}
              className="num h-12 w-full min-w-0 bg-transparent text-[40px] font-semibold leading-none tracking-[-0.02em] outline-none placeholder:text-ink-3" />
          </label>
          <div className="mt-3 flex gap-2" role="group" aria-label="Amounts">
            {(side === "buy" ? PRESETS.map((preset) => [usd(preset, 0), () => { setAll(false); setAmount(String(preset)); }] as const)
              : [["25%", 0.25], ["50%", 0.5]].map(([label, part]) => [label as string, () => { setAll(false); setAmount((Math.floor(available * Number(part)) / 100).toFixed(2)); }] as const)
            ).map(([label, pick]) => <Quick key={label} onClick={pick} disabled={!!order.busy}>{label}</Quick>)}
            {side === "sell" && <Quick onClick={() => setAll(true)} disabled={!!order.busy}>All</Quick>}
          </div>
          {side === "buy" && account && (
            <p className="num mt-4 flex items-center gap-2.5 text-sm">
              <Image src="/brand/usdc.svg" alt="" width={24} height={24} className="h-6 w-6" />
              <span className="flex-1">Pay with USDC</span>
              <span className={over ? "font-medium text-down" : "text-ink-2"}>{balancesUnknown ? "Balance unavailable" : `${usd(usdc)} available`}</span>
            </p>
          )}
          {side === "sell" && order.reach < 0.995 && (
            <p className="num mt-3 text-sm text-ink-2">{usd(available / 100)} of your {usd(holding)} is in this wallet. Sell the rest after.</p>
          )}
          {order.error && <p role="alert" className="mt-3 text-sm text-down">{order.error}</p>}
          {!ready ? <button type="button" disabled className={`${BUY_BUTTON} mt-4`}>Review order</button>
            : !account ? <SignInLink next={next} className={`${BUY_BUTTON} mt-4 grid place-items-center`}>Sign in to buy</SignInLink>
            : broke ? <Link href="/transfer" className={`${BUY_BUTTON} mt-4 grid place-items-center`}>Add funds</Link>
            : <button type="submit" disabled={!cents || over || !!order.busy || !order.available} className={`${BUY_BUTTON} mt-4`}>{order.busy ? "Getting live prices…" : "Review order"}</button>}
        </>
      )}
    </form>
  );
}

function Quick({ children, ...props }: { children: ReactNode; onClick: () => void; disabled: boolean }) {
  return <button type="button" {...props} className="num min-h-10 flex-1 rounded-full bg-tray text-[14px] font-semibold hover:bg-tray-hover">{children}</button>;
}

type Running = ReturnType<typeof useOrder>;

function Review({ index, review, order, bySymbol }: { index: Index; review: SwapReview; order: Running; bySymbol: Map<string, Stock> }) {
  const buying = review.side === "buy";
  const cost = buying ? review.cents - review.valueCents : review.valueCents - review.cents;
  return (
    <div>
      <h2 className="text-sm text-ink-2">{buying ? "Buy" : "Sell"} {index.name}</h2>
      <p className="num mt-1 text-[40px] font-semibold leading-tight tracking-[-0.02em]">{usd((review.cents + review.feeCents) / 100)}</p>
      <p className="text-sm text-ink-2">{buying ? `${review.legs.length} ${review.legs.length === 1 ? "stock" : "stocks"}, sent to your wallet` : "Estimated, paid to your wallet in USDC"}</p>
      <dl className="num mt-4 divide-y divide-line border-y border-line text-sm">
        {buying && review.feeCents > 0 && <Line k="Creator fee" v={usd(review.feeCents / 100)} />}
        <Line k="Trading cost" v={cost > 0 ? `About ${usd(cost / 100)}` : "None"} />
        {review.cashCents > 0 && <Line k="Kept as USDC" v={usd(review.cashCents / 100)} />}
      </dl>
      <details className="mt-1 text-sm">
        <summary className="cursor-pointer py-2.5 font-medium">See the stocks</summary>
        <StockRows review={review} bySymbol={bySymbol} />
      </details>
      {review.skipped.length > 0 && <p className="mt-2 text-sm text-ink-2">{new Intl.ListFormat("en").format(review.skipped)} can’t be sold at a fair price right now, so {review.skipped.length === 1 ? "it stays" : "they stay"} in your wallet.</p>}
      {order.error && <p role="alert" className="mt-3 text-sm text-down">{order.error}</p>}
      <button type="button" disabled={!!order.busy} onClick={() => void order.run()} className={`${BUY_BUTTON} mt-3`}>{buying ? "Buy now" : "Sell now"}</button>
      <button type="button" onClick={order.reset} className={QUIET_BUTTON}>Edit</button>
    </div>
  );
}

function Progress({ index, review, order, bySymbol, onDone }: { index: Index; review: SwapReview; order: Running; bySymbol: Map<string, Stock>; onDone: () => void }) {
  const count = (state: LegStatus["state"]) => order.legs.filter((leg) => leg.state === state).length;
  const done = count("done"), total = order.legs.length, trading = order.busy === "trading";
  const buying = review.side === "buy";
  const title = trading ? `${buying ? "Buying" : "Selling"} ${index.name}`
    : done === total ? `${buying ? "Bought" : "Sold"} ${index.name}`
    : done ? `${buying ? "Bought" : "Sold"} ${done} of ${total} stocks`
    : count("confirming") ? "Still confirming" : `${buying ? "Nothing was bought" : "Nothing was sold"}`;
  const failure = order.error || order.legs.find((leg) => leg.state === "failed" && leg.error)?.error;
  return (
    <div>
      <h2 role="status" className="text-lg font-semibold">{title}</h2>
      <p className="num mt-0.5 text-sm text-ink-2">
        {trading ? `${done} of ${total} done. Keep this page open.` : order.order ? `${usd(order.order.amount + order.order.fee)} ${buying ? "paid" : "received"}` : count("confirming") ? "Your portfolio updates once it lands." : "Your money is still in your wallet."}
      </p>
      <div aria-hidden className="mt-3 h-1 overflow-hidden rounded-full bg-tray">
        <div className="h-full origin-left rounded-full bg-brand transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${done / total})` }} />
      </div>
      {(trading || done < total) && <div className="mt-2"><StockRows review={review} bySymbol={bySymbol} legs={order.legs} /></div>}
      {!trading && failure && <p role="alert" className="mt-2 text-sm text-down">{failure}</p>}
      {trading ? null : count("failed") > 0 ? (
        <>
          <button type="button" onClick={() => void order.run()} className={`${BUY_BUTTON} mt-4`}>{done ? `Try the other ${count("failed") === 1 ? "one" : count("failed")} again` : "Try again"}</button>
          <button type="button" onClick={onDone} className={QUIET_BUTTON}>{done ? "Keep what I have" : "Cancel"}</button>
        </>
      ) : order.order ? <ShareTrade order={order.order} onDone={onDone} />
        : <button type="button" onClick={onDone} className={`${BUY_BUTTON} mt-4`}>Done</button>}
    </div>
  );
}

function StockRows({ review, bySymbol, legs }: { review: SwapReview; bySymbol: Map<string, Stock>; legs?: LegStatus[] }) {
  return (
    <ul className="num divide-y divide-line text-sm">
      {review.legs.map((leg, i) => {
        const symbol = leg.symbol ?? legs?.[i].symbol;
        return (
          <li key={i} className="flex items-center gap-2.5 py-2">
            {symbol ? <StockIcon stock={bySymbol.get(symbol)} size={24} /> : <span aria-hidden className="h-6 w-6 rounded-full bg-tray" />}
            <span className="flex-1 font-medium">{symbol ?? `Stock ${i + 1}`}</span>
            <span className="text-ink-2">{usd(leg.cents / 100)}</span>
            {legs && <State leg={legs[i]} />}
          </li>
        );
      })}
    </ul>
  );
}

const STATE_LABEL = { waiting: "Waiting", trading: "Trading", confirming: "Confirming", done: "Done", failed: "Not traded" };
function State({ leg }: { leg: LegStatus }) {
  const active = leg.state === "trading" || leg.state === "confirming";
  return (
    <span className={`grid h-5 w-5 place-items-center ${leg.state === "done" ? "text-up" : leg.state === "failed" ? "text-down" : "text-ink-3"}`}>
      <span className="sr-only">{STATE_LABEL[leg.state]}</span>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={active ? "animate-spin" : ""}>
        {leg.state === "done" ? <path d="m3.500 9.500 3.500 3.500 7.500-8" /> : leg.state === "failed" ? <path d="m5 5 8 8M13 5l-8 8" />
          : active ? <path d="M9 2a7 7 0 0 1 7 7" className="text-brand" stroke="currentColor" /> : <circle cx="9" cy="9" r="2" fill="currentColor" stroke="none" />}
      </svg>
    </span>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return <div className="flex items-baseline justify-between gap-4 py-2.5"><dt className="text-ink-2">{k}</dt><dd className="font-medium">{v}</dd></div>;
}
