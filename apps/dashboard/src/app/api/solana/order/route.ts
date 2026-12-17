import type { NextRequest } from "next/server";
import { z } from "zod";
import { canBuy, gap, MAX_PRICE_GAP, quotedPrice, verdictFor } from "@/lib/solana/check";
import { MIN_ORDER_USD, USDC_DECIMALS } from "@/lib/solana/config";
import { order } from "@/lib/solana/jupiter";
import { json, refuse, solanaAddress } from "@/lib/solana/request";
import { getSolanaStocks } from "@/lib/solana/stocks";

const body = z.object({ mint: solanaAddress, usdc: z.number().min(MIN_ORDER_USD).max(25_000), taker: solanaAddress });

export async function POST(request: NextRequest) {
  const refused = refuse(request);
  if (refused) return refused;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: `Each stock needs at least $${MIN_ORDER_USD}.` }, 400);
  const { mint, usdc, taker } = parsed.data;
  try {
    const stock = (await getSolanaStocks()).find((item) => item.address === mint);
    if (!stock?.controls) return json({ error: "This stock isn’t available to buy." }, 404);
    const { verdict, reason } = verdictFor(stock);
    if (!canBuy(verdict)) return json({ error: `${stock.symbol}: ${reason}` }, 409);
    const quote = await order(mint, BigInt(Math.round(usdc * 10 ** USDC_DECIMALS)), taker);
    if (!quote.transaction) return json({ error: quote.errorMessage ?? "No route to buy this right now." }, 409);
    const { shares, price } = quotedPrice(usdc, quote.outAmount, stock.controls);
    if (gap(price, stock.price) > MAX_PRICE_GAP)
      return json({ error: `${stock.symbol}: this order would pay more than ${MAX_PRICE_GAP * 100}% over the market price.` }, 409);
    return json({ transaction: quote.transaction, requestId: quote.requestId, shares, price });
  } catch (error) {
    console.error(`solana order: ${error instanceof Error ? error.message : error}`);
    return json({ error: "Couldn’t get a price for this order. Try again." }, 502);
  }
}
