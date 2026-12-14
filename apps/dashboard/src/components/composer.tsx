"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearDrafts, readDraft, writeDraft } from "@/lib/draft";
import { buildBasket, parsePrefs, type Basket, type Mandate, type Prefs } from "@/lib/engine";
import { change, hasRealHistory, indexSeries } from "@/lib/history";
import { feeLabel, feePercent, MAX_FEE_BPS, parseFeePercent } from "@/lib/fees";
import { exactPct, pct, slug, usd } from "@/lib/format";
import { shortName, useMarket } from "@/lib/market";
import { LIVE } from "@/lib/network";
import type { RemixSource } from "@/lib/remix";
import { LAUNCH_PRICE, useStore } from "@/lib/store";
import { EXCLUSION_LABEL, THEME_LABEL, type Stock } from "@/lib/universe";
import { LIKELY, useTradable } from "@/lib/use-tradable";
import { SignInLink } from "./auth-shell";
import { PriceChart } from "./chart";
import { PromptBox } from "./prompt-box";
import { WIZARD_COLUMN } from "./steps";
import { BUY_BUTTON, Chip, Delta, Pills, QUIET_BUTTON, Skeleton, StockIcon, Toggle, Tray, WeightBar, sliceColor } from "./ui";

const AUTO_LIMITS = [0.05, 0.1, 0.2];
const HUE = 152;

type RulesDraft = { name: string; autoTrim: boolean; maxAutoTrade: number; feeText: string; publicBasket: boolean; description: string; reviewing: boolean };

type ComposerProps = { stocks: Stock[] } & (
  | { query: string; manual?: never }
  | { query?: never; manual: { basket: Basket; cap: number; strategy: string; remix?: RemixSource } }
);

