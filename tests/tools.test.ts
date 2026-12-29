import { describe, expect, it } from "vitest";
import { parseToolArgs, toolDefinitions } from "@/lib/ai/tools";

describe("tool argument validation", () => {
  it("accepts valid create_reminder args (object or JSON string)", () => {
    const args = { name: "Metformin", strength: "500 mg", quantityPerDose: 1, timesOfDay: ["07:00", "19:00"] };
    expect(parseToolArgs("create_reminder", args).ok).toBe(true);
    expect(parseToolArgs("create_reminder", JSON.stringify(args)).ok).toBe(true);
  });

  it("rejects invalid times, missing fields, and unknown keys", () => {
    expect(parseToolArgs("create_reminder", { name: "X", quantityPerDose: 1, timesOfDay: ["25:00"] }).ok).toBe(false);
    expect(parseToolArgs("create_reminder", { name: "X", timesOfDay: ["08:00"] }).ok).toBe(false);
    expect(parseToolArgs("create_reminder", { name: "X", quantityPerDose: 1, timesOfDay: ["08:00"], userId: "someone-else" }).ok).toBe(false);
    expect(parseToolArgs("create_reminder", { name: "X", quantityPerDose: -1, timesOfDay: ["08:00"] }).ok).toBe(false);
  });

  it("enforces conditional log_dose fields", () => {
    expect(parseToolArgs("log_dose", { doseId: "d1", action: "taken" }).ok).toBe(true);
    expect(parseToolArgs("log_dose", { doseId: "d1", action: "snoozed" }).ok).toBe(false);
    expect(parseToolArgs("log_dose", { doseId: "d1", action: "snoozed", snoozeMinutes: 20 }).ok).toBe(false);
    expect(parseToolArgs("log_dose", { doseId: "d1", action: "snoozed", snoozeMinutes: 30 }).ok).toBe(true);
    expect(parseToolArgs("log_dose", { doseId: "d1", action: "skipped" }).ok).toBe(false);
    expect(parseToolArgs("log_dose", { doseId: "d1", action: "deleted" }).ok).toBe(false);
  });

  it("rejects unknown tools and malformed JSON", () => {
    expect(parseToolArgs("delete_everything", {}).ok).toBe(false);
    expect(parseToolArgs("log_dose", "{not json").ok).toBe(false);
  });

  it("exports JSON Schema tool definitions for every tool", () => {
    const defs = toolDefinitions();
    expect(defs.map((d) => d.function.name).sort()).toEqual(
      ["create_reminder", "get_adherence_summary", "get_patient_profile", "get_today_schedule", "import_prescription", "interpret_schedule", "log_dose"].sort(),
    );
    const create = defs.find((d) => d.function.name === "create_reminder")!;
    expect(create.function.parameters).toMatchObject({ type: "object", required: expect.arrayContaining(["name", "quantityPerDose", "timesOfDay"]) });
    expect(create.function.parameters).not.toHaveProperty("$schema");
  });
});
