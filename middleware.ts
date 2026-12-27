import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "io_session";
const PUBLIC_PAGES = ["/masuk", "/daftar"];

/**
 * Redirect visitors without a session cookie to the login page.
 * This is only a UX shortcut: every API route still validates the session
 * against the database (lib/api.ts requireUser).
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  // Public pages stay reachable even with a (possibly stale) cookie, which
  // avoids redirect loops after a session expires server-side.
  if (PUBLIC_PAGES.includes(pathname)) return NextResponse.next();
  if (!hasSession) return NextResponse.redirect(new URL("/masuk", req.url));
  return NextResponse.next();
}

export const config = {
  // Pages only: skip API routes, Next internals, and static/PWA files.
  matcher: ["/((?!api|_next|favicon.ico|icons|manifest.webmanifest|sw.js|robots.txt).*)"],
};
