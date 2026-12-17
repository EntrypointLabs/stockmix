"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { parsePrefs, type Prefs } from "@/lib/engine";
import { compactUsd, exactPct, pct, signedPct, usd } from "@/lib/format";
import { basketHistory, solanaBasket } from "@/lib/solana/basket";
import { gap, verdictFor } from "@/lib/solana/check";
import { solscanToken, solscanTx } from "@/lib/solana/config";
import type { SolanaStock, Verdict } from "@/lib/solana/types";
import { PriceChart } from "./chart";
import { SolanaTicket, useBasketOrder, type Fill } from "./solana-ticket";
import { EmptyIcons, EmptyState, Skeleton, StockIcon } from "./ui";

const EXAMPLE = "AI and chips, max 20% per company";

const VERDICT: Record<Verdict, { label: string; tone: string }> = {
  ok: { label: "Good to buy", tone: "text-up" },
  thin: { label: "Small market", tone: "text-ink-2" },
  blocked: { label: "Don’t buy", tone: "text-down" },
  unchecked: { label: "Not checked", tone: "text-ink-3" },
};

export function SolanaMarket({ stocks }: { stocks: SolanaStock[] }) {
  const [text, setText] = useState(EXAMPLE);
  const [prefs, setPrefs] = useState<Prefs>(() => parsePrefs(EXAMPLE, stocks));
  const [building, setBuilding] = useState(false);
  const basket = useMemo(() => solanaBasket(prefs, stocks), [prefs, stocks]);
  const bySymbol = useMemo(() => new Map(stocks.map((s) => [s.symbol, s])), [stocks]);
  const holdings = useMemo(() => basket.holdings.map((h) => ({ ...h, stock: bySymbol.get(h.symbol)! })), [basket, bySymbol]);
  const basketOrder = useBasketOrder(holdings);

  async function build(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || building || basketOrder.checking) return;
    setBuilding(true);
    const read = await fetch("/api/interpret", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, chain: "solana" }),
    }).then((r) => r.json() as Promise<{ prefs: Prefs | null }>).catch(() => ({ prefs: null }));
    setPrefs(read.prefs ?? parsePrefs(text, stocks));
    basketOrder.reset();
    setBuilding(false);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] lg:min-h-[calc(100dvh-60px)] lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 lg:border-r lg:border-line">
        <h1 className="sr-only">Buy a basket of tokenized stocks on Solana</h1>
        <form onSubmit={build} className="border-b border-line px-4 py-4 sm:px-5">
          <label htmlFor="solana-prompt" className="mb-2 block text-[13px] font-medium text-ink-3">What do you want to own?</label>
          <div className="flex items-center gap-2 rounded-full border border-line py-1.5 pl-5 pr-1.5 focus-within:border-brand">
            <input id="solana-prompt" value={text} maxLength={1200} onChange={(e) => setText(e.target.value)}
              placeholder="Big tech, no social media, 10% cash" disabled={basketOrder.busy || basketOrder.checking}
              className="h-10 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-ink-3" />
            <button type="submit" disabled={!text.trim() || building || basketOrder.busy || basketOrder.checking}
              className="h-10 shrink-0 rounded-full bg-tray px-4 text-[13px] font-semibold hover:bg-tray-hover disabled:text-ink-3">
              {building ? "Building…" : "Build"}
            </button>
          </div>
        </form>

        {holdings.length === 0 ? (
          <EmptyState className="py-16" icon={EmptyIcons.search} title="No stocks match that"
            body="Name a theme like AI, chips or big tech, or the companies you want." />
        ) : (
          <>
            <Backtest holdings={holdings} cash={basket.cash} />
            <Holdings holdings={holdings} cash={basket.cash} fills={basketOrder.fills} />
          </>
        )}

        {basket.flags.length > 0 && (
          <ul className="grid gap-1.5 px-4 py-3 text-[13px] text-ink-3 sm:px-5">
            {basket.flags.map((flag) => <li key={flag.title}><span className="font-semibold text-ink-2">{flag.title}.</span> {flag.detail}</li>)}
          </ul>
        )}

        <p className="px-4 pb-6 pt-2 text-[12px] text-ink-3 sm:px-5">
          Data provided by <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer" className="underline">CoinGecko</a>.
          Token controls are read from Solana.
        </p>
      </div>
      <SolanaTicket order={basketOrder} count={holdings.length} />
    </div>
  );
}

type Row = { symbol: string; weight: number; why: string; stock: SolanaStock };

