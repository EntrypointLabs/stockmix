"use client";

import { useEffect, useState } from "react";
import { readDraft, writeDraft } from "@/lib/draft";
import { exactPct, usd } from "@/lib/format";
import type { RemixSource } from "@/lib/remix";
import type { Stock } from "@/lib/universe";
import { Composer } from "./composer";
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

  if (review && canReview) {
    return <Composer stocks={stocks} manual={{
      cap: (capPoints ?? TOTAL) / TOTAL,
      strategy: strategy.trim() || (remix ? `A remix of ${remix.source.name} by @${remix.source.creator}.` : "Manually selected stocks and target weights."),
      remix: remix?.source,
      onEdit: () => setReview(false),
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
    }} />;
  }

  const steps = ["Pick stocks", "Set weights", "Review"];
  const current = step === "pick" ? 0 : 1;
  return (
    <div className="mx-auto grid w-full max-w-[720px] grid-cols-[minmax(0,1fr)] gap-5">
      <ol aria-label="Progress" className="flex items-center gap-2 text-[13px] font-semibold">
        {steps.map((label, i) => (
          <li key={label} aria-current={i === current ? "step" : undefined} className="flex items-center gap-2">
            <span className={`grid h-6 w-6 place-items-center rounded-full text-[12px] ${i < current ? "bg-up text-white" : i === current ? "bg-brand text-white" : "bg-tray text-ink-3"}`}>{i + 1}</span>
            <span className={i === current ? "text-ink" : "text-ink-3"}>{label}</span>
            {i < steps.length - 1 && <span aria-hidden className="mx-1 h-px w-5 bg-line sm:w-8" />}
          </li>
        ))}
      </ol>
      {step === "pick" ? (
        <>
      <Tray label="Find stocks">
        <div className="p-4">
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            aria-label="Search stocks" placeholder="Search by name or ticker" className={`${inputStyle} w-full`} />
        </div>
        <ul className="max-h-[44dvh] divide-y divide-line overflow-y-auto overscroll-contain border-t border-line lg:max-h-[calc(100dvh-280px)]">
          {visibleStocks.map((stock) => {
            const selected = allocations.some((row) => row.stock.symbol === stock.symbol);
            const available = hasQuote(stock);
            return (
              <li key={stock.symbol} className="flex items-center gap-3 px-4 py-2.5">
                <StockIcon stock={stock} size={28} />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{stock.name}</p>
                  <p className="text-[13px] text-ink-3">{stock.symbol} · {available ? usd(stock.price ?? 0) : "No price available"}</p>
                </div>
                <button type="button" aria-label={`${selected ? "Added" : "Add"} ${stock.symbol}`}
                  disabled={selected || !available || allocations.length >= MAX_HOLDINGS}
                  onClick={() => setAllocations((current) => [...current, { stock, weight: "" }])}
                  className="min-h-10 min-w-[68px] rounded-full bg-tray px-3.5 text-sm font-semibold hover:bg-tray-hover disabled:bg-transparent disabled:text-ink-3">
                  {selected ? "Added" : "Add"}
                </button>
              </li>
            );
          })}
        </ul>
        {!visibleStocks.length && <EmptyState icon={EmptyIcons.search} title="No stocks match" body="Try a ticker like AAPL or part of a company name." className="py-8" />}
      </Tray>

      <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] -mx-4 flex items-center justify-between gap-3 border-t border-line bg-paper px-4 py-3 sm:-mx-5 sm:px-5 lg:bottom-0 lg:mx-0 lg:px-0">
        <p className="text-sm text-ink-2"><b className="num text-ink">{allocations.length}</b> of {MAX_HOLDINGS} selected</p>
        <button type="button" disabled={!allocations.length} onClick={() => setStep("weights")} className={`${BUY_BUTTON} !w-auto px-6`}>Continue</button>
      </div>
        </>
      ) : (
        <>
      <Tray label="Set allocations" aside={`${allocations.length} / ${MAX_HOLDINGS} stocks`}>
        <div className="space-y-4 p-4 sm:p-5">
          {allocations.length ? (
            <>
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
                        <span className="min-w-0 flex-1 break-words text-sm font-semibold">{stock.symbol}</span>
                        <input type="text" inputMode="decimal" aria-label={`${stock.symbol} weight (%)`}
                          aria-invalid={weight !== "" && invalid} maxLength={6} placeholder="0%" value={weight}
                          onChange={(event) => setAllocations((current) => current.map((row) =>
                            row.stock.symbol === stock.symbol ? { ...row, weight: event.target.value } : row))}
                          className={`${inputStyle} num w-[70px] text-right`} />
                        <button type="button" aria-label={`Remove ${stock.symbol}`}
                          onClick={() => setAllocations((current) => current.filter((row) => row.stock.symbol !== stock.symbol))}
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
            </>
          ) : <EmptyState icon={EmptyIcons.plus} title="No stocks yet" body="Add stocks from the list to start setting weights." className="py-8" />}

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
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setStep("pick")} className="h-11 rounded-full bg-tray px-5 text-sm font-semibold hover:bg-tray-hover">Back</button>
            <button type="button" disabled={!canReview} onClick={() => setReview(true)} className={`${BUY_BUTTON} flex-1`}>Review basket</button>
          </div>
        </div>
      </Tray>
        </>
      )}
    </div>
  );
}
