import type { NextRequest } from "next/server";
import { z } from "zod";
import { execute } from "@/lib/solana/jupiter";
import { json, refuse } from "@/lib/solana/request";

const body = z.object({ signedTransaction: z.base64().max(4000), requestId: z.string().min(1).max(200) });

export async function POST(request: NextRequest) {
  const refused = refuse(request);
  if (refused) return refused;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "This order can’t be read. Try again." }, 400);
  try {
    const result = await execute(parsed.data.signedTransaction, parsed.data.requestId);
    if (result.status !== "Success" || !result.signature)
      return json({ error: result.error ?? "The swap didn’t go through. Nothing was charged for it.", signature: result.signature }, 502);
    return json({ signature: result.signature });
  } catch (error) {
    console.error(`solana execute: ${error instanceof Error ? error.message : error}`);
    return json({ error: "Couldn’t confirm the swap. Check your wallet before trying again." }, 502);
  }
}
