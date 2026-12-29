import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { executeTool } from "@/lib/ai/tools";
import { confirmPendingAction } from "@/lib/ai/pending";
import { planMockTurn } from "@/lib/ai/mock";
import { wibToUtc } from "@/lib/time";
import { createUser, resetDb } from "./helpers";

const DAY = "2026-12-21";
const at = (t: string) => wibToUtc(DAY, t);
const RX = "dr. Budi\nR/ Amoxicillin 500 mg No. XV\nS 3 dd 1 tab p.c. selama 5 hari\nR/ Paracetamol 500 mg No. X\nS 3 dd 1 tab p.r.n.\nR/ Cetirizine 10 mg No. V\nS 1 dd 1 tab h.s.";

function confirmCard(outcome: Awaited<ReturnType<typeof executeTool>>) {
  const card = outcome.cards.find((c) => c.kind === "confirm");
  if (!card || card.kind !== "confirm") throw new Error("no confirm card");
  return card;
}

describe("prescription -> daily reminders", () => {
  beforeEach(resetDb);

  it("proposes every schedulable drug in one card and writes nothing until confirmed", async () => {
    const user = await createUser();
    const outcome = await executeTool(user.id, "import_prescription", { text: RX }, at("06:00"));
    expect(outcome.result).toMatchObject({ status: "awaiting_user_confirmation" });
    const card = confirmCard(outcome);
    expect(card.tool).toBe("create_reminders_batch");
    expect(card.lines.map(([k]) => k)).toEqual(["1. Amoxicillin 500 mg", "2. Cetirizine 10 mg", "Tidak dijadwalkan"]);
    expect(card.lines[2][1]).toMatch(/Paracetamol.*bila perlu/);
    expect(await prisma.medication.count()).toBe(0);

    const r = await confirmPendingAction(user.id, card.pendingActionId, at("06:01"));
    expect(r).toMatchObject({ ok: true, status: "executed" });
    const meds = await prisma.medication.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } });
    expect(meds.map((m) => [m.name, JSON.parse(m.timesOfDay), m.startDate, m.endDate, m.stock])).toEqual([
      ["Amoxicillin", ["07:00", "12:00", "19:00"], DAY, "2026-12-25", 15],
      ["Cetirizine", ["21:00"], DAY, null, 5],
    ]);
  });

  it("shows allergy warnings per drug and refuses if new ones appear before confirming", async () => {
    const user = await createUser(undefined, { allergies: [] });
    const outcome = await executeTool(user.id, "import_prescription", { text: RX }, at("06:00"));
    const card = confirmCard(outcome);
    expect(card.warnings).toHaveLength(0);
    // The user adds a penicillin-class allergy after the card was shown.
    await prisma.profile.update({ where: { userId: user.id }, data: { allergies: JSON.stringify(["amoxicillin"]) } });
    const r = await confirmPendingAction(user.id, card.pendingActionId, at("06:01"));
    expect(r).toMatchObject({ ok: false, status: "failed" });
    expect(await prisma.medication.count()).toBe(0);
  });

  it("is all-or-nothing: a database failure on the second drug saves none", async () => {
    const user = await createUser();
    const card = confirmCard(await executeTool(user.id, "import_prescription", { text: RX }, at("06:00")));
    // A real failure inside the transaction: the database rejects the 2nd insert.
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION test_reject_cetirizine() RETURNS trigger AS $$
      BEGIN IF NEW.name = 'Cetirizine' THEN RAISE EXCEPTION 'simulated failure'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER test_reject BEFORE INSERT ON "Medication" FOR EACH ROW EXECUTE FUNCTION test_reject_cetirizine()`);
    try {
      const r = await confirmPendingAction(user.id, card.pendingActionId, at("06:01"));
      expect(r).toMatchObject({ ok: false, status: "failed" });
      expect(await prisma.medication.count()).toBe(0); // Amoxicillin was rolled back too
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS test_reject ON "Medication"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS test_reject_cetirizine()`);
    }
  });

  it("explains when nothing can be scheduled", async () => {
    const user = await createUser();
    const outcome = await executeTool(user.id, "import_prescription", { text: "R/ Paracetamol 500 mg No. X\nS 3 dd 1 tab p.r.n." }, at("06:00"));
    expect(outcome.result).toMatchObject({ status: "nothing_to_schedule" });
    expect(outcome.cards.find((c) => c.kind === "confirm")).toBeUndefined();
    expect(await prisma.pendingAction.count()).toBe(0);
  });

  it("the demo-mode assistant routes a pasted prescription to the same tool", async () => {
    const user = await createUser();
    const steps = await planMockTurn(user.id, RX, at("06:00"));
    expect(steps[0].tool?.name).toBe("import_prescription");
    const outcome = await executeTool(user.id, steps[0].tool!.name, steps[0].tool!.args, at("06:00"));
    expect(steps[0].text(outcome)).toMatch(/2 obat: Amoxicillin, Cetirizine.*Paracetamol/s);
  });
});
