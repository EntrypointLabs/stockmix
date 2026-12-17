import type { NextRequest } from "next/server";
import { z } from "zod";
import { quotedPrice } from "@/lib/solana/check";
import { USDC_DECIMALS } from "@/lib/solana/config";
import { execute } from "@/lib/solana/jupiter";
import { json, refuse, solanaAddress } from "@/lib/solana/request";
import { getSolanaStocks } from "@/lib/solana/stocks";

const body = z.object({ signedTransaction: z.base64().max(4000), requestId: z.string().min(1).max(200), mint: solanaAddress });

export async function POST(request: NextRequest) {
  const refused = refuse(request);
  if (refused) return refused;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "This order can’t be read. Try again." }, 400);
  try {
    const result = await execute(parsed.data.signedTransaction, parsed.data.requestId);
    if (result.status !== "Success" || !result.signature)
      return json({ error: result.error ?? "The swap didn’t go through. Nothing was charged for it.", signature: result.signature }, 422);
    const controls = (await getSolanaStocks().catch(() => [])).find((stock) => stock.address === parsed.data.mint)?.controls;
    const spent = Number(result.totalInputAmount) / 10 ** USDC_DECIMALS;
    // The fill is what reached the wallet after slippage and fees; without those amounts the client keeps the quote.
    const fill = controls && spent > 0 && Number(result.totalOutputAmount) > 0 ? quotedPrice(spent, result.totalOutputAmount!, controls) : {};
    return json({ signature: result.signature, ...fill });
  } catch (error) {
    console.error(`solana execute: ${error instanceof Error ? error.message : error}`);
    return json({ error: "Couldn’t confirm the swap yet." }, 504);
  }
}
