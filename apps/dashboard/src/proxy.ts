import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, WEB_URL, webUrl } from "@mandate/config";

/**
 * The landing page is for visitors and lives in the web app. Someone with a session goes straight to the app; if
 * the session turns out to have expired, Explore still works signed out. Everyone else gets the landing: served
 * from this domain when WEB_ORIGIN is set, otherwise by sending them to the web app's own address.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.get(SESSION_COOKIE)?.value) return NextResponse.redirect(new URL("/explore", request.url));
  const webOrigin = process.env.WEB_ORIGIN?.trim();
  if (webOrigin) return NextResponse.rewrite(new URL("/", webOrigin));
  if (WEB_URL) return NextResponse.redirect(webUrl());
  return NextResponse.next();
}

export const config = { matcher: "/" };
