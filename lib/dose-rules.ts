/**
 * Pure, deterministic dose rules. No database access here, so every rule is
 * unit-testable with plain objects and a fixed `now`.
 */
import { DoseStatus } from "./validation";
import { addDays, toWibDate, wibToUtc } from "./time";

export const MISSED_AFTER_MINUTES = 60;
export const MAX_SNOOZES = 2;
export const UNDO_WINDOW_MINUTES = 5;
export const LOW_STOCK_DAYS = 3;

const MIN = 60_000;

/** Statuses the user can still act on. */
export const OPEN_STATUSES: readonly DoseStatus[] = ["pending", "snoozed"];
/** Statuses counted in adherence. */
export const FINAL_STATUSES: readonly DoseStatus[] = ["taken", "skipped", "missed"];

export interface DoseLike {
  status: DoseStatus | string;
  scheduledAt: Date;
  snoozedUntil: Date | null;
  snoozeCount: number;
  takenAt: Date | null;
}

// ---------- Schedule generation ----------

export interface ScheduleSource {
  timesOfDay: string[]; // "HH:mm" WIB
  startDate: string; // WIB "YYYY-MM-DD"
  endDate: string | null;
  scheduleEffectiveFrom: Date;
  archivedAt: Date | null;
}

/**
 * UTC instants this medication is scheduled for on a WIB date.
 * Doses before `scheduleEffectiveFrom` are never generated, so creating or
 * editing a medication never produces doses in the past (which would
 * immediately count as missed).
 */
export function scheduledInstantsForDate(med: ScheduleSource, dateStr: string): Date[] {
  if (med.archivedAt) return [];
  if (dateStr < med.startDate) return [];
  if (med.endDate && dateStr > med.endDate) return [];
  return med.timesOfDay
    .map((t) => wibToUtc(dateStr, t))
    .filter((at) => at.getTime() >= med.scheduleEffectiveFrom.getTime());
}

// ---------- Deadlines and missed detection ----------

/** The moment the user is expected to act: the later of scheduled and snoozed time. */
export function dueAt(dose: Pick<DoseLike, "scheduledAt" | "snoozedUntil">): Date {
  const s = dose.scheduledAt.getTime();
  const z = dose.snoozedUntil?.getTime() ?? 0;
  return new Date(Math.max(s, z));
}

/** A dose becomes missed 60 minutes after the later of scheduledAt / snoozedUntil. */
export function missedDeadline(dose: Pick<DoseLike, "scheduledAt" | "snoozedUntil">): Date {
  return new Date(dueAt(dose).getTime() + MISSED_AFTER_MINUTES * MIN);
}

export function isOpen(status: string): boolean {
  return (OPEN_STATUSES as readonly string[]).includes(status);
}

export function shouldBeMissed(dose: DoseLike, now: Date): boolean {
  return isOpen(dose.status) && now.getTime() >= missedDeadline(dose).getTime();
}

// ---------- Action rules ----------

export type DoseAction =
  | { action: "take" }
  | { action: "snooze"; minutes: 15 | 30 }
  | { action: "skip"; reason: string }
  | { action: "undo" };

export type RuleResult =
  | { ok: true; noop?: false }
  | { ok: true; noop: true; message: string } // idempotent repeat, nothing to change
  | { ok: false; code: string; message: string };

/**
 * Decide whether an action is allowed for a dose at `now`.
 * Repeating the same final action (e.g. tapping "Taken" twice) is a no-op,
 * not an error, which keeps logging idempotent.
 */
