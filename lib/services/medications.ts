import { Prisma, type Medication } from "@prisma/client";
import { prisma } from "../db";
import { AppError, notFound } from "../errors";
import { parseList, stringifyList } from "../lists";
import { daysOfStockLeft, isLowStock } from "../dose-rules";
import { checkMedicationSafety, type SafetyWarning } from "../safety";
import type { MedicationCreateInput, MedicationUpdateInput } from "../validation";
import { getProfile } from "./profile";

export interface MedicationView {
  id: string;
  name: string;
  strength: string | null;
  form: string | null;
  instructions: string | null;
  notes: string | null;
  timesOfDay: string[];
  startDate: string;
  endDate: string | null;
  quantityPerDose: number;
  unit: string;
  stock: number | null;
  lowStock: boolean;
  daysLeft: number | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export function toMedicationView(m: Medication): MedicationView {
  const times = parseList(m.timesOfDay);
  return {
    id: m.id,
    name: m.name,
    strength: m.strength,
    form: m.form,
    instructions: m.instructions,
    notes: m.notes,
    timesOfDay: times,
    startDate: m.startDate,
    endDate: m.endDate,
    quantityPerDose: m.quantityPerDose,
    unit: m.unit,
    stock: m.stock,
    lowStock: isLowStock(m.stock, m.quantityPerDose, times.length),
    daysLeft: daysOfStockLeft(m.stock, m.quantityPerDose, times.length),
    archived: m.archivedAt !== null,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

export async function listMedications(userId: string, includeArchived = false): Promise<MedicationView[]> {
  const meds = await prisma.medication.findMany({
    where: { userId, ...(includeArchived ? {} : { archivedAt: null }) },
    orderBy: [{ archivedAt: "asc" }, { name: "asc" }],
  });
  return meds.map(toMedicationView);
}

export async function getOwnedMedication(userId: string, id: string): Promise<Medication> {
  const med = await prisma.medication.findFirst({ where: { id, userId } });
  if (!med) throw notFound("Obat");
  return med;
}

/** Run the deterministic allergy/intolerance check against the user's profile. */
export async function safetyWarningsFor(
  userId: string,
  med: { name: string; strength?: string | null; form?: string | null; instructions?: string | null; notes?: string | null },
): Promise<SafetyWarning[]> {
  const profile = await getProfile(userId);
  return checkMedicationSafety(med, profile);
}

/**
 * Create a medication. If the safety check finds a match and the caller has
 * not acknowledged it, nothing is written and a 409 with the warnings is
 * returned so the UI can ask the user to confirm.
 */
export async function createMedication(
  userId: string,
  input: Omit<MedicationCreateInput, "acknowledgeWarnings"> & { acknowledgeWarnings?: boolean },
  now = new Date(),
  /** Pass a transaction client to create several medications atomically. */
  db: Prisma.TransactionClient = prisma,
): Promise<{ medication: MedicationView; warnings: SafetyWarning[] }> {
  const warnings = await safetyWarningsFor(userId, input);
  if (warnings.length > 0 && !input.acknowledgeWarnings) {
    throw new AppError(409, "safety_warning", "Obat ini cocok dengan alergi/intoleransi di profil Anda.", { warnings });
  }
  const med = await db.medication.create({
    data: {
      userId,
      name: input.name,
      strength: input.strength,
      form: input.form,
      instructions: input.instructions,
      notes: input.notes,
      timesOfDay: stringifyList(input.timesOfDay),
      startDate: input.startDate,
      endDate: input.endDate,
      quantityPerDose: input.quantityPerDose,
      unit: input.unit,
      stock: input.stock,
      scheduleEffectiveFrom: startOfMinute(now),
    },
  });
  return { medication: toMedicationView(med), warnings };
}

/**
 * Update a medication. Schedule changes only affect the future:
 * - past dose events are never rewritten;
 * - not-yet-acted, not-yet-due doses that no longer fit the new schedule
 *   are removed, and new ones are generated on demand.
 */
export async function updateMedication(
  userId: string,
  id: string,
  input: MedicationUpdateInput,
  now = new Date(),
): Promise<{ medication: MedicationView; warnings: SafetyWarning[] }> {
  const existing = await getOwnedMedication(userId, id);
  if (existing.archivedAt) throw new AppError(409, "archived", "Obat yang sudah dihapus tidak bisa diubah.");

  const merged = {
    name: input.name ?? existing.name,
    strength: input.strength !== undefined ? input.strength : existing.strength,
    form: input.form !== undefined ? input.form : existing.form,
    instructions: input.instructions !== undefined ? input.instructions : existing.instructions,
    notes: input.notes !== undefined ? input.notes : existing.notes,
    startDate: input.startDate ?? existing.startDate,
    endDate: input.endDate !== undefined ? input.endDate : existing.endDate,
  };
  if (merged.endDate && merged.endDate < merged.startDate) {
    throw new AppError(400, "validation", "Tanggal selesai tidak boleh sebelum tanggal mulai", {
      fields: { endDate: "Tanggal selesai tidak boleh sebelum tanggal mulai" },
    });
  }

  const nameChanged = merged.name !== existing.name || merged.notes !== existing.notes || merged.form !== existing.form;
  const warnings = nameChanged ? await safetyWarningsFor(userId, merged) : [];
  if (warnings.length > 0 && !input.acknowledgeWarnings) {
    throw new AppError(409, "safety_warning", "Obat ini cocok dengan alergi/intoleransi di profil Anda.", { warnings });
  }

  const oldTimes = parseList(existing.timesOfDay);
  const timesChanged = input.timesOfDay !== undefined && JSON.stringify(input.timesOfDay) !== JSON.stringify(oldTimes);
  const scheduleChanged =
    timesChanged || merged.startDate !== existing.startDate || merged.endDate !== existing.endDate;

  const data: Prisma.MedicationUpdateInput = {
    ...merged,
    ...(input.timesOfDay ? { timesOfDay: stringifyList(input.timesOfDay) } : {}),
    ...(input.quantityPerDose !== undefined ? { quantityPerDose: input.quantityPerDose } : {}),
    ...(input.unit !== undefined ? { unit: input.unit } : {}),
    ...(input.stock !== undefined ? { stock: input.stock } : {}),
    ...(scheduleChanged ? { scheduleEffectiveFrom: startOfMinute(now) } : {}),
  };

  const med = await prisma.$transaction(async (tx) => {
    if (scheduleChanged) await removeFutureUntouchedDoses(tx, id, now);
    return tx.medication.update({ where: { id }, data });
  });
  return { medication: toMedicationView(med), warnings };
}

/** Soft delete: keep history for adherence, stop future reminders. */
export async function archiveMedication(userId: string, id: string, now = new Date()): Promise<void> {
  await getOwnedMedication(userId, id);
  await prisma.$transaction(async (tx) => {
    await removeFutureUntouchedDoses(tx, id, now);
    await tx.medication.update({ where: { id }, data: { archivedAt: now } });
  });
}

/** Delete doses that are still pending, never snoozed, and not yet due. */
async function removeFutureUntouchedDoses(tx: Prisma.TransactionClient, medicationId: string, now: Date) {
  await tx.doseEvent.deleteMany({
    where: { medicationId, status: "pending", snoozeCount: 0, scheduledAt: { gt: now } },
  });
}

/**
 * Schedules start at the beginning of the current minute, so a dose set for
 * "now" (e.g. 08:00 saved at 08:00:30) is still created, while earlier
 * minutes are not.
 */
function startOfMinute(d: Date): Date {
  return new Date(Math.floor(d.getTime() / 60_000) * 60_000);
}
