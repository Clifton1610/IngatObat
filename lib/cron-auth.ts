import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Check the shared secret of a scheduler call. Accepts
 * "Authorization: Bearer <CRON_SECRET>" (what Vercel Cron sends) or, for
 * schedulers that cannot set headers, a "?secret=" query parameter.
 */
export function cronAuthorized(req: Request): "ok" | "unauthorized" | "not_configured" {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return "not_configured";
  const header = req.headers.get("authorization");
  const given = header?.startsWith("Bearer ") ? header.slice(7) : new URL(req.url).searchParams.get("secret");
  if (!given) return "unauthorized";
  // Compare fixed-length hashes in constant time.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) ? "ok" : "unauthorized";
}
