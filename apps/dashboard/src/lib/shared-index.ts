import { z } from "zod";
import { feeBpsSchema } from "./fees";
import type { Prices } from "./engine";
import type { Index } from "./store";
import { THEME_LABEL, type Theme } from "./universe";

const fraction = z.number().min(0).max(1);
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,14}$/);
export const maxSnapshotLength = 24_000;

export const snapshotSchema = z.object({
  version: z.literal(1),
  name: z.string().min(1).max(32),
  creator: z.string().min(1).max(32),
  hue: z.number().min(0).max(360),
  themes: z.array(z.custom<Theme>((value) => typeof value === "string" && Object.hasOwn(THEME_LABEL, value))).max(10),
  prompt: z.string().max(1200),
  cash: z.number().min(0).max(1e12),
  createdAt: z.number().int().positive().max(8.64e15),
  positions: z.array(z.object({
    symbol,
    units: z.number().min(0).max(1e12),
    target: fraction,
    quote: z.number().positive().max(1e12),
    why: z.string().max(500),
    shapedBy: z.string().max(500),
  })).min(1).max(20),
  flags: z.array(z.object({
    kind: z.enum(["unavailable", "no-price", "cap-unmet", "excluded", "no-theme"]),
    title: z.string().max(500),
    detail: z.string().max(1000),
  })).max(100),
  mandate: z.object({
    maxWeight: fraction,
    cashFloor: fraction,
    tolerance: fraction,
    autoTrim: z.boolean(),
    maxAutoTrade: fraction,
    feeBps: feeBpsSchema,
  }),
}).refine(({ positions, cash }) =>
  new Set(positions.map((p) => p.symbol)).size === positions.length &&
  cash + positions.reduce((total, p) => total + p.units * p.quote, 0) > 0,
);

export function encodeSnapshot(index: Index, prices: Prices) {
  const { name, creator, hue, themes, prompt, cash, createdAt, positions, reasons, flags, mandate } = index;
  const snapshot = snapshotSchema.parse({
    version: 1, name, creator, hue, themes, prompt, cash, createdAt, flags, mandate,
    positions: positions.map((p) => ({ ...p, ...reasons[p.symbol], quote: prices[p.symbol] })),
  });
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const encoded = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  if (encoded.length > maxSnapshotLength) throw new Error("Snapshot is too large");
  return encoded;
}

export function restoreSnapshot(value: unknown, id: string): Index | null {
  const parsed = snapshotSchema.safeParse(value);
  if (!parsed.success) return null;
  const { positions, version: _version, ...metadata } = parsed.data;
  void _version;
  return {
    ...metadata,
    id,
    positions: positions.map(({ symbol, units, target }) => ({ symbol, units, target })),
    reasons: Object.fromEntries(positions.map(({ symbol, why, shapedBy }) => [symbol, { why, shapedBy }])),
    snapshotPrices: Object.fromEntries(positions.map(({ symbol, quote }) => [symbol, quote])),
    holders: 0,
    supply: 0,
    pending: null,
    log: [],
  };
}
