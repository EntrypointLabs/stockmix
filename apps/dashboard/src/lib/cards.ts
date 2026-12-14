import { z } from "zod";
import { valueOf, type Prices } from "./engine";
import type { Index } from "./index-model";
import type { Stock } from "./universe";

/** Ids of the card designs; their colours and artwork live in `components/gift-card.tsx`. */
export const CARD_DESIGNS = ["signal", "cobalt", "marigold", "leaf", "violet", "ink"] as const;
export type CardDesign = (typeof CARD_DESIGNS)[number];

export const MAX_CARD_COPIES = 100;
export const MAX_CARD_INDEXES = 6;
export const MAX_CARD_DETAILS = 4;
export const CARD_CENTS = { min: 100, max: 100_000 };

/** A card's secret, which is also its link. Unless the card names one person, anyone holding it can claim. */
export const cardCode = z.string().regex(/^[\w-]{16}$/);

/** Facts the sender prints on the card, in the name and value shape NFT metadata uses. */
export type CardDetail = { trait_type: string; value: string };

const cardWallet = z.string().trim().toLowerCase().regex(/^0x[0-9a-f]{40}$/);
const cardEmail = z.string().trim().toLowerCase().pipe(z.email().max(200));

/** Reads what a sender typed as the one person a card is for: an email address or a wallet address. */
export function parseRecipient(text: string): { email: string } | { wallet: `0x${string}` } | null {
  const wallet = cardWallet.safeParse(text);
  if (wallet.success) return { wallet: wallet.data as `0x${string}` };
  const email = cardEmail.safeParse(text);
  return email.success ? { email: email.data } : null;
}

export const newCard = z.object({
  /** Chosen by the browser, so a retried request can't pay for a second card. */
  requestId: z.uuid(),
  /** One index, or several to give each person one of them at random. */
  indexIds: z.array(z.string().min(1).max(120)).min(1).max(MAX_CARD_INDEXES)
    .refine((ids) => new Set(ids).size === ids.length),
  cents: z.number().int().min(CARD_CENTS.min).max(CARD_CENTS.max),
  copies: z.number().int().min(1).max(MAX_CARD_COPIES),
  design: z.enum(CARD_DESIGNS),
  to: z.string().trim().max(30).default(""),
  from: z.string().trim().max(30).default(""),
  message: z.string().trim().max(140).default(""),
  details: z.array(z.object({
    trait_type: z.string().trim().min(1).max(20), value: z.string().trim().min(1).max(30),
  })).max(MAX_CARD_DETAILS).default([]),
  /** Creator fee per card the sender was shown. The card is refused if it is now higher. */
  feeCents: z.number().int().min(0),
  /** The one person who may claim, as an email or a wallet address. Without it, anyone with the link can. */
  only: z.string().refine((text) => parseRecipient(text) !== null).nullable().default(null),
  /** Set for a card paid from the sender's wallet: the address of its link key in the MandateCards contract. */
  link: cardWallet.nullable().default(null),
}).refine((card) => !card.only || card.copies === 1)
  .refine((card) => !card.link || (card.copies === 1 && card.indexIds.length === 1));
export type NewCard = z.infer<typeof newCard>;

/** What a card shows of an index: only what a signed-out reader may see. */
export type CardFace = { id: string; name: string; weights: number[]; stocks: { symbol: string; icon?: string | null }[] };

export type GiftCardView = {
  code: string;
  cents: number;
  copies: number;
  remaining: number;
  design: CardDesign;
  to: string;
  from: string;
  /** The sender's username, always shown because `from` is free text. */
  sender: string;
  message: string;
  details: CardDetail[];
  faces: CardFace[];
  createdAt: number;
  /** True once the sender has taken back whatever was unclaimed. */
  closed: boolean;
  /** Who the card is for, when only one person may claim it. The sender sees it in full, anyone else a hint. */
  only: { kind: "email" | "wallet"; label: string; yours: boolean; /** In full, once the reader has proved it's theirs. */ wallet?: `0x${string}` } | null;
  /** The card's link key address, when its shares are held by the MandateCards contract. */
  link: `0x${string}` | null;
  /** True when the reader sent this card. */
  mine: boolean;
  /** What the reader got from it, once they have claimed. */
  claim: { indexId: string; at: number } | null;
};

export function cardFace(index: Index, stocks: Stock[], prices: Prices): CardFace {
  const icon = (symbol: string) => stocks.find((stock) => stock.symbol === symbol)?.icon;
  const weights = index.locked?.mark ?? valueOf(index.positions, index.cash, prices).weights;
  const shown = index.locked?.teaser ?? index.positions.map((position, i) => ({ symbol: position.symbol, weight: weights[i] }));
  return {
    id: index.id, name: index.name, weights,
    stocks: [...shown].sort((a, b) => b.weight - a.weight).slice(0, 3).map(({ symbol }) => ({ symbol, icon: icon(symbol) })),
  };
}
