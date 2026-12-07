import { checkMandate, valueOf, type Prices } from "./engine";
import { currentFee, upcomingFee } from "./fees";
import { exactPct } from "./format";
import { indexSeries } from "./history";
import type { Index, LogEntry } from "./index-model";
import { THEME_LABEL } from "./universe";

/** What we know about the reader when deciding whether they see the full basket. */
export type Reader = { id: string; holds: ReadonlySet<string>; bought: ReadonlySet<string>; unlocked: ReadonlySet<string> } | null;

/** The creator, anyone holding the index, anyone who bought it or paid to unlock it, or everyone if the creator opened it. */
export function canSeeBasket(index: Index, reader: Reader) {
  if (index.publicBasket || index.snapshotPrices) return true;
  if (!reader) return false;
  return (!!index.ownerId && index.ownerId === reader.id) || reader.holds.has(index.id) || reader.bought.has(index.id) || reader.unlocked.has(index.id);
}

/** One teaser holding for 3–4 stocks, two for 5 or more, none below that: never more than half the basket. */
export const teaserCount = (holdings: number) => Math.max(0, Math.min(2, Math.floor((holdings - 1) / 2)));

/** The description shown to everyone. The creator's own prompt is not: with the public engine it rebuilds the basket. */
export function publicDescription(index: Index) {
  if (index.description?.trim()) return index.description.trim();
  const themes = new Intl.ListFormat("en", { type: "conjunction" }).format(index.themes.map((theme) => THEME_LABEL[theme]));
  const m = index.mandate;
  return `${themes ? `${themes} index` : "Index"} of ${index.locked?.holdings ?? index.positions.length} stocks, ` +
    `up to ${exactPct(m.maxWeight)} per company${m.cashFloor > 0 ? `, with at least ${exactPct(m.cashFloor)} in cash` : ""}.`;
}

/** Activity entries name holdings ("NVDA reached 34.8%"), so readers without access get a version without them. */
export function publicLogEntry(entry: LogEntry, index: Index): LogEntry {
  const cap = exactPct(index.mandate.maxWeight);
  switch (entry.kind) {
    case "auto":
      return { ...entry, text: `A holding went over the ${cap} cap and was trimmed back automatically, as the rules allow.` };
    case "needs-approval":
      return { ...entry, text: `A holding went over the ${cap} cap. The trim needs the creator’s approval, so nothing was traded.` };
    case "approved":
      return { ...entry, text: `The creator approved trimming a holding back to the ${cap} cap.` };
    case "published":
    case "fee":
    case "visibility":
      return entry;
    default:
      return { ...entry, text: "The basket changed." };
  }
}

/** Applies a fee change that has come due, so readers see the fee an order placed now would pay. */
export function withCurrentFee(index: Index, now: number): Index {
  const feeBps = currentFee(index, now);
  const feeChange = upcomingFee(index, now);
  if (feeBps === index.mandate.feeBps && feeChange === (index.feeChange ?? null)) return index;
  return { ...index, mandate: { ...index.mandate, feeBps }, feeChange };
}

/**
 * The copy of an index sent to a reader who may not see its basket: no positions beyond the teaser, no reasons
 * for hidden holdings, no simulated price moves (they name symbols), no trim proposal, and an activity log
 * without symbols. Performance is computed here from the full basket so the chart still renders.
 */
export function redactIndex(index: Index, prices: Prices, live: Prices): Index {
  const { nav, weights, cashWeight } = valueOf(index.positions, index.cash, prices);
  const ranked = index.positions.map((p, i) => ({ symbol: p.symbol, weight: weights[i] }))
    .sort((a, b) => b.weight - a.weight);
  const teaser = ranked.slice(0, teaserCount(ranked.length));
  const hidden = ranked.length - teaser.length;
  const hiddenWeight = Math.max(0, 1 - cashWeight - teaser.reduce((total, t) => total + t.weight, 0));
  const pendingTrim = !!index.pending && !!checkMandate(index.positions, index.cash, prices, index.mandate);
  const locked = {
    holdings: ranked.length,
    teaser,
    nav,
    series: indexSeries(index.positions, index.cash, live, index.priceFactors ?? {}),
    cashWeight,
    mark: [...teaser.map((t) => t.weight), ...Array.from({ length: hidden }, () => hiddenWeight / hidden)],
    pendingTrim,
  };
  const visible = new Set(teaser.map((t) => t.symbol));
  return {
    id: index.id, name: index.name, creator: index.creator, ownerId: index.ownerId, sample: index.sample,
    hue: index.hue, themes: index.themes, holders: index.holders, createdAt: index.createdAt, supply: index.supply,
    prompt: "", description: publicDescription({ ...index, locked }),
    positions: [], cash: index.cash,
    reasons: Object.fromEntries(Object.entries(index.reasons).filter(([symbol]) => visible.has(symbol))),
    flags: index.flags, mandate: index.mandate, feeChange: index.feeChange ?? null, publicBasket: false,
    pending: null, log: index.log.map((entry) => publicLogEntry(entry, index)), locked,
    ...(index.remixOf ? { remixOf: index.remixOf } : {}),
    ...(index.coin ? { coin: index.coin } : {}),
  };
}
