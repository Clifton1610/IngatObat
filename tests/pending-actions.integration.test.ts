import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { executeTool } from "@/lib/ai/tools";
import { cancelPendingAction, confirmPendingAction } from "@/lib/ai/pending";
import { ensureDoseEvents } from "@/lib/services/doses";
import { createMedication } from "@/lib/services/medications";
import { wibToUtc } from "@/lib/time";
import { createUser, resetDb } from "./helpers";

const DAY = "2026-12-21";
const at = (t: string) => wibToUtc(DAY, t);

function pendingIdFrom(outcome: Awaited<ReturnType<typeof executeTool>>) {
  const card = outcome.cards.find((c) => c.kind === "confirm");
  if (!card || card.kind !== "confirm") throw new Error("no confirm card");
  return card.pendingActionId;
}

describe("assistant mutations: propose -> confirm -> execute", () => {
  beforeEach(resetDb);

  it("create_reminder writes nothing until confirmed", async () => {
    const user = await createUser();
    const outcome = await executeTool(user.id, "create_reminder", { name: "Amlodipine", strength: "5 mg", quantityPerDose: 1, timesOfDay: ["09:00"] }, at("08:00"));
    expect(outcome.result).toMatchObject({ status: "awaiting_user_confirmation" });
    expect(await prisma.medication.count({ where: { userId: user.id } })).toBe(0);

    const id = pendingIdFrom(outcome);
    const r = await confirmPendingAction(user.id, id, at("08:01"));
    expect(r).toMatchObject({ ok: true, status: "executed" });
    expect(await prisma.medication.count({ where: { userId: user.id } })).toBe(1);
  });

  it("each PendingAction executes once, even with concurrent confirms", async () => {
    const user = await createUser();
    const id = pendingIdFrom(await executeTool(user.id, "create_reminder", { name: "Amlodipine", quantityPerDose: 1, timesOfDay: ["09:00"] }, at("08:00")));
    const results = await Promise.all([1, 2, 3].map(() => confirmPendingAction(user.id, id, at("08:01"))));
    expect(results.filter((r) => r.status === "executed" && r.message.startsWith("Pengingat"))).toHaveLength(1);
    expect(await prisma.medication.count({ where: { userId: user.id } })).toBe(1);
    expect((await confirmPendingAction(user.id, id, at("08:02"))).message).toContain("sudah dijalankan");
  });

  it("rejects other users and expired actions", async () => {
    const user = await createUser();
    const other = await createUser();
    const id = pendingIdFrom(await executeTool(user.id, "create_reminder", { name: "Amlodipine", quantityPerDose: 1, timesOfDay: ["09:00"] }, at("08:00")));
    await expect(confirmPendingAction(other.id, id, at("08:01"))).rejects.toMatchObject({ status: 404 });
    expect(await confirmPendingAction(user.id, id, at("08:11"))).toMatchObject({ ok: false, status: "expired" });
    expect(await prisma.medication.count()).toBe(0);
  });

  it("cancel discards the proposal", async () => {
    const user = await createUser();
    const id = pendingIdFrom(await executeTool(user.id, "create_reminder", { name: "Amlodipine", quantityPerDose: 1, timesOfDay: ["09:00"] }, at("08:00")));
    expect(await cancelPendingAction(user.id, id)).toMatchObject({ status: "cancelled" });
    expect(await confirmPendingAction(user.id, id, at("08:01"))).toMatchObject({ ok: false, status: "cancelled" });
    expect(await prisma.medication.count()).toBe(0);
  });

  it("shows a rule-based safety warning on the confirmation card", async () => {
    const user = await createUser(undefined, { allergies: ["Penisilin"] });
    const outcome = await executeTool(user.id, "create_reminder", { name: "Amoxicillin", strength: "500 mg", quantityPerDose: 1, timesOfDay: ["09:00"] }, at("08:00"));
    const card = outcome.cards[0];
    expect(card.kind === "confirm" && card.warnings.length).toBe(1);
    expect((outcome.result as { safetyWarnings: string[] }).safetyWarnings[0]).toContain("Penisilin");
  });

  it("log_dose executes the stored args, with stock deducted once", async () => {
    const user = await createUser();
    const { medication } = await createMedication(
      user.id,
      { name: "Metformin", strength: null, form: null, instructions: null, notes: null, timesOfDay: ["08:00"], startDate: DAY, endDate: null, quantityPerDose: 1, unit: "tablet", stock: 5 },
      at("00:00"),
    );
    await ensureDoseEvents(user.id, [DAY]);
    const dose = await prisma.doseEvent.findFirstOrThrow({ where: { medicationId: medication.id } });
    const id = pendingIdFrom(await executeTool(user.id, "log_dose", { doseId: dose.id, action: "taken" }, at("08:05")));
    expect((await prisma.doseEvent.findUniqueOrThrow({ where: { id: dose.id } })).status).toBe("pending");
    await confirmPendingAction(user.id, id, at("08:06"));
    const after = await prisma.doseEvent.findUniqueOrThrow({ where: { id: dose.id } });
    expect(after.status).toBe("taken");
    expect(after.statusChangedBy).toBe("assistant");
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: medication.id } })).stock).toBe(4);
  });

  it("log_dose for someone else's dose is refused at proposal time", async () => {
    const owner = await createUser();
    const { medication } = await createMedication(
      owner.id,
      { name: "X", strength: null, form: null, instructions: null, notes: null, timesOfDay: ["08:00"], startDate: DAY, endDate: null, quantityPerDose: 1, unit: "tablet", stock: null },
      at("00:00"),
    );
    await ensureDoseEvents(owner.id, [DAY]);
    const dose = await prisma.doseEvent.findFirstOrThrow({ where: { medicationId: medication.id } });
    const attacker = await createUser();
    const outcome = await executeTool(attacker.id, "log_dose", { doseId: dose.id, action: "taken" }, at("08:05"));
    expect(outcome.result).toMatchObject({ error: expect.stringContaining("tidak ditemukan") });
    expect(outcome.cards).toHaveLength(0);
  });
});

