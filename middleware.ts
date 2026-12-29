import { NextResponse, type NextRequest } from "next/server";
import { isCrossSiteRequest } from "./lib/security/origin";

const SESSION_COOKIE = "io_session";
const PUBLIC_PAGES = ["/masuk", "/daftar"];

/**
 * - API: refuse state-changing requests from other sites (CSRF defense in
 *   depth). Authentication itself is checked in every route (requireUser).
 * - Pages: redirect visitors without a session cookie to the login page.
 *   This is only a UX shortcut; the API validates the session in the database.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/api/")) {
    if (isCrossSiteRequest(req.method, req.headers)) {
      return NextResponse.json(
        { error: { code: "cross_site", message: "Permintaan dari situs lain ditolak." } },
        { status: 403 },
      );
    }
    return NextResponse.next();
  }

  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  // Public pages stay reachable even with a (possibly stale) cookie, which
  // avoids redirect loops after a session expires server-side.
  if (PUBLIC_PAGES.includes(pathname)) return NextResponse.next();
  if (!hasSession) return NextResponse.redirect(new URL("/masuk", req.url));
  return NextResponse.next();
}

export const config = {
  // Skip Next internals and static/PWA files.
  matcher: ["/((?!_next|favicon.ico|icons|manifest.webmanifest|sw.js|robots.txt).*)"],
};
