import { NextResponse, type NextRequest } from "next/server";

/**
 * The landing page is for visitors. Someone with a session goes straight to the app; if the session turns out to
 * have expired, Explore still works signed out.
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.get("mandate_session")?.value) return NextResponse.next();
  return NextResponse.redirect(new URL("/explore", request.url));
}

export const config = { matcher: "/" };
