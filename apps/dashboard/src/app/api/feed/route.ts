import { SESSION_COOKIE } from "@mandate/config";
import { NextResponse, type NextRequest } from "next/server";
import { sessionAccount } from "@/lib/desk-session";
import { syncedRead } from "@/lib/desk-sync";
import { feedQuery } from "@/lib/social";
import { readFeed } from "@/lib/social-db";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  const query = feedQuery.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!query.success) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  return NextResponse.json(await syncedRead(() => readFeed(sessionAccount(token), query.data)), { headers });
}
