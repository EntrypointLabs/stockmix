import { NextRequest, NextResponse } from "next/server";
import { syncOracle } from "@/lib/oracle-sync";

/** Brings the testnet oracle up to date. Called by Vercel Cron and by the on-chain panel when it opens. */
export async function GET(request: NextRequest) {
  void request.headers;
  try {
    return NextResponse.json(await syncOracle(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "error" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