export function checkAction(dose: DoseLike, action: DoseAction, now: Date): RuleResult {
  const status = dose.status;

  if (action.action === "undo") {
    if (status !== "taken" || !dose.takenAt) {
      return { ok: false, code: "not_taken", message: "Hanya dosis yang sudah diminum yang bisa dibatalkan." };
    }
    if (now.getTime() - dose.takenAt.getTime() > UNDO_WINDOW_MINUTES * MIN) {
      return { ok: false, code: "undo_expired", message: "Batas waktu pembatalan (5 menit) sudah lewat." };
    }
    return { ok: true };
  }

  if (action.action === "take" && status === "taken") {
    return { ok: true, noop: true, message: "Dosis ini sudah tercatat diminum." };
  }
  if (action.action === "skip" && status === "skipped") {
    return { ok: true, noop: true, message: "Dosis ini sudah tercatat dilewati." };
  }

  if (!isOpen(status)) {
    const label = status === "missed" ? "terlewat" : status === "taken" ? "diminum" : "dilewati";
    return { ok: false, code: "final", message: `Dosis ini sudah berstatus ${label} dan tidak bisa diubah.` };
  }
  if (shouldBeMissed(dose, now)) {
    return { ok: false, code: "missed", message: "Dosis ini sudah lewat lebih dari 60 menit dan tercatat terlewat." };
  }
  if (now.getTime() < dose.scheduledAt.getTime() - 12 * 60 * MIN) {
    return { ok: false, code: "too_early", message: "Dosis ini belum dijadwalkan untuk hari ini." };
  }

  if (action.action === "snooze") {
    if (dose.snoozeCount >= MAX_SNOOZES) {
      return { ok: false, code: "snooze_limit", message: "Dosis ini sudah ditunda 2 kali (batas maksimal)." };
    }
  }
  return { ok: true };
}

/** New snoozedUntil: counted from now (or from the scheduled time if it is still ahead). */
export function snoozeUntil(dose: Pick<DoseLike, "scheduledAt">, minutes: 15 | 30, now: Date): Date {
  const base = Math.max(now.getTime(), dose.scheduledAt.getTime());
  return new Date(base + minutes * MIN);
}

/** Amount to remove from stock for one dose: never below zero. */
export function stockDeduction(stock: number | null, quantityPerDose: number): number | null {
  if (stock === null) return null;
  return Math.min(stock, quantityPerDose);
}

export function isLowStock(stock: number | null, quantityPerDose: number, dosesPerDay: number): boolean {
  if (stock === null || dosesPerDay === 0) return false;
  return stock < quantityPerDose * dosesPerDay * LOW_STOCK_DAYS;
}

/** Whole days the current stock lasts, or null if stock is not tracked. */
export function daysOfStockLeft(stock: number | null, quantityPerDose: number, dosesPerDay: number): number | null {
  if (stock === null || dosesPerDay === 0 || quantityPerDose <= 0) return null;
  return Math.floor(stock / (quantityPerDose * dosesPerDay));
}

// ---------- Adherence ----------

export interface AdherenceCounts {
  taken: number;
  skipped: number;
  missed: number;
  pending: number;
  /** taken / (taken + skipped + missed) * 100, or null if nothing is final yet. */
  percent: number | null;
}

/** Adherence % = taken / (taken + skipped + missed). Pending/future doses are excluded. */
export function adherence(events: { status: string }[]): AdherenceCounts {
  let taken = 0, skipped = 0, missed = 0, pending = 0;
  for (const e of events) {
    if (e.status === "taken") taken++;
    else if (e.status === "skipped") skipped++;
    else if (e.status === "missed") missed++;
    else pending++;
  }
  const denom = taken + skipped + missed;
  return { taken, skipped, missed, pending, percent: denom === 0 ? null : Math.round((taken / denom) * 1000) / 10 };
}

/**
 * Streak = consecutive WIB days, ending today or yesterday, on which every
 * scheduled dose was taken.
 * - Today counts if all of today's doses are already taken.
 * - If today still has open doses (and nothing failed), the streak ends yesterday.
 * - If today already has a skipped or missed dose, the streak is 0.
 * - Days with no scheduled doses are neutral (neither count nor break).
 */
export function streak(events: { status: string; scheduledAt: Date }[], now: Date): number {
  if (events.length === 0) return 0;
  const byDay = new Map<string, string[]>();
  let earliest = toWibDate(now);
  for (const e of events) {
    const d = toWibDate(e.scheduledAt);
    if (d < earliest) earliest = d;
    const list = byDay.get(d) ?? [];
    list.push(e.status);
    byDay.set(d, list);
  }

  const today = toWibDate(now);
  const todays = byDay.get(today) ?? [];
  let count = 0;
  if (todays.some((s) => s === "skipped" || s === "missed")) return 0;
  if (todays.length > 0 && todays.every((s) => s === "taken")) count++;

  for (let d = addDays(today, -1); d >= earliest; d = addDays(d, -1)) {
    const day = byDay.get(d);
    if (!day || day.length === 0) continue;
    if (day.every((s) => s === "taken")) count++;
    else break;
  }
  return count;
}
