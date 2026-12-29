/**
 * Cross-site request check for state-changing API calls (CSRF defense in
 * depth, on top of SameSite=Lax cookies and the JSON-only body rule).
 *
 * Browsers send `Origin` (and `Sec-Fetch-Site`) on every cross-site POST, so
 * a request whose Origin is another site is refused. Requests without these
 * headers come from non-browser clients (curl, the cron service), which
 * cannot carry the user's cookie anyway.
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isCrossSiteRequest(method: string, headers: Headers): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return true; // "null" or garbage origin from a sandboxed/opaque context
  }
  const hosts = [headers.get("x-forwarded-host"), headers.get("host")]
    .flatMap((h) => (h ? h.split(",") : []))
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return !hosts.includes(originHost);
}
