import { describe, expect, it } from "vitest";
import { adherence, checkAction, isLowStock, missedDeadline, shouldBeMissed, snoozeUntil, stockDeduction, streak } from "@/lib/dose-rules";
import { wibToUtc } from "@/lib/time";

const at = (t: string, d = "2026-12-21") => wibToUtc(d, t);
const dose = (over: Partial<Parameters<typeof checkAction>[0]> = {}) => ({
  status: "pending",
  scheduledAt: at("08:00"),
  snoozedUntil: null,
  snoozeCount: 0,
  takenAt: null,
  ...over,
});

describe("missed-dose detection", () => {
  it("is missed exactly 60 minutes after the scheduled time", () => {
    expect(shouldBeMissed(dose(), at("08:59"))).toBe(false);
    expect(shouldBeMissed(dose(), at("09:00"))).toBe(true);
  });

  it("uses the later of scheduledAt and snoozedUntil", () => {
    const snoozed = dose({ status: "snoozed", snoozedUntil: at("08:30"), snoozeCount: 1 });
    expect(missedDeadline(snoozed).toISOString()).toBe(at("09:30").toISOString());
    expect(shouldBeMissed(snoozed, at("09:15"))).toBe(false);
    expect(shouldBeMissed(snoozed, at("09:30"))).toBe(true);
  });

  it("never marks final statuses as missed", () => {
    expect(shouldBeMissed(dose({ status: "taken", takenAt: at("08:05") }), at("12:00"))).toBe(false);
    expect(shouldBeMissed(dose({ status: "skipped" }), at("12:00"))).toBe(false);
  });

  it("rejects actions on a dose that should already be missed", () => {
    const r = checkAction(dose(), { action: "take" }, at("09:10"));
    expect(r.ok).toBe(false);
  });
});

describe("dose action rules", () => {
  it("repeating 'take' is an idempotent no-op", () => {
    const r = checkAction(dose({ status: "taken", takenAt: at("08:05") }), { action: "take" }, at("08:06"));
    expect(r).toMatchObject({ ok: true, noop: true });
  });

  it("allows at most 2 snoozes", () => {
    expect(checkAction(dose({ snoozeCount: 1, status: "snoozed", snoozedUntil: at("08:15") }), { action: "snooze", minutes: 15 }, at("08:16")).ok).toBe(true);
    const r = checkAction(dose({ snoozeCount: 2, status: "snoozed", snoozedUntil: at("08:30") }), { action: "snooze", minutes: 15 }, at("08:31"));
    expect(r).toMatchObject({ ok: false, code: "snooze_limit" });
  });

  it("snoozes from now, or from the scheduled time if it is still ahead", () => {
    expect(snoozeUntil(dose(), 15, at("08:10")).toISOString()).toBe(at("08:25").toISOString());
    expect(snoozeUntil(dose(), 30, at("07:50")).toISOString()).toBe(at("08:30").toISOString());
  });

  it("undo works within 5 minutes of taking, then becomes final", () => {
    const taken = dose({ status: "taken", takenAt: at("08:05") });
    expect(checkAction(taken, { action: "undo" }, at("08:10")).ok).toBe(true);
    expect(checkAction(taken, { action: "undo" }, at("08:11"))).toMatchObject({ ok: false, code: "undo_expired" });
  });

  it("final statuses cannot be changed", () => {
    expect(checkAction(dose({ status: "missed" }), { action: "take" }, at("10:00"))).toMatchObject({ ok: false, code: "final" });
    expect(checkAction(dose({ status: "skipped" }), { action: "take" }, at("08:10"))).toMatchObject({ ok: false, code: "final" });
  });
});

describe("stock", () => {
  it("never goes below zero", () => {
    expect(stockDeduction(1, 2)).toBe(1);
    expect(stockDeduction(0, 1)).toBe(0);
    expect(stockDeduction(null, 1)).toBeNull();
  });

  it("warns when stock covers fewer than 3 days", () => {
    // 2 tablets x 2 per day x 3 days = 12
    expect(isLowStock(11, 2, 2)).toBe(true);
    expect(isLowStock(12, 2, 2)).toBe(false);
    expect(isLowStock(null, 1, 2)).toBe(false);
  });
});

describe("adherence math", () => {
  it("taken / (taken + skipped + missed), excluding pending", () => {
    const r = adherence([{ status: "taken" }, { status: "taken" }, { status: "taken" }, { status: "missed" }, { status: "pending" }, { status: "snoozed" }]);
    expect(r).toMatchObject({ taken: 3, missed: 1, pending: 2, percent: 75 });
    expect(adherence([{ status: "pending" }]).percent).toBeNull();
  });

  it("streak counts consecutive fully-taken WIB days ending today or yesterday", () => {
    const ev = (d: string, s: string) => ({ status: s, scheduledAt: at("08:00", d) });
    const events = [
      ev("2026-12-17", "missed"),
      ev("2026-12-18", "taken"),
      ev("2026-12-19", "taken"),
      ev("2026-12-20", "taken"),
      ev("2026-12-21", "pending"), // today, not done yet: streak ends yesterday
    ];
    expect(streak(events, at("09:30"))).toBe(3);
    expect(streak([...events.slice(0, 4), ev("2026-12-21", "taken")], at("09:30"))).toBe(4);
    expect(streak([...events.slice(0, 4), ev("2026-12-21", "missed")], at("10:00"))).toBe(0);
  });

  it("days without scheduled doses are neutral", () => {
    const ev = (d: string, s: string) => ({ status: s, scheduledAt: at("08:00", d) });
    expect(streak([ev("2026-12-18", "taken"), ev("2026-12-20", "taken")], at("06:00"))).toBe(2);
  });
});
