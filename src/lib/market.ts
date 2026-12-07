"use client";

import { valueOf } from "./engine";
import { change, indexSeries, stockSeries, loadHistory } from "./history";
import { pricesFrom, type Index } from "./index-model";
import type { Stock } from "./universe";

export function useMarket(stocks: Stock[]) {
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
