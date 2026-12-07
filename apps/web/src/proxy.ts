import { NextResponse, type NextRequest } from "next/server";
import { DASHBOARD_URL, SESSION_COOKIE, dashboardUrl } from "@mandate/config";

/**
 * The landing page is for visitors. Someone with a session goes straight to the app. The cookie is only visible
 * here when both apps share a host, and on a single domain the dashboard has already made this check.
 */
export function proxy(request: NextRequest) {
  if (!DASHBOARD_URL || !request.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();
  return NextResponse.redirect(dashboardUrl("/explore"));
}

export const config = { matcher: "/" };