describe("create_reminder language cross-check", () => {
  beforeEach(resetDb);

  it("warns when proposed times disagree with the user's own words", async () => {
    const user = await createUser();
    // An LLM that misreads "setengah 9" as 09:30 (the English "half nine").
    const outcome = await executeTool(user.id, "create_reminder", { name: "Amlodipine", quantityPerDose: 1, timesOfDay: ["09:30"], sourceText: "setengah 9 pagi" }, at("07:00"));
    const card = outcome.cards.find((c) => c.kind === "confirm");
    expect(card && card.kind === "confirm" && card.languageMismatch).toContain("08:30");
    expect(outcome.result).toHaveProperty("timeMismatchWarning");
  });

  it("adds 'understood as' notes and no warning when times agree", async () => {
    const user = await createUser();
    const outcome = await executeTool(user.id, "create_reminder", { name: "Amlodipine", quantityPerDose: 1, timesOfDay: ["08:30"], sourceText: "setengah 9 pagi" }, at("07:00"));
    const card = outcome.cards.find((c) => c.kind === "confirm");
    expect(card && card.kind === "confirm" && card.languageMismatch).toBeFalsy();
    expect(card && card.kind === "confirm" && card.languageNotes?.[0]).toContain("08:30");
    // sourceText is not stored as part of the medication.
    const id = pendingIdFrom(outcome);
    expect(JSON.parse((await prisma.pendingAction.findUniqueOrThrow({ where: { id } })).args)).not.toHaveProperty("sourceText");
  });

  it("interpret_schedule is read-only and returns clarification for ambiguous times", async () => {
    const user = await createUser();
    const outcome = await executeTool(user.id, "interpret_schedule", { text: "jam 7" }, at("07:00"));
    expect(outcome.cards[0]).toMatchObject({ kind: "clarify", options: ["07:00", "19:00"] });
    expect(await prisma.pendingAction.count()).toBe(0);
  });
});
