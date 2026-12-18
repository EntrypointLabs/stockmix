import {
  applyProposal,
  checkMandate,
  type Basket,
  type Flag,
  type Mandate,
  type Position,
  type Prices,
  type Proposal,
} from "./engine";
import type { FeeChange } from "./fees";
import { exactPct, pct, slug } from "./format";
import type { RemixSource } from "./remix";
import type { Stock, Theme } from "./universe";

export type LogEntry = {
  at: number;
  kind: "published" | "bought" | "redeemed" | "auto" | "approved" | "needs-approval" | "fee" | "visibility";
  text: string;
};

/**
 * What a reader who hasn't bought a gated index gets instead of its basket. Computed on the server from the
 * full positions, so the chart and stats still work without sending the holdings.
 */
export type LockedView = {
  /** Number of stocks in the basket. */
  holdings: number;
  /** The largest one or two holdings, shown as a teaser. */
  teaser: { symbol: string; weight: number }[];
  nav: number;
  series: number[];
  cashWeight: number;
  /** Anonymous slice sizes for the index's mark: the teaser's weights, then the rest split evenly. */
  mark: number[];
  pendingTrim: boolean;
};

/** The coin a creator launched for their index on BaseStonk (Base mainnet). */
export type IndexCoin = {
  address: `0x${string}`;
  symbol: string;
  name: string;
  /** The wallet that launched it and earns its creator fees. */
  creator: `0x${string}`;
  launchedAt: number;
};

export type Index = {
  id: string;
  name: string;
  creator: string;
  ownerId?: string;
  sample?: boolean;
  priceFactors?: Prices;
  hue: number;
  themes: Theme[];
  holders: number;
  createdAt: number;
  prompt: string;
  /** Units of each stock, and dollars of cash, backing one index token. */
  positions: Position[];
  cash: number;
  reasons: Record<string, { why: string; shapedBy: string }>;
  flags: Flag[];
  mandate: Mandate;
  supply: number;
  pending: Proposal | null;
  snapshotPrices?: Prices;
  log: LogEntry[];
  /** Short public description. Falls back to a summary of the themes and rules. */
  description?: string;
  /** True when the creator chose to show the full basket to everyone. Gated by default. */
  publicBasket?: boolean;
  /** A fee increase announced in advance; see `planFeeChange`. */
  feeChange?: FeeChange | null;
  /** Set when this index was started from another one. */
  remixOf?: RemixSource;
  /** The index's coin, once the creator has launched one. */
  coin?: IndexCoin;
  /** Present only on a redacted copy: the basket is hidden from this reader. */
  locked?: LockedView;
};

export const LAUNCH_PRICE = 100;
export const STARTING_USDC = 10_000;

export function pricesFrom(stocks: Stock[], shocks: Record<string, number>): Prices {
  const out: Prices = {};
  for (const s of stocks) if (s.price != null) out[s.symbol] = s.price * (shocks[s.symbol] ?? 1);
  return out;
}

export function draftIndex(input: {
  name: string;
  creator: string;
  prompt: string;
  basket: Basket;
  mandate: Mandate;
  prices: Prices;
  themes: Theme[];
  hue?: number;
  holders?: number;
  createdAt?: number;
  supply?: number;
}): Index {
  const { basket, prices } = input;
  const createdAt = input.createdAt ?? Date.now();
  return {
    id: slug(input.name),
    name: input.name,
    creator: input.creator,
    hue: input.hue ?? hueOf(input.name),
    themes: input.themes,
    holders: input.holders ?? 0,
    createdAt,
    prompt: input.prompt,
    positions: basket.holdings.map((h) => ({
      symbol: h.symbol,
      units: (LAUNCH_PRICE * h.weight) / prices[h.symbol],
      target: h.weight,
    })),
    cash: LAUNCH_PRICE * basket.cash,
    reasons: Object.fromEntries(
      basket.holdings.map((h) => [h.symbol, { why: h.why, shapedBy: h.shapedBy }]),
    ),
    flags: basket.flags,
    mandate: input.mandate,
    supply: input.supply ?? 0,
    pending: null,
    log: [
      {
        at: createdAt,
        kind: "published",
        text: `@${input.creator} published this index with its rules locked in`,
      },
    ],
  };
}

function hueOf(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function settle(index: Index, prices: Prices): Index {
  if (index.snapshotPrices) return index;
  const proposal = checkMandate(index.positions, index.cash, prices, index.mandate);
  if (!proposal) return index.pending ? { ...index, pending: null } : index;

  const breached = proposal.breaches
    .map((b) => `${b.symbol} reached ${pct(b.weight)}`)
    .join(", ");
  const cap = exactPct(index.mandate.maxWeight);

  if (proposal.allowed) {
    return {
      ...index,
      ...applyProposal(index.positions, index.cash, prices, proposal),
      pending: null,
      log: [
        {
          at: Date.now(),
          kind: "auto",
          text: `${breached}, over the ${cap} cap. Trimmed back to ${cap} automatically, as the rules allow.`,
        },
        ...index.log,
      ],
    };
  }
  if (index.pending) return { ...index, pending: proposal };
  return {
    ...index,
    pending: proposal,
    log: [
      {
        at: Date.now(),
        kind: "needs-approval",
        text: `${breached}, over the ${cap} cap. ${proposal.blockedBy}, so nothing was traded.`,
      },
      ...index.log,
    ],
  };
}


export type Holding = {
  tokens: number; cost: number;
  /** The linked wallets its stocks are in, the largest share first. Only set when the app trades real stocks. */
  wallets?: { address: `0x${string}`; share: number }[];
};
export type Account = {
  id: string; handle: string; email: string;
  /** Display name and photo (a small data URL) from Profile or first-sign-in setup. */
  name?: string | null; avatar?: string | null;
  /** False until a new Privy account finishes setup on /welcome. */
  onboarded?: boolean;
};
export type Order = {
  id: string; indexId: string; indexName: string; side: "buy" | "sell";
  amount: number; fee: number; units: number; price: number; at: number;
  /** True when the units came from a gift card, so the account paid nothing. */
  gift?: boolean;
};
export type CreatorIndex = {
  indexId: string;
  /** Creator fees from buys plus payments to unlock the basket for remixing. */
  earnings: number;
  buyVolume: number; purchases: number;
  holders: { handle: string; units: number }[];
  recentPurchases: { id: string; handle: string; amount: number; fee: number; at: number }[];
  /** Other accounts' buys per UTC day (days since the epoch) over the last 30 days. */
  daily?: { day: number; fees: number; volume: number; buys: number }[];
};
export type Desk = {
  account: Account | null; usdc: number; held: Record<string, Holding>;
  indexes: Index[]; orders: Order[]; creator: CreatorIndex[];
  /** Wallets the account has linked by signature, lower-case. */
  wallets: `0x${string}`[];
  /** Usernames the account follows. */
  following: string[];
  /** Posts from people the account follows that it hasn't seen yet. */
  feedUnseen: number;
  /** True when the reader's country may not trade (the United States). Set by the API from the request. */
  restricted?: boolean;
  /** The linked wallet `usdc` was read from, which buys are paid with. Only set when the app trades real stocks. */
  payFrom?: `0x${string}`;
  /** USDC in all the linked wallets together. Only set when the app trades real stocks. */
  cash?: number;
  /** True when the wallet balances couldn't be read, so `usdc` and `held` may be out of date. */
  balancesUnknown?: boolean;
};
export const creatorFeeCents = (amount: number, bps: number) => Math.round(amount * bps / 10_000);
