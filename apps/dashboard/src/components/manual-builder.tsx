"use client";

import { useEffect, useState } from "react";
import { readDraft, writeDraft } from "@/lib/draft";
import { exactPct, usd } from "@/lib/format";
import type { RemixSource } from "@/lib/remix";
import type { Stock } from "@/lib/universe";
import { Composer } from "./composer";
import { Steps, WIZARD_GRID } from "./steps";
import { BUY_BUTTON, EmptyIcons, EmptyState, StockIcon, Tray } from "./ui";

const TOTAL = 10_000;
const MAX_HOLDINGS = 20;
const inputStyle = "h-10 rounded-xl border border-line bg-panel px-3 text-sm outline-none focus:border-brand";

type Allocation = { stock: Stock; weight: string };
type Draft = { rows: { symbol: string; weight: string }[]; cash: string; cap: string; strategy: string; review: boolean };
/** Holdings and limits to start from when there's no saved draft. */
export type ManualSeed = Pick<Draft, "rows" | "cash" | "cap">;

function basisPoints(value: string) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value.trim())) return null;
  const number = Math.round(Number(value) * 100);
  return number <= TOTAL ? number : null;
}

function hasQuote(stock: Stock) {
  return stock.price !== null && Number.isFinite(stock.price) && stock.price > 0;
}