export function Composer({ stocks, query, manual }: ComposerProps) {
  const router = useRouter();
  const ready = useStore((s) => s.ready);
  const transact = useStore((s) => s.transact);
  const account = useStore((s) => s.account);
  const indexes = useStore((s) => s.indexes);

  // A language model reads the description on the server; the keyword parser is the fallback when it can't.
  const [read, setRead] = useState<{ query: string; prefs: Prefs | null } | null>(() => {
    const saved = query !== undefined ? readDraft<{ prefs?: Prefs | null }>(`read:${query}`) : {};
    return query !== undefined && saved.prefs !== undefined ? { query, prefs: saved.prefs } : null;
  });
  useEffect(() => {
    if (query === undefined || read?.query === query) return;
    let live = true;
    const done = (prefs: Prefs | null) => {
      if (!live) return;
      if (prefs) writeDraft(`read:${query}`, { prefs });
      setRead({ query, prefs });
    };
    fetch("/api/interpret", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: query }), signal: AbortSignal.timeout(9000) })
      .then((response) => response.json()).then((result: { prefs?: Prefs | null }) => done(result.prefs ?? null), () => done(null));
    return () => { live = false; };
  }, [query, read?.query]);
  const reading = query !== undefined && read?.query !== query;
  const prefs = query !== undefined ? (read?.query === query && read.prefs) || parsePrefs(query, stocks) : null;
  // A described index is only built from stocks people can buy: the usual ones first, less any not for sale right now.
  const build = (known: Record<string, boolean>): Basket | null => {
    if (manual) return manual.basket;
    if (!prefs || !LIVE) return prefs && buildBasket(prefs, stocks);
    const sold = stocks.filter(({ symbol }) => known[symbol] ?? (LIKELY.has(symbol) || prefs.named.includes(symbol)));
    return buildBasket({ ...prefs, named: prefs.named.filter((symbol) => known[symbol] !== false) }, sold);
  };
  const tradable = useTradable((known) => [...(LIVE && prefs?.named || []), ...(build(known)?.holdings.map((holding) => holding.symbol) ?? [])]);
  const basket = build(tradable);
  const requestedUnsold = prefs?.named.filter((symbol) => tradable[symbol] === false) ?? [];
  const { prices, bySymbol, stock } = useMarket(stocks, basket?.holdings.map((holding) => holding.symbol));
  const unsold = (basket?.holdings ?? []).map((holding) => holding.symbol).filter((symbol) => tradable[symbol] === false);
  const cap = manual?.cap ?? prefs?.maxWeight ?? 1;
  const cashFloor = manual ? manual.basket.cash : prefs?.cash ?? 0;
  const problems = (basket?.flags ?? []).filter((f) => f.kind !== "excluded");
  const requestedIssues = [...problems.filter((f) => f.kind !== "no-price"), ...requestedUnsold.map((symbol) => ({
    title: `${symbol} isn’t sold on Base right now`, detail: "Nobody could buy an index with it, so it’s left out.",
  }))];
  const priceIssues = problems.filter((f) => f.kind === "no-price");
  const applied = (basket?.flags ?? []).filter((f) => f.kind === "excluded");

  const remix = manual?.remix;
  const draftKey = manual ? (remix ? `rules:manual:${remix.id}` : "rules:manual") : `rules:${query}`;
  const [draft] = useState(() => readDraft<RulesDraft>(draftKey));
  const [name, setName] = useState(draft.name ?? "");
  const [autoTrim, setAutoTrim] = useState(draft.autoTrim ?? false);
  const [maxAutoTrade, setMaxAutoTrade] = useState(draft.maxAutoTrade ?? 0.1);
  const [feeText, setFeeText] = useState(draft.feeText ?? "0.5");
  const [publicBasket, setPublicBasket] = useState(draft.publicBasket ?? false);
  const [description, setDescription] = useState(draft.description ?? "");
  const [reviewing, setReviewing] = useState(draft.reviewing ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<"basket" | "performance">("basket");
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    writeDraft(draftKey, { name, autoTrim, maxAutoTrade, feeText, publicBasket, description, reviewing } satisfies RulesDraft);
  }, [draftKey, name, autoTrim, maxAutoTrade, feeText, publicBasket, description, reviewing]);

  if (!basket) return null;

  const id = slug(name);
  const nameError = id && indexes.some((i) => i.id === `${account?.handle ?? ""}-${id}`) ? "That name is taken" : null;
  const empty = basket.holdings.length === 0;
  const parsedFee = parseFeePercent(feeText);
  const feeBps = parsedFee ?? 0;
  const canReview = ready && !empty && !unsold.length && !!id && !nameError && parsedFee !== null;

  const positions = basket.holdings.map((h) => ({
    symbol: h.symbol,
    units: (LAUNCH_PRICE * h.weight) / (prices[h.symbol] || 1),
    target: h.weight,
  }));
  const series = indexSeries(positions, LAUNCH_PRICE * basket.cash, prices, {});
  const shownValue = series[hover ?? series.length - 1];

  const mandate: Mandate = {
    maxWeight: cap,
    cashFloor,
    tolerance: 0.01,
    autoTrim,
    maxAutoTrade,
    feeBps,
  };

  const confirm = async () => {
    if (!canReview || !account || saving) return;
    setSaving(true);
    setError("");
    try {
      const { index } = await transact({ action: "publish", index: {
        name: name.trim(), prompt: manual?.strategy ?? query ?? "", themes: prefs?.themes ?? [],
        basket, mandate, publicBasket, ...(description.trim() ? { description: description.trim() } : {}),
        ...(remix ? { remixOf: remix.id } : {}),
      } });
      if (!index) throw new Error("Couldn’t confirm publication.");
      clearDrafts();
      router.push(`/i/${index.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Try again.");
      setSaving(false);
    }
  };

  if (reading) return (
    <div className={WIZARD_COLUMN}>
      <PromptBox initial={query} />
      <div role="status" aria-label="Reading your description and picking stocks" className="mt-8 grid gap-4">
        <p className="text-[15px] text-ink-2">Reading your description and picking stocks…</p>
        {[0, 1, 2, 3].map((row) => <Skeleton key={row} className="h-14 w-full rounded-xl" />)}
      </div>
    </div>
  );

  return (
    <div className={WIZARD_COLUMN}>
      {prefs && (
        <>
          <PromptBox initial={query} />
          <div className="mt-3 flex flex-wrap items-center gap-1.5 px-1">
            <span className="mr-1 text-[13px] text-ink-3">Read as</span>
            {prefs.themes.map((t) => (
              <Chip key={t}>{THEME_LABEL[t]}</Chip>
            ))}
            {prefs.exclusions.map((x) => (
              <Chip key={x}>No {EXCLUSION_LABEL[x]}</Chip>
            ))}
            {cap < 1 && <Chip>Max {exactPct(cap)} per company</Chip>}
            <Chip>{prefs.cash > 0 ? `${exactPct(cashFloor)} cash` : "No cash reserve"}</Chip>
          </div>

        </>
      )}

      <div className="mt-5">
        <h2 className="text-xl font-semibold">Review your basket</h2>
        <p className="mt-1 text-sm text-ink-2">
          {basket.holdings.length} stocks · {exactPct(basket.cash)} cash
          {prefs && prefs.unavailableNames.length > 0 && ` · ${prefs.unavailableNames.length} requested unavailable`}
        </p>
        {!empty && (
          <div className="mt-4">
            <Pills options={[{ value: "basket", label: "Basket" }, { value: "performance", label: "Performance preview" }]}
              value={preview} onChange={setPreview} />
          </div>
        )}
      </div>

      <div className="mt-5 space-y-6">
        <div className="space-y-8">
          {unsold.length > 0 && <p role="alert" className="text-sm text-down">{new Intl.ListFormat("en").format(unsold)} can’t be bought on Base right now. Go back and remove {unsold.length === 1 ? "it" : "them"}.</p>}
          {!empty && preview === "performance" && (
            <section aria-label="Performance preview">
              <p className="mb-2 text-sm font-semibold text-ink-3">{hasRealHistory() ? "Backtest: these stocks at these weights over the past 90 trading days" : "Simulated history"}</p>
              <p className="text-[14px] font-medium text-ink-3">Illustrative value of $100 over 90 days</p>
              <div className="num mt-1 text-[34px] font-semibold tracking-[-0.02em]">
                {usd((shownValue / series[0]) * 100)}
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-[13px]">
                <Delta value={shownValue / series[0] - 1} className="font-medium" />
                <span className="text-ink-3">{hover == null ? "Past 90 days" : `${series.length - 1 - hover} days ago`}</span>
              </div>
              <div className="mt-2">
                <PriceChart values={series} hover={hover} onHover={setHover} height={220} />
              </div>
            </section>
          )}

          {preview === "basket" && (
            <div className="space-y-4">
              {requestedIssues.length > 0 && (
                <ul aria-label="Basket exceptions" className="space-y-2 rounded-2xl bg-tray px-4 py-3">
                  {requestedIssues.map((f) => (
                    <li key={f.title} className="text-sm">
                      <p className="font-semibold">{f.title}</p>
                      <p className="mt-0.5 text-ink-2">{f.detail}</p>
                    </li>
                  ))}
                </ul>
              )}

              <Tray
                label="Your basket"
                aside={
                  <span className="num">
                    {basket.holdings.length} stocks{basket.cash > 0 && ` + ${exactPct(basket.cash)} cash`}
                  </span>
                }
              >
                {!empty && (
                  <div className="px-5 pb-2 pt-5">
                    <WeightBar parts={basket.holdings} cash={basket.cash} hue={HUE} height={12} />
                  </div>
                )}
                <ul>
                  {basket.holdings.map((h, i) => {
                    const s = bySymbol.get(h.symbol);
                    return (
                      <li key={h.symbol} className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3.5 last:border-0 sm:grid-cols-[36px_minmax(0,1fr)_72px_128px] sm:px-5">
                        <div className="col-start-1 row-start-1 sm:row-[1/3]">
                          <StockIcon stock={s} size={36} />
                        </div>
                        <div className="col-start-2 row-start-1 min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="break-words text-[15px] font-medium">{s ? shortName(s.name) : h.symbol}</span>
                            <span className="text-[12px] font-medium text-ink-3">{h.symbol}</span>
                          </div>
                        </div>
                        <div className="hidden text-right sm:col-start-3 sm:row-[1/3] sm:block">
                          <div className="num text-[14px]">{usd(prices[h.symbol] ?? 0)}</div>
                          <Delta value={change(stock(h.symbol).series, 1)} className="text-[12px]" />
                        </div>
                        <div className="col-start-3 row-start-1 text-right sm:col-start-4 sm:row-[1/3]">
                          <div className="num flex items-center justify-end gap-2 text-[17px] font-semibold">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: sliceColor(HUE, i, basket.holdings.length) }} />
                            {exactPct(h.weight)}
                          </div>
                          <div className="hidden text-[12px] text-ink-3 sm:block">{h.shapedBy}</div>
                        </div>
                        <div className="col-[2/4] row-start-2 text-[13px] text-ink-2 sm:col-[2/3]">
                          <p>{h.why}</p>
                          <p className="mt-0.5 text-[12px] text-ink-3 sm:hidden">{h.shapedBy}</p>
                        </div>
                      </li>
                    );
                  })}
                  {basket.cash > 0 && (
                    <li className="flex items-center gap-3.5 px-5 py-3.5">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-tray text-[15px] font-semibold text-ink-2">$</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium">Cash</div>
                        <div className="text-[13px] text-ink-2">Held as USDC, never invested</div>
                      </div>
                      <div className="num text-[17px] font-semibold">{exactPct(basket.cash)}</div>
                    </li>
                  )}
                </ul>
              </Tray>

              {priceIssues.map((f) => (
                <p key={f.title} className="px-1 text-sm text-ink-2"><strong>{f.title}.</strong> {f.detail}</p>
              ))}

              {applied.length > 0 && (
                <ul className="space-y-1 px-1 text-[14px] text-ink-2">
                  {applied.map((f) => (
                    <li key={f.title}>
                      {f.title}. {f.detail}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <Tray label={reviewing ? "Review and publish" : "Set the rules"} >
          {reviewing ? (
            <div className="p-5">
              {error && <p role="alert" className="mb-2 text-sm text-down">{error}</p>}
              <dl className="divide-y divide-line text-[14px]">
                <ReviewRow k="Name" v={name.trim()} />
                {remix && <ReviewRow k="Remixed from" v={`${remix.name} by @${remix.creator}`} />}
                <ReviewRow k="Holdings" v={basket.holdings.map((h) => `${h.symbol} ${exactPct(h.weight)}`).join(" · ")} />
                <ReviewRow k="Max per company" v={cap < 1 ? exactPct(cap) : "No limit"} />
                <ReviewRow k="Cash reserve" v={cashFloor > 0 ? exactPct(cashFloor) : "None"} />
                <ReviewRow k="Trims on its own" v={autoTrim ? `Yes, up to ${pct(maxAutoTrade, 0)} at a time` : "No, asks you first"} />
                <ReviewRow k="Your fee" v={feeLabel(feeBps)} />
                <ReviewRow k="Who sees the basket" v={publicBasket ? "Everyone" : "Buyers only"} />
                {description.trim() && <ReviewRow k="Public description" v={description.trim()} />}
              </dl>
              <p className="mt-4 text-[13px] leading-relaxed text-ink-3">
                Publishing locks the holdings, weight cap, cash floor and trim permission. You can change the fee later in
                Creator Studio: cuts apply at once, rises after 7 days’ notice. Buyers see the fee before confirming.
              </p>
              {!publicBasket && (
                <p className="mt-2 text-[13px] leading-relaxed text-ink-3">
                  Visitors see the name, description, rules, fee, performance, the number of stocks and the largest one or two. The full basket and your
                  original prompt unlock for anyone who buys.
                </p>
              )}
              {account ? (
                <button type="button" onClick={confirm} disabled={saving} className={`${BUY_BUTTON} mt-5`}>
                  {saving ? "Publishing…" : "Publish index"}
                </button>
              ) : (
                <>
                  <SignInLink next={remix ? `/create?remix=${encodeURIComponent(remix.id)}` : manual ? "/create" : `/create?q=${encodeURIComponent(query ?? "")}`}
                    className={`${BUY_BUTTON} mt-5 grid place-items-center`}>Sign in to publish</SignInLink>
                  <p className="mt-2 text-center text-[13px] text-ink-3">Your index is saved in this tab and will be here when you come back.</p>
                </>
              )}
              <button type="button" onClick={() => setReviewing(false)} className={`${QUIET_BUTTON} mt-1`}>
                Edit
              </button>
            </div>
          ) : (
            <div className="space-y-5 p-5">
              <label className="block">
                <span className="text-[13px] font-medium text-ink-2">Index name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="AI Leaders"
                  maxLength={32}
                  className="mt-1.5 w-full rounded-xl border border-line px-3.5 py-2.5 text-[15px] outline-none placeholder:text-ink-3 focus:border-brand"
                />
                {nameError && <span className="mt-1 block text-[13px] text-down">{nameError}</span>}
              </label>

              <div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[14px] font-medium">{cap < 1 ? `Trim back to ${exactPct(cap)} without asking` : "Rebalance without asking"}</span>
                  <Toggle on={autoTrim} onChange={setAutoTrim} label="Trim automatically" />
                </div>
                {autoTrim ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
                    <span>Most it may trade at once</span>
                    <Pills options={AUTO_LIMITS.map((v) => ({ value: v, label: pct(v, 0) }))} value={maxAutoTrade} onChange={setMaxAutoTrade} />
                  </div>
                ) : (
                  <p className="mt-2 text-[13px] text-ink-2">It will ask you every time.</p>
                )}
              </div>

              <div>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-medium">Creator fee per purchase</span>
                  <span className="flex items-center rounded-xl border border-line px-3 focus-within:border-brand">
                    <input inputMode="decimal" aria-label="Creator fee, percent" value={feeText} maxLength={5}
                      onChange={(e) => setFeeText(e.target.value.replace(/[^\d.]/g, ""))}
                      className="num w-14 py-2 text-right text-[15px] font-semibold outline-none" />
                    <span className="pl-1 text-[15px] text-ink-2">%</span>
                  </span>
                </label>
                <p className={`mt-1.5 text-[13px] ${parsedFee === null ? "text-down" : "text-ink-2"}`}>
                  {parsedFee === null
                    ? `Enter 0 to ${feePercent(MAX_FEE_BPS)}, up to two decimals.`
                    : `0 to ${feePercent(MAX_FEE_BPS)}. ${feeBps ? `A $1,000 buy pays you ${usd(1000 * feeBps / 10_000)}.` : "Free to buy."}`}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[14px] font-medium">Show the full basket to everyone</span>
                  <Toggle on={publicBasket} onChange={setPublicBasket} label="Public basket" />
                </div>
                <p className="mt-2 text-[13px] text-ink-2">
                  {publicBasket ? "Anyone can see every holding and weight." : "Off: only buyers see every holding. Visitors see the rules, performance and top holdings."}
                </p>
              </div>

              <label className="block">
                <span className="text-[13px] font-medium text-ink-2">Public description (optional)</span>
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} rows={2}
                  placeholder="What this index is for, without naming every stock"
                  className="mt-1.5 w-full resize-none rounded-xl border border-line px-3.5 py-2.5 text-[14px] outline-none placeholder:text-ink-3 focus:border-brand" />
              </label>

              <button type="button" onClick={() => setReviewing(true)} disabled={!canReview} className={BUY_BUTTON}>
                Review rules
              </button>
            </div>
          )}
        </Tray>
      </div>
    </div>
  );
}

function ReviewRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-ink-3">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}
