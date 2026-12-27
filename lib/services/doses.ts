/**
 * Dose event service: on-demand generation, missed detection, and the
 * idempotent Taken / Snooze / Skip / Undo actions.
 *
 * Idempotency strategy: every state change is a conditional `updateMany`
 * that only matches the expected current status. If two requests race (a
 * double tap, or a tap plus a chat confirmation), only one update matches;
 * the other sees count = 0 and returns the current state as a no-op. Stock
 * changes happen in the same transaction as the status change, so stock is
 * deducted exactly once.
 */
import { Prisma, type DoseEvent, type Medication } from "@prisma/client";
import { prisma } from "../db";
import { AppError, notFound } from "../errors";
import { parseList } from "../lists";
import {
  checkAction,
  dueAt,
  missedDeadline,
  scheduledInstantsForDate,
  shouldBeMissed,
  snoozeUntil,
  stockDeduction,
  type DoseAction,
  MISSED_AFTER_MINUTES,
  UNDO_WINDOW_MINUTES,
} from "../dose-rules";
import { toWibDate, toWibTime, wibDayRange } from "../time";
import type { Actor } from "../validation";

type Tx = Prisma.TransactionClient | typeof prisma;

// ---------- Generation ----------

/**
 * Make sure DoseEvent rows exist for the given WIB dates. Safe to call
 * concurrently: the unique (medicationId, scheduledAt) constraint means a
 * duplicate insert fails and is ignored.
 */
export async function ensureDoseEvents(userId: string, dates: string[]): Promise<number> {
  const meds = await prisma.medication.findMany({ where: { userId, archivedAt: null } });
  return ensureDoseEventsForMeds(meds, dates);
}

export async function ensureDoseEventsForMeds(meds: Medication[], dates: string[]): Promise<number> {
  if (meds.length === 0 || dates.length === 0) return 0;
  const wanted: { userId: string; medicationId: string; scheduledAt: Date }[] = [];
  for (const med of meds) {
    const source = { ...med, timesOfDay: parseList(med.timesOfDay) };
    for (const date of dates) {
      for (const at of scheduledInstantsForDate(source, date)) {
        wanted.push({ userId: med.userId, medicationId: med.id, scheduledAt: at });
      }
    }
  }
  if (wanted.length === 0) return 0;

  const sorted = [...dates].sort();
  const existing = await prisma.doseEvent.findMany({
    where: {
      medicationId: { in: meds.map((m) => m.id) },
      scheduledAt: { gte: wibDayRange(sorted[0]).start, lt: wibDayRange(sorted[sorted.length - 1]).end },
    },
    select: { medicationId: true, scheduledAt: true },
  });
  const have = new Set(existing.map((e) => `${e.medicationId}|${e.scheduledAt.getTime()}`));

  const missing = wanted.filter((row) => !have.has(`${row.medicationId}|${row.scheduledAt.getTime()}`));
  if (missing.length === 0) return 0;
  // One round trip. skipDuplicates (ON CONFLICT DO NOTHING) makes concurrent
  // generators safe: the unique (medicationId, scheduledAt) key wins.
  const { count } = await prisma.doseEvent.createMany({ data: missing, skipDuplicates: true });
  return count;
}

// ---------- Missed detection ----------

/** Mark every open dose past its deadline as missed (actor: system). */
export async function markMissedDoses(now = new Date(), userId?: string): Promise<number> {
  const cutoff = new Date(now.getTime() - MISSED_AFTER_MINUTES * 60_000);
  // Coarse DB filter, exact rule check in code.
  const candidates = await prisma.doseEvent.findMany({
    where: {
      ...(userId ? { userId } : {}),
      status: { in: ["pending", "snoozed"] },
      scheduledAt: { lte: cutoff },
    },
  });
  let count = 0;
  for (const dose of candidates) {
    if (!shouldBeMissed(dose, now)) continue;
    const changed = await prisma.$transaction(async (tx) => {
      const res = await tx.doseEvent.updateMany({
        where: { id: dose.id, status: dose.status },
        data: { status: "missed", statusChangedAt: now, statusChangedBy: "system" },
      });
      if (res.count === 1) {
        await tx.doseStatusLog.create({
          data: { doseEventId: dose.id, fromStatus: dose.status, toStatus: "missed", actor: "system", detail: "auto: >60 menit" },
        });
      }
      return res.count;
    });
    count += changed;
  }
  return count;
}

// ---------- Views ----------