export function ManualBuilder({ stocks, remix }: { stocks: Stock[]; remix?: { source: RemixSource; seed: ManualSeed } }) {
  const [search, setSearch] = useState("");
  const draftKey = remix ? `manual:${remix.source.id}` : "manual";
  const [draft] = useState(() => ({ ...remix?.seed, ...readDraft<Draft>(draftKey) }));
  const [allocations, setAllocations] = useState<Allocation[]>(() => (draft.rows ?? []).flatMap(({ symbol, weight }) => {
    const stock = stocks.find((item) => item.symbol === symbol);
    return stock ? [{ stock, weight: String(weight) }] : [];
  }));
  const [cash, setCash] = useState(draft.cash ?? "0");
  const [cap, setCap] = useState(draft.cap ?? "100");
  const [strategy, setStrategy] = useState(draft.strategy ?? "");
  const [review, setReview] = useState(draft.review ?? false);
  const [step, setStep] = useState<"pick" | "weights">(allocations.length ? "weights" : "pick");

  useEffect(() => {
    writeDraft(draftKey, { rows: allocations.map(({ stock, weight }) => ({ symbol: stock.symbol, weight })), cash, cap, strategy, review } satisfies Draft);
  }, [draftKey, allocations, cash, cap, strategy, review]);

  const query = search.trim().toLowerCase();
  const matching = stocks.filter((stock) => query
    ? stock.symbol.toLowerCase().includes(query) || stock.name.toLowerCase().includes(query)
    : hasQuote(stock),
  ).sort((a, b) => {
    const exact = Number(b.symbol.toLowerCase() === query) - Number(a.symbol.toLowerCase() === query);
    return exact || Number(hasQuote(b)) - Number(hasQuote(a)) || a.symbol.localeCompare(b.symbol);
  });
  const visibleStocks = matching;
  const cashPoints = basisPoints(cash);
  const capPoints = basisPoints(cap);
  const weights = allocations.map(({ weight }) => basisPoints(weight));
  const total = weights.reduce<number>((sum, weight) => sum + (weight ?? 0), cashPoints ?? 0);
  const allValid = cashPoints !== null && capPoints !== null && capPoints > 0 &&
    weights.every((weight) => weight !== null && weight > 0 && weight <= capPoints);
  const canReview = allocations.length > 0 && allValid && total === TOTAL;
  const remaining = TOTAL - total;

  function distributeEvenly() {
    if (!allocations.length || cashPoints === null) return;
    const investable = TOTAL - cashPoints;
    const base = Math.floor(investable / allocations.length);
    const extra = investable % allocations.length;
    setAllocations((current) => current.map((row, index) =>
      ({ ...row, weight: String((base + Number(index < extra)) / 100) }),
    ));
  }

  const stage = review && canReview ? 2 : step === "pick" ? 0 : 1;
  const reachable = (index: number) => index === 0 || (allocations.length > 0 && (index === 1 || canReview));
  const select = (index: number) => {
    if (index === 2) { setReview(true); return; }
    setReview(false);
    setStep(index === 0 ? "pick" : "weights");
  };
  const selected = (symbol: string) => allocations.some((row) => row.stock.symbol === symbol);
  const remove = (symbol: string) => setAllocations((current) => current.filter((row) => row.stock.symbol !== symbol));

  return (
    <div>
      <Steps labels={["Pick stocks", "Set weights", "Review"]} current={stage} reachable={reachable} onSelect={select} />
      <div className="mt-6">
        {stage === 2 ? (
          <Composer stocks={stocks} manual={{
            cap: (capPoints ?? TOTAL) / TOTAL,
            strategy: strategy.trim() || (remix ? `A remix of ${remix.source.name} by @${remix.source.creator}.` : "Manually selected stocks and target weights."),
            remix: remix?.source,
            basket: {
              cash: (cashPoints ?? 0) / TOTAL,
              flags: [],
              holdings: allocations.map(({ stock }, index) => ({
                symbol: stock.symbol,
                weight: (weights[index] ?? 0) / TOTAL,
                why: "Selected by the creator.",
                shapedBy: "Weight set by the creator",
              })),
            },
          }} />
        ) : stage === 0 ? (
          <div className={WIZARD_GRID}>
            <Tray label="Find stocks">
              <div className="p-4">
                <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search stocks" placeholder="Search by name or ticker" className={`${inputStyle} w-full`} />
              </div>
              <ul className="max-h-[56dvh] divide-y divide-line overflow-y-auto overscroll-contain border-t border-line lg:max-h-[calc(100dvh-300px)]">
                {visibleStocks.map((stock) => {
                  const picked = selected(stock.symbol);
                  const available = hasQuote(stock);
                  return (
                    <li key={stock.symbol} className="flex items-center gap-3 px-4 py-2.5">
                      <StockIcon stock={stock} size={28} />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium">{stock.name}</p>
                        <p className="text-[13px] text-ink-3">{stock.symbol} · {available ? usd(stock.price ?? 0) : "No price available"}</p>
                      </div>
                      <button type="button" aria-label={`${picked ? "Added" : "Add"} ${stock.symbol}`}
                        disabled={picked || !available || allocations.length >= MAX_HOLDINGS}
                        onClick={() => setAllocations((current) => [...current, { stock, weight: "" }])}
                        className="min-h-10 min-w-[68px] rounded-full bg-tray px-3.5 text-sm font-semibold hover:bg-tray-hover disabled:bg-transparent disabled:text-ink-3">
                        {picked ? "Added" : "Add"}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!visibleStocks.length && <EmptyState icon={EmptyIcons.search} title="No stocks match" body="Try a ticker like AAPL or part of a company name." className="py-8" />}
            </Tray>

            <Tray label="Your picks" aside={`${allocations.length} / ${MAX_HOLDINGS}`} className="lg:sticky lg:top-24">
              {allocations.length ? (
                <ul className="max-h-[40dvh] divide-y divide-line overflow-y-auto">
                  {allocations.map(({ stock }) => (
                    <li key={stock.symbol} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                      <StockIcon stock={stock} size={28} />
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{stock.symbol}</span>
                      <button type="button" aria-label={`Remove ${stock.symbol}`} onClick={() => remove(stock.symbol)}
                        className="rounded-full px-2.5 py-1.5 text-xs text-ink-2 hover:bg-tray">Remove</button>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState icon={EmptyIcons.plus} title="No stocks yet" body="Add stocks from the list." className="py-8" />}
              <div className="border-t border-line p-4 sm:p-5">
                <button type="button" disabled={!allocations.length} onClick={() => select(1)} className={BUY_BUTTON}>Continue</button>
              </div>
            </Tray>
          </div>
        ) : (
          <div className={WIZARD_GRID}>
            <Tray label="Set weights" aside={`${allocations.length} stocks`}>
              <div className="space-y-4 p-4 sm:p-5">
                <button type="button" onClick={distributeEvenly} disabled={cashPoints === null || cashPoints === TOTAL}
                  className="text-sm font-semibold underline underline-offset-4 disabled:opacity-40">
                  Split stock weights evenly
                </button>
                <ul className="divide-y divide-line border-y border-line">
                  {allocations.map(({ stock, weight }, index) => {
                    const points = weights[index];
                    const invalid = points === null || points <= 0 || (capPoints !== null && points > capPoints);
                    return (
                      <li key={stock.symbol} className="py-2.5">
                        <div className="flex items-center gap-2 sm:gap-3">
                          <StockIcon stock={stock} size={28} />
                          <span className="min-w-0 flex-1 break-words text-sm font-semibold">{stock.symbol}</span>
                          <input type="text" inputMode="decimal" aria-label={`${stock.symbol} weight (%)`}
                            aria-invalid={weight !== "" && invalid} maxLength={6} placeholder="0%" value={weight}
                            onChange={(event) => setAllocations((current) => current.map((row) =>
                              row.stock.symbol === stock.symbol ? { ...row, weight: event.target.value } : row))}
                            className={`${inputStyle} num w-[84px] text-right`} />
                          <button type="button" aria-label={`Remove ${stock.symbol}`} onClick={() => remove(stock.symbol)}
                            className="rounded-full px-2 py-2 text-xs text-ink-2 hover:bg-tray">Remove</button>
                        </div>
                        {weight !== "" && invalid && (
                          <p className="mt-1 text-xs text-down">{points && capPoints !== null && points > capPoints
                            ? `Above the ${exactPct(capPoints / TOTAL)} company cap.` : "Enter a positive weight with up to two decimal places."}</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </Tray>

            <Tray label="Rules" className="lg:sticky lg:top-24">
              <div className="space-y-4 p-4 sm:p-5">
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-sm font-medium">
                    <span>Cash reserve (%)</span>
                    <input type="text" inputMode="decimal" value={cash} maxLength={6} aria-invalid={cashPoints === null}
                      onChange={(event) => setCash(event.target.value)} className={`${inputStyle} w-full`} />
                    {cashPoints === null && <span className="block text-xs text-down">Enter 0–100, up to two decimal places.</span>}
                  </label>
                  <label className="space-y-1 text-sm font-medium">
                    <span>Max per company (%)</span>
                    <input type="text" inputMode="decimal" value={cap} maxLength={6} aria-invalid={capPoints === null || capPoints === 0}
                      onChange={(event) => setCap(event.target.value)} className={`${inputStyle} w-full`} />
                    {(capPoints === null || capPoints === 0) && <span className="block text-xs text-down">Enter a positive cap up to 100%.</span>}
                  </label>
                </div>
                <label className="block space-y-1 text-sm font-medium">
                  <span>Strategy <span className="font-normal text-ink-3">(optional)</span></span>
                  <textarea rows={2} maxLength={300} value={strategy} onChange={(event) => setStrategy(event.target.value)}
                    placeholder={remix ? "What does your remix change, and why?" : "What are you trying to capture with this basket?"}
                    className="w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm font-normal outline-none focus:border-brand" />
                </label>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-3 text-sm" aria-live="polite">
                  <strong>Total allocated {exactPct(total / TOTAL)}</strong>
                  <span className={remaining < 0 ? "text-down" : "text-ink-2"}>
                    {remaining === 0 ? (allValid ? "Fully allocated" : "Check weights and rules") : `${exactPct(Math.abs(remaining) / TOTAL)} ${remaining > 0 ? "remaining" : "over 100%"}`}
                  </span>
                </div>
                <button type="button" disabled={!canReview} onClick={() => select(2)} className={BUY_BUTTON}>Review basket</button>
              </div>
            </Tray>
          </div>
        )}
      </div>
    </div>
  );
}
