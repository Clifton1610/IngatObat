import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { cronAuthorized } from "@/lib/cron-auth";
import { DEMO_EMAIL, ensureFreshDemoAccount } from "@/lib/demo";
import { rateLimit } from "@/lib/rate-limit";
import { runTick } from "@/lib/worker-tick";
import { createUser, resetDb } from "./helpers";

const saved = { ...process.env };
afterEach(() => {
  process.env.CRON_SECRET = saved.CRON_SECRET;
  process.env.DEMO_ACCOUNT = saved.DEMO_ACCOUNT;
});

describe("cron endpoint authorization", () => {
  const req = (url: string, auth?: string) => new Request(url, auth ? { headers: { authorization: auth } } : {});

  it("refuses when CRON_SECRET is missing or too short", () => {
    delete process.env.CRON_SECRET;
    expect(cronAuthorized(req("https://x/api/cron/tick", "Bearer anything"))).toBe("not_configured");
    process.env.CRON_SECRET = "short";
    expect(cronAuthorized(req("https://x/api/cron/tick", "Bearer short"))).toBe("not_configured");
  });

  it("accepts the Bearer header or ?secret=, rejects anything else", () => {
    process.env.CRON_SECRET = "s3cret-s3cret-s3cret";
    expect(cronAuthorized(req("https://x/api/cron/tick", "Bearer s3cret-s3cret-s3cret"))).toBe("ok");
    expect(cronAuthorized(req("https://x/api/cron/tick?secret=s3cret-s3cret-s3cret"))).toBe("ok");
    expect(cronAuthorized(req("https://x/api/cron/tick", "Bearer wrong"))).toBe("unauthorized");
    expect(cronAuthorized(req("https://x/api/cron/tick"))).toBe("unauthorized");
  });
});

describe("demo account", () => {
  beforeEach(resetDb);
  const day1 = new Date("2026-12-27T03:00:00Z"); // 10:00 WIB
  const day2 = new Date("2026-12-27T17:30:00Z"); // 00:30 WIB the next day

  it("does nothing when disabled", async () => {
    process.env.DEMO_ACCOUNT = "false";
    expect(await ensureFreshDemoAccount(day1)).toBeNull();
    expect(await prisma.user.count()).toBe(0);
  });

  it("builds once per WIB day and never touches other users", async () => {
    process.env.DEMO_ACCOUNT = "true";
    const other = await createUser("real@user.test");
    const first = await ensureFreshDemoAccount(day1);
    expect(first?.rebuilt).toBe(true);
    expect(await prisma.doseEvent.count({ where: { userId: first!.userId } })).toBe(112);

    expect((await ensureFreshDemoAccount(new Date(day1.getTime() + 3 * 3600_000)))?.rebuilt).toBe(false);

    // A visitor's change is gone after the next day's rebuild.
    await prisma.medication.create({ data: { userId: first!.userId, name: "Coretan", timesOfDay: '["08:00"]', startDate: "2026-12-27" } });
    const second = await ensureFreshDemoAccount(day2);
    expect(second?.rebuilt).toBe(true);
    expect(await prisma.medication.count({ where: { userId: second!.userId } })).toBe(3);
    expect(await prisma.user.findUnique({ where: { id: other.id } })).not.toBeNull();
    expect(await prisma.user.count({ where: { email: DEMO_EMAIL } })).toBe(1);
  });

  it("concurrent rebuilds end with exactly one demo user", async () => {
    process.env.DEMO_ACCOUNT = "true";
    const results = await Promise.allSettled([ensureFreshDemoAccount(day1), ensureFreshDemoAccount(day1), ensureFreshDemoAccount(day1)]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await prisma.user.count({ where: { email: DEMO_EMAIL } })).toBe(1);
  });
});

describe("cron tick housekeeping", () => {
  beforeEach(resetDb);

  it("purges expired sessions and rate-limit windows", async () => {
    process.env.DEMO_ACCOUNT = "false";
    const now = new Date("2026-12-27T03:00:00Z");
    const user = await createUser();
    await prisma.session.create({ data: { userId: user.id, tokenHash: "old", expiresAt: new Date(now.getTime() - 1000) } });
    await prisma.session.create({ data: { userId: user.id, tokenHash: "live", expiresAt: new Date(now.getTime() + 1000) } });
    await rateLimit("t:x", 5, 60_000, now.getTime() - 5 * 60_000);
    const r = await runTick(now);
    expect(r.housekeeping).toEqual(["rateLimits: 1 purged", "sessions: 1 expired removed"]);
    expect(await prisma.session.findMany({ select: { tokenHash: true } })).toEqual([{ tokenHash: "live" }]);
  });
});
