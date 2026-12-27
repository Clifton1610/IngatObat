import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { purgeExpiredRateLimits, rateLimit } from "@/lib/rate-limit";
import { resetDb } from "./helpers";

describe("database rate limiter", () => {
  beforeEach(resetDb);

  it("allows up to the limit within a window, then blocks with a retry time", async () => {
    const t = Date.UTC(2026, 11, 27, 1, 0, 10);
    for (let i = 0; i < 3; i++) expect((await rateLimit("t:u1", 3, 60_000, t)).ok).toBe(true);
    const blocked = await rateLimit("t:u1", 3, 60_000, t);
    expect(blocked).toEqual({ ok: false, retryAfterSec: 50 });
    // Other subjects and the next window are independent.
    expect((await rateLimit("t:u2", 3, 60_000, t)).ok).toBe(true);
    expect((await rateLimit("t:u1", 3, 60_000, t + 60_000)).ok).toBe(true);
  });

  it("counts concurrent requests exactly (shared across instances)", async () => {
    const t = Date.UTC(2026, 11, 27, 2, 0, 0);
    const results = await Promise.all(Array.from({ length: 10 }, () => rateLimit("t:burst", 4, 60_000, t)));
    expect(results.filter((r) => r.ok)).toHaveLength(4);
  });

  it("purges expired windows", async () => {
    const t = Date.UTC(2026, 11, 27, 3, 0, 0);
    await rateLimit("t:old", 5, 60_000, t);
    expect(await purgeExpiredRateLimits(new Date(t + 120_000))).toBe(1);
    expect(await prisma.rateLimit.count()).toBe(0);
  });
});