export interface DoseView {
  id: string;
  medicationId: string;
  medicationName: string;
  strength: string | null;
  form: string | null;
  instructions: string | null;
  notes: string | null;
  quantityPerDose: number;
  unit: string;
  scheduledAt: string;
  timeWib: string;
  dateWib: string;
  status: string;
  snoozedUntil: string | null;
  snoozeCount: number;
  takenAt: string | null;
  skipReason: string | null;
  missedAt: string;
  canUndoUntil: string | null;
}

export type DoseWithMed = DoseEvent & { medication: Medication };

export function toDoseView(d: DoseWithMed): DoseView {
  return {
    id: d.id,
    medicationId: d.medicationId,
    medicationName: d.medication.name,
    strength: d.medication.strength,
    form: d.medication.form,
    instructions: d.medication.instructions,
    notes: d.medication.notes,
    quantityPerDose: d.medication.quantityPerDose,
    unit: d.medication.unit,
    scheduledAt: d.scheduledAt.toISOString(),
    timeWib: toWibTime(d.scheduledAt),
    dateWib: toWibDate(d.scheduledAt),
    status: d.status,
    snoozedUntil: d.snoozedUntil?.toISOString() ?? null,
    snoozeCount: d.snoozeCount,
    takenAt: d.takenAt?.toISOString() ?? null,
    skipReason: d.skipReason,
    missedAt: missedDeadline(d).toISOString(),
    canUndoUntil:
      d.status === "taken" && d.takenAt
        ? new Date(d.takenAt.getTime() + UNDO_WINDOW_MINUTES * 60_000).toISOString()
        : null,
  };
}

/** Today's doses for the user, generating rows and updating missed status first. */
export async function getDosesForDate(userId: string, dateStr: string, now = new Date()): Promise<DoseView[]> {
  await ensureDoseEvents(userId, [dateStr]);
  await markMissedDoses(now, userId);
  const { start, end } = wibDayRange(dateStr);
  const doses = await prisma.doseEvent.findMany({
    where: { userId, scheduledAt: { gte: start, lt: end } },
    include: { medication: true },
    orderBy: [{ scheduledAt: "asc" }, { medication: { name: "asc" } }],
  });
  return doses.map(toDoseView);
}

// ---------- Actions ----------

export interface DoseActionResult {
  dose: DoseView;
  /** True when the request repeated an already-applied action. */
  noop: boolean;
  message: string;
  stockAfter: number | null;
}

async function loadOwnedDose(tx: Tx, userId: string, doseId: string): Promise<DoseWithMed> {
  const dose = await tx.doseEvent.findFirst({ where: { id: doseId, userId }, include: { medication: true } });
  if (!dose) throw notFound("Dosis");
  return dose;
}

/** Check an action without applying it (used to preview assistant proposals). */
export async function previewDoseAction(userId: string, doseId: string, action: DoseAction, now = new Date()) {
  const dose = await loadOwnedDose(prisma, userId, doseId);
  return { dose: toDoseView(dose), check: checkAction(dose, action, now) };
}

const SUCCESS_MESSAGES: Record<DoseAction["action"], string> = {
  take: "Dosis tercatat sudah diminum.",
  snooze: "Pengingat ditunda.",
  skip: "Dosis tercatat dilewati.",
  undo: "Catatan minum dibatalkan.",
};

export function applyDoseAction(
  userId: string,
  doseId: string,
  action: DoseAction,
  actor: Actor,
  now = new Date(),
): Promise<DoseActionResult> {
  return applyDoseActionTx(userId, doseId, action, actor, now);
}

/**
 * Concurrency: the medication row is locked (SELECT ... FOR UPDATE) for the
 * whole transaction, so actions on doses of the same medication run one at a
 * time across every server instance. Stock is then read fresh and can never
 * be double-deducted or go below zero. The conditional updates below still
 * make repeated requests for the same dose a no-op.
 */
