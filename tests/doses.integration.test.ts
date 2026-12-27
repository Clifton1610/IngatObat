import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { applyDoseAction, ensureDoseEvents, markMissedDoses, claimNotification } from "@/lib/services/doses";
import { createMedication, updateMedication } from "@/lib/services/medications";
import { wibToUtc } from "@/lib/time";
import { createUser, resetDb } from "./helpers";

const DAY = "2026-12-21";
const at = (t: string) => wibToUtc(DAY, t);

async function setup(stock: number | null = 10) {
  const user = await createUser();
  const { medication } = await createMedication(
    user.id,
    { name: "Metformin", strength: "500 mg", form: "tablet", instructions: null, notes: null, timesOfDay: ["08:00", "20:00"], startDate: DAY, endDate: null, quantityPerDose: 2, unit: "tablet", stock },
    at("00:00"),
  );
  await ensureDoseEvents(user.id, [DAY]);
  const dose = await prisma.doseEvent.findFirstOrThrow({ where: { medicationId: medication.id, scheduledAt: at("08:00") } });
  return { user, medication, dose };
}

describe("dose events (database)", () => {
  beforeEach(resetDb);

  it("generation is idempotent: no duplicate rows", async () => {
    const { user } = await setup();
    await ensureDoseEvents(user.id, [DAY]);
    await Promise.all([ensureDoseEvents(user.id, [DAY]), ensureDoseEvents(user.id, [DAY])]);
    expect(await prisma.doseEvent.count({ where: { userId: user.id } })).toBe(2);
  });

  it("double 'take' logs once and deducts stock once", async () => {
    const { user, medication, dose } = await setup(10);
    const first = await applyDoseAction(user.id, dose.id, { action: "take" }, "user", at("08:05"));
    const second = await applyDoseAction(user.id, dose.id, { action: "take" }, "user", at("08:05"));
    expect(first.noop).toBe(false);
    expect(second.noop).toBe(true);
    const med = await prisma.medication.findUniqueOrThrow({ where: { id: medication.id } });
    expect(med.stock).toBe(8);
    expect(await prisma.doseStatusLog.count({ where: { doseEventId: dose.id, toStatus: "taken" } })).toBe(1);
  });

  it("concurrent 'take' requests still deduct stock exactly once", async () => {
    const { user, medication, dose } = await setup(10);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => applyDoseAction(user.id, dose.id, { action: "take" }, "user", at("08:05"))),
    );
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    const med = await prisma.medication.findUniqueOrThrow({ where: { id: medication.id } });
    expect(med.stock).toBe(8);
  });

  it("a medication created during its scheduled minute still gets that dose", async () => {
    const user = await createUser();
    const savedAt = new Date(at("08:00").getTime() + 30_000); // 08:00:30 WIB
    const { medication } = await createMedication(
      user.id,
      { name: "X", strength: null, form: null, instructions: null, notes: null, timesOfDay: ["07:59", "08:00"], startDate: DAY, endDate: null, quantityPerDose: 1, unit: "tablet", stock: null },
      savedAt,
    );
    await ensureDoseEvents(user.id, [DAY]);
    const times = (await prisma.doseEvent.findMany({ where: { medicationId: medication.id } })).map((d) => d.scheduledAt.getTime());
    expect(times).toEqual([at("08:00").getTime()]);
  });

  it("concurrent takes of DIFFERENT doses of one medication never overdraw stock", async () => {
    // Six doses, stock covers only 1.5 of them (qpd 2, stock 3). All taken at the
    // same moment, as from several server instances: exactly 3 may be deducted.
    // (Without the medication row lock this fails every time.)
    const user = await createUser();
    const times = ["06:00", "08:00", "10:00", "12:00", "14:00", "16:00"];
    const { medication } = await createMedication(
      user.id,
      { name: "X", strength: null, form: null, instructions: null, notes: null, timesOfDay: times, startDate: DAY, endDate: null, quantityPerDose: 2, unit: "tablet", stock: 3 },
      at("00:00"),
    );
    await ensureDoseEvents(user.id, [DAY]);
    const doses = await prisma.doseEvent.findMany({ where: { medicationId: medication.id }, orderBy: { scheduledAt: "asc" } });
    const results = await Promise.allSettled(
      doses.map((d, i) => applyDoseAction(user.id, d.id, { action: "take" }, "user", at(times[i].replace(":00", ":10")))),
    );
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: medication.id } })).stock).toBe(0);
    const after = await prisma.doseEvent.findMany({ where: { medicationId: medication.id } });
    expect(after.every((d) => d.status === "taken")).toBe(true);
    expect(after.reduce((sum, d) => sum + (d.quantityDeducted ?? 0), 0)).toBe(3);
  });

  it("stock never goes below zero, and undo restores exactly what was deducted", async () => {
    const { user, medication, dose } = await setup(1); // quantityPerDose = 2
    await applyDoseAction(user.id, dose.id, { action: "take" }, "user", at("08:05"));
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: medication.id } })).stock).toBe(0);
    const undone = await applyDoseAction(user.id, dose.id, { action: "undo" }, "user", at("08:08"));
    expect(undone.dose.status).toBe("pending");
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: medication.id } })).stock).toBe(1);
  });

  it("undo is rejected after 5 minutes", async () => {
    const { user, dose } = await setup();
    await applyDoseAction(user.id, dose.id, { action: "take" }, "user", at("08:05"));
    await expect(applyDoseAction(user.id, dose.id, { action: "undo" }, "user", at("08:11"))).rejects.toMatchObject({ code: "undo_expired" });
  });

  it("marks overdue doses missed and blocks late actions", async () => {
    const { user, dose } = await setup();
    expect(await markMissedDoses(at("08:59"), user.id)).toBe(0);
    expect(await markMissedDoses(at("09:00"), user.id)).toBe(1);
    await expect(applyDoseAction(user.id, dose.id, { action: "take" }, "user", at("09:01"))).rejects.toMatchObject({ code: "final" });
  });

  it("snooze extends the missed deadline and is limited to 2", async () => {
    const { user, dose } = await setup();
    await applyDoseAction(user.id, dose.id, { action: "snooze", minutes: 30 }, "user", at("08:00"));
    await applyDoseAction(user.id, dose.id, { action: "snooze", minutes: 30 }, "user", at("08:30"));
    await expect(applyDoseAction(user.id, dose.id, { action: "snooze", minutes: 15 }, "user", at("09:00"))).rejects.toMatchObject({ code: "snooze_limit" });
    expect(await markMissedDoses(at("09:59"), user.id)).toBe(0); // snoozed until 09:00 -> missed at 10:00
    expect(await markMissedDoses(at("10:00"), user.id)).toBe(1);
  });

  it("users cannot act on other users' doses", async () => {
    const { dose } = await setup();
    const other = await createUser();
    await expect(applyDoseAction(other.id, dose.id, { action: "take" }, "user", at("08:05"))).rejects.toMatchObject({ status: 404 });
  });

  it("notifications are claimed once per due time", async () => {
    const { user, dose } = await setup();
    expect(await claimNotification(dose, at("08:00"))).toBe(true);
    const fresh = await prisma.doseEvent.findUniqueOrThrow({ where: { id: dose.id } });
    expect(await claimNotification(fresh, at("08:01"))).toBe(false);
    await applyDoseAction(user.id, dose.id, { action: "snooze", minutes: 15 }, "user", at("08:05"));
    const snoozed = await prisma.doseEvent.findUniqueOrThrow({ where: { id: dose.id } });
    expect(await claimNotification(snoozed, at("08:20"))).toBe(true); // re-notify at snooze time
  });

  it("editing times only affects future, untouched doses", async () => {
    const { user, medication, dose } = await setup();
    await applyDoseAction(user.id, dose.id, { action: "take" }, "user", at("08:05"));
    await updateMedication(user.id, medication.id, { timesOfDay: ["08:00", "21:00"], acknowledgeWarnings: false }, at("10:00"));
    await ensureDoseEvents(user.id, [DAY]);
    const doses = await prisma.doseEvent.findMany({ where: { medicationId: medication.id }, orderBy: { scheduledAt: "asc" } });
    expect(doses.map((d) => [d.scheduledAt.toISOString(), d.status])).toEqual([
      [at("08:00").toISOString(), "taken"], // past dose untouched
      [at("21:00").toISOString(), "pending"], // 20:00 removed, 21:00 added
    ]);
  });
});
