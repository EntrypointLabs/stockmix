"use client";

import { useEffect, useMemo, useState } from "react";
import { valueOf } from "./engine";
import { change, indexSeries, stockSeries, loadHistory } from "./history";
import { pricesFrom, type Index } from "./index-model";
import { useStore } from "./store";
import type { Stock } from "./universe";

/** Histories fetched since the page loaded, shared by every component. Null marks one that didn't come back. */
const fetched = new Map<string, number[] | null>();
const BATCH = 40;
/** A missing history can be a brief outage, so it is asked for again after this long. */
const RETRY_MS = 5 * 60_000;

/** Adds the histories a page didn't ship, for the stocks in `drafted` and in every index whose basket is visible. */
function useHistories(listed: Stock[], drafted: string[]) {
  const indexes = useStore((state) => state.indexes);
  const [version, setVersion] = useState(0);
  const shipped = useMemo(() => new Map(listed.map((stock) => [stock.symbol, !!stock.history])), [listed]);
  const wanted = [...new Set([...drafted, ...indexes.flatMap((index) => index.positions.map((position) => position.symbol))])]
    .filter((symbol) => shipped.get(symbol) === false && !fetched.has(symbol)).sort().slice(0, BATCH).join(",");
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    fetch(`/api/history?symbols=${encodeURIComponent(wanted)}`)
      .then((response) => response.ok ? response.json() as Promise<Record<string, number[]>> : Promise.reject(new Error(String(response.status))))
      .catch(() => ({} as Record<string, number[]>))
      .then((histories) => {
        const symbols = wanted.split(","), missing = symbols.filter((symbol) => !histories[symbol]);
        for (const symbol of symbols) fetched.set(symbol, histories[symbol] ?? fetched.get(symbol) ?? null);
        if (live) setVersion((current) => current + 1);
        if (missing.length) setTimeout(() => {
          for (const symbol of missing) if (!fetched.get(symbol)) fetched.delete(symbol);
          setVersion((current) => current + 1);
        }, RETRY_MS);
      });
    return () => { live = false; };
  }, [wanted]);
  // `version` changes when `fetched` does.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => listed.map((stock) => stock.history || !fetched.get(stock.symbol) ? stock : { ...stock, history: fetched.get(stock.symbol)! }), [listed, version]);
}

export function useMarket(listed: Stock[], drafted: string[] = []) {
  const stocks = useHistories(listed, drafted);
  loadHistory(stocks);
  const live = pricesFrom(stocks, {});
  const pricesFor = (index: Index) => index.snapshotPrices ?? pricesFrom(stocks, index.priceFactors ?? {});
  const bySymbol = new Map(stocks.map((s) => [s.symbol, s]));

  const stats = (index: Index) => {
    // A gated index arrives without its holdings, with performance computed on the server.
    if (index.locked) {
      const { nav, series, cashWeight, mark, teaser } = index.locked;
      return {
        nav, cashWeight, series, weights: mark,
        d1: change(series, 1), d30: change(series, 30), assets: nav * index.supply, parts: teaser,
      };
    }
    const v = valueOf(index.positions, index.cash, pricesFor(index));
    const series = indexSeries(index.positions, index.cash, index.snapshotPrices ?? live, index.snapshotPrices ? {} : index.priceFactors ?? {});
    return {
      ...v,
      series,
      d1: change(series, 1),
      d30: change(series, 30),
      assets: v.nav * index.supply,
      parts: index.positions.map((p, i) => ({ symbol: p.symbol, weight: v.weights[i] })),
    };
  };

  const stock = (symbol: string, factor = 1) => {
    const series = stockSeries(symbol, live[symbol] ?? 0, factor);
    return { series, d1: change(series, 1) };
  };

  return { live, prices: live, pricesFor, bySymbol, stats, stock };
}

export const shortName = (name: string) =>
  name.replace(/,? (Inc\.?|Corporation|Corp\.?|PBC|Platforms.*|\.com.*|Systems.*|Internet Group.*)$/i, "").replace(/\.com$/i, "");
