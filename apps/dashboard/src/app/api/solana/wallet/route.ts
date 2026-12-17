import type { NextRequest } from "next/server";
import { json, solanaAddress } from "@/lib/solana/request";
import { walletBalances } from "@/lib/solana/rpc";

export async function GET(request: NextRequest) {
  const owner = solanaAddress.safeParse(request.nextUrl.searchParams.get("owner"));
  if (!owner.success) return json({ error: "Not a Solana address." }, 400);
  try {
    return json(await walletBalances(owner.data));
  } catch (error) {
    console.error(`solana wallet: ${error instanceof Error ? error.message : error}`);
    return json({ error: "Couldn’t reach Solana." }, 502);
  }
}
