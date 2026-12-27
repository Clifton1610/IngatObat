/**
 * Fixed-window rate limiter backed by the database, so the limit holds
 * across every server instance (Vercel runs many short-lived instances; an
 * in-memory counter would reset per instance).
 *
 * One atomic upsert per check: Postgres' INSERT ... ON CONFLICT DO UPDATE
 * increments the counter without a race.
 */
import { prisma } from "./db";

export interface RateLimitResult {
  ok: boolean;
  retryAfterSec: number;
}

export async function rateLimit(name: string, limit: number, windowMs: number, now = Date.now()): Promise<RateLimitResult> {
  const windowIndex = Math.floor(now / windowMs);
  const windowEnd = (windowIndex + 1) * windowMs;
  const row = await prisma.rateLimit.upsert({
    where: { key: `${name}:${windowIndex}` },
    create: { key: `${name}:${windowIndex}`, count: 1, expiresAt: new Date(windowEnd) },
    update: { count: { increment: 1 } },
    select: { count: true },
  });
  return row.count <= limit ? { ok: true, retryAfterSec: 0 } : { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowEnd - now) / 1000)) };
}

/** Remove counters whose window has ended (called from the cron tick). */
export async function purgeExpiredRateLimits(now = new Date()): Promise<number> {
  return (await prisma.rateLimit.deleteMany({ where: { expiresAt: { lt: now } } })).count;
}

/** Best-effort client IP behind Vercel's proxy (Vercel sets x-forwarded-for). */
export function clientIp(req: Request): string {
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