function Backtest({ holdings, cash }: { holdings: Row[]; cash: number }) {
  const ids = holdings.map((h) => h.stock.coinId).join(",");
  const [loaded, setLoaded] = useState<{ ids: string; history: Record<string, number[]> } | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/solana/history?ids=${ids}`)
      .then((r) => r.json() as Promise<{ history: Record<string, number[]> }>)
      .then((body) => { if (live) setLoaded({ ids, history: body.history }); },
        () => { if (live) setLoaded({ ids, history: {} }); });
    return () => { live = false; };
  }, [ids]);

  if (loaded?.ids !== ids) return <div className="border-b border-line px-4 py-4 sm:px-5"><Skeleton className="h-[188px] w-full" /></div>;
  const values = basketHistory(holdings, cash,
    Object.fromEntries(holdings.map((h) => [h.symbol, loaded.history[h.stock.coinId]])));
  if (!values) return <p className="border-b border-line px-4 py-4 text-[13px] text-ink-3 sm:px-5">Price history isn’t available for this basket right now.</p>;

  const at = values[hover ?? values.length - 1];
  return (
    <div className="border-b border-line px-4 py-4 sm:px-5">
      <p className="num text-[28px] font-semibold leading-none tracking-[-0.02em]">{signedPct(at - 1)}</p>
      <p className="mb-3 mt-1 text-[13px] text-ink-3">This basket over the last {values.length - 1} days</p>
      <PriceChart values={values} hover={hover} onHover={setHover} height={140} />
    </div>
  );
}

function Holdings({ holdings, cash, fills }: { holdings: Row[]; cash: number; fills: Record<string, Fill> }) {
  const [open, setOpen] = useState<string | null>(null);
  const grid = "grid grid-cols-[minmax(0,1fr)_56px_108px] items-center gap-3 px-4 sm:grid-cols-[minmax(0,1fr)_64px_96px_96px_116px] sm:px-5";
  return (
    <div className="border-b border-line">
      <div className={`${grid} border-b border-line py-2.5 text-[12px] font-medium text-ink-3`}>
        <span>Stock</span><span className="text-right">Weight</span>
        <span className="hidden text-right sm:block">Price</span><span className="hidden text-right sm:block">Liquidity</span>
        <span className="text-right">Check</span>
      </div>
      <ul className="divide-y divide-line">
        {holdings.map(({ symbol, weight, why, stock }) => {
          const { verdict, reason } = verdictFor(stock);
          const expanded = open === symbol;
          const fill = fills[symbol];
          return (
            <li key={symbol}>
              <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : symbol)}
                className={`${grid} w-full py-3 text-left hover:bg-tray/60`}>
                <span className="flex min-w-0 items-center gap-3">
                  <StockIcon stock={stock} size={32} />
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold">{stock.name}</span>
                    <span className="block truncate text-[12px] text-ink-3">{stock.token}</span>
                  </span>
                </span>
                <span className="num text-right text-[14px]">{exactPct(Math.round(weight * 1000) / 1000)}</span>
                <span className="num hidden text-right text-[14px] sm:block">{usd(stock.price)}</span>
                <span className="num hidden text-right text-[14px] sm:block">{stock.pool ? compactUsd(stock.pool.liquidity) : "—"}</span>
                <span className={`text-right text-[13px] font-semibold ${fill?.state === "failed" ? "text-down" : fill?.state === "done" ? "text-up" : VERDICT[verdict].tone}`}>
                  {fill?.state === "buying" ? "Buying…" : fill?.state === "checking" ? "Confirming…" : fill?.state === "done" ? "Bought" : fill?.state === "failed" ? "Failed" : VERDICT[verdict].label}
                </span>
              </button>
              {fill?.state === "checking" && <p role="status" className="px-4 pb-3 text-[13px] text-ink-3 sm:px-5">This swap may have gone through, so it’s confirmed on Solana before anything else is bought.</p>}
              {fill?.state === "failed" && <p role="alert" className="px-4 pb-3 text-[13px] text-down sm:px-5">{fill.error}</p>}
              {fill?.state === "done" && (
                <p className="px-4 pb-3 text-[13px] text-ink-3 sm:px-5">
                  {fill.shares.toFixed(4)} {stock.token} at {usd(fill.price)}. <a href={solscanTx(fill.signature)} target="_blank" rel="noopener noreferrer" className="underline">View on Solscan</a>
                </p>
              )}
              {expanded && <Detail stock={stock} why={why} reason={reason} />}
            </li>
          );
        })}
        {cash > 0.0005 && (
          <li className={`${grid} py-3 text-[14px]`}>
            <span className="font-semibold">Cash (stays as USDC)</span><span className="num text-right">{pct(cash)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

function Detail({ stock, why, reason }: { stock: SolanaStock; why: string; reason: string }) {
  const { pool, controls, marketPrice } = stock;
  const powers = controls && [controls.canFreeze && "freeze", controls.canPause && "pause", controls.canMove && "move"].filter(Boolean);
  const difference = pool && marketPrice ? gap(pool.price, marketPrice) : null;
  return (
    <div className="grid gap-3 bg-tray/50 px-4 py-4 text-[13px] sm:px-5">
      <p className="font-semibold">{reason}</p>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <Fact term="Why it’s in the basket">{why}</Fact>
        <Fact term="Price on Solana vs. every issuer’s token">
          {difference === null ? "Not available" : `${usd(pool!.price)}, ${pct(Math.abs(difference), 2)} ${difference >= 0 ? "above" : "below"} ${usd(marketPrice!)}`}
        </Fact>
        <Fact term="Traded in the last 24 hours">{compactUsd(pool?.volume24h ?? stock.volume24h)}</Fact>
        <Fact term="What the issuer can do">
          {!controls ? "Couldn’t read the token" : [
            powers?.length ? `It can ${powers.join(", ")} your tokens.` : "",
            controls.canMint ? "It can create more." : "",
          ].join(" ").trim() || "Nothing: the token can’t be changed."}
        </Fact>
      </dl>
      <a href={solscanToken(stock.address)} target="_blank" rel="noopener noreferrer" className="w-fit underline">View this token on Solscan</a>
    </div>
  );
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return <div><dt className="text-ink-3">{term}</dt><dd className="num mt-0.5">{children}</dd></div>;
}