async function applyDoseActionTx(
  userId: string,
  doseId: string,
  action: DoseAction,
  actor: Actor,
  now: Date,
): Promise<DoseActionResult> {
  const result = await prisma.$transaction(async (tx) => {
    const owned = await loadOwnedDose(tx, userId, doseId);
    await tx.$queryRaw`SELECT id FROM "Medication" WHERE id = ${owned.medicationId} FOR UPDATE`;
    // Re-read after taking the lock: another request may have just committed.
    const dose = await loadOwnedDose(tx, userId, doseId);

    // Lazily apply the missed rule before deciding.
    if (shouldBeMissed(dose, now)) {
      const res = await tx.doseEvent.updateMany({
        where: { id: dose.id, status: dose.status },
        data: { status: "missed", statusChangedAt: now, statusChangedBy: "system" },
      });
      if (res.count === 1) {
        await tx.doseStatusLog.create({
          data: { doseEventId: dose.id, fromStatus: dose.status, toStatus: "missed", actor: "system", detail: "auto: >60 menit" },
        });
      }
      return { kind: "error" as const, error: new AppError(409, "missed", "Dosis ini sudah lewat lebih dari 60 menit dan tercatat terlewat.") };
    }

    const check = checkAction(dose, action, now);
    if (!check.ok) return { kind: "error" as const, error: new AppError(409, check.code, check.message) };
    if (check.noop) return { kind: "noop" as const, message: check.message };

    const base = { statusChangedAt: now, statusChangedBy: actor };
    let data: Prisma.DoseEventUpdateManyMutationInput;
    let expected: string[] = ["pending", "snoozed"];
    let stockDelta = 0;
    let toStatus: string;
    let detail: string | undefined;

    switch (action.action) {
      case "take": {
        const deduct = stockDeduction(dose.medication.stock, dose.medication.quantityPerDose);
        data = { ...base, status: "taken", takenAt: now, quantityDeducted: deduct };
        stockDelta = -(deduct ?? 0);
        toStatus = "taken";
        break;
      }
      case "snooze": {
        data = { ...base, status: "snoozed", snoozedUntil: snoozeUntil(dose, action.minutes, now), snoozeCount: { increment: 1 } };
        toStatus = "snoozed";
        detail = `${action.minutes} menit`;
        // Guard the snooze limit atomically as well.
        expected = ["pending", "snoozed"];
        break;
      }
      case "skip": {
        data = { ...base, status: "skipped", skipReason: action.reason };
        toStatus = "skipped";
        detail = action.reason;
        break;
      }
      case "undo": {
        const restore = dose.quantityDeducted ?? 0;
        data = { ...base, status: dose.snoozedUntil ? "snoozed" : "pending", takenAt: null, quantityDeducted: null };
        expected = ["taken"];
        stockDelta = restore;
        toStatus = dose.snoozedUntil ? "snoozed" : "pending";
        break;
      }
    }

    const res = await tx.doseEvent.updateMany({
      where: {
        id: dose.id,
        status: { in: expected },
        ...(action.action === "snooze" ? { snoozeCount: dose.snoozeCount } : {}),
        ...(action.action === "undo" ? { takenAt: dose.takenAt } : {}),
      },
      data,
    });
    if (res.count === 0) {
      // Lost a race with a concurrent request: report the current state.
      return { kind: "noop" as const, message: "Status dosis sudah berubah, menampilkan status terbaru." };
    }
    if (stockDelta !== 0 && dose.medication.stock !== null) {
      await tx.medication.update({ where: { id: dose.medicationId }, data: { stock: { increment: stockDelta } } });
    }
    await tx.doseStatusLog.create({
      data: { doseEventId: dose.id, fromStatus: dose.status, toStatus, actor, detail },
    });
    return { kind: "ok" as const, message: SUCCESS_MESSAGES[action.action] };
  });

  if (result.kind === "error") throw result.error;
  const fresh = await loadOwnedDose(prisma, userId, doseId);
  return {
    dose: toDoseView(fresh),
    noop: result.kind === "noop",
    message: result.message,
    stockAfter: fresh.medication.stock,
  };
}

/** Doses that need a push now: due, open, and not yet notified for this due time. */
export async function findDosesToNotify(now = new Date()) {
  const windowStart = new Date(now.getTime() - MISSED_AFTER_MINUTES * 60_000);
  const candidates = await prisma.doseEvent.findMany({
    where: {
      status: { in: ["pending", "snoozed"] },
      OR: [
        { status: "pending", scheduledAt: { lte: now, gt: windowStart } },
        { status: "snoozed", snoozedUntil: { lte: now, gt: windowStart } },
      ],
    },
    include: { medication: true },
  });
  return candidates.filter((d) => !d.notifiedAt || d.notifiedAt.getTime() < dueAt(d).getTime());
}

/**
 * Atomically claim a notification so overlapping worker runs never send the
 * same reminder twice. Returns true if this caller won the claim.
 */
export async function claimNotification(dose: DoseEvent, now = new Date()): Promise<boolean> {
  const due = dueAt(dose);
  const res = await prisma.doseEvent.updateMany({
    where: {
      id: dose.id,
      status: { in: ["pending", "snoozed"] },
      OR: [{ notifiedAt: null }, { notifiedAt: { lt: due } }],
    },
    data: { notifiedAt: now },
  });
  return res.count === 1;
}
