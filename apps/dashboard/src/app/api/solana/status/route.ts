import type { NextRequest } from "next/server";
import { z } from "zod";
import { json, refuse } from "@/lib/solana/request";
import { swapStatus } from "@/lib/solana/rpc";

const body = z.object({ signedTransaction: z.base64().max(4000) });

export async function POST(request: NextRequest) {
  const refused = refuse(request);
  if (refused) return refused;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "This swap can’t be read." }, 400);
  try {
    return json(await swapStatus(parsed.data.signedTransaction));
  } catch (error) {
    console.error(`solana status: ${error instanceof Error ? error.message : error}`);
    return json({ error: "Couldn’t check the swap. Try again." }, 502);
  }
}
