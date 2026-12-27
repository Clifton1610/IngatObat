import { describe, expect, it } from "vitest";
import { checkMedicationSafety, detectRedFlag, normalize } from "@/lib/safety";

describe("allergy / intolerance rule check", () => {
  it("matches drug class through the demo alias map", () => {
    const w = checkMedicationSafety({ name: "Amoxicillin", strength: "500 mg" }, { allergies: ["Penisilin"], intolerances: [] });
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ kind: "allergy", entry: "Penisilin", matchedOn: "penicillin" });
  });

  it("is case-insensitive and whitespace-normalized", () => {
    expect(normalize("  Asam   MEFENAMAT ")).toBe("asam mefenamat");
    const w = checkMedicationSafety({ name: "asam  mefenamat" }, { allergies: ["  nsaid "], intolerances: [] });
    expect(w).toHaveLength(1);
  });

  it("matches direct text", () => {
    const w = checkMedicationSafety({ name: "Ibuprofen" }, { allergies: ["ibuprofen"], intolerances: [] });
    expect(w[0].matchedOn).toBe("ibuprofen");
  });

  it("maps susu/laktosa intolerance to lactose in medication notes", () => {
    const w = checkMedicationSafety({ name: "Vitamin X", notes: "mengandung laktosa" }, { allergies: [], intolerances: ["susu"] });
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ kind: "intolerance", matchedOn: "lactose" });
  });

  it("does not flag unrelated medications", () => {
    expect(checkMedicationSafety({ name: "Amlodipine", strength: "5 mg" }, { allergies: ["Penisilin", "Sulfa"], intolerances: ["Laktosa"] })).toHaveLength(0);
  });

  it("ignores too-short entries to avoid false positives", () => {
    expect(checkMedicationSafety({ name: "Paracetamol" }, { allergies: ["a"], intolerances: [] })).toHaveLength(0);
  });
});

describe("red-flag detection", () => {
  it("detects emergency phrases", () => {
    expect(detectRedFlag("Saya sesak napas setelah minum obat")).toBe("medical");
    expect(detectRedFlag("dada saya terasa sakit sekali")).toBe("medical");
    expect(detectRedFlag("anak saya minum semua obat di botol, overdosis?")).toBe("medical");
    expect(detectRedFlag("bibir saya bengkak")).toBe("medical");
    expect(detectRedFlag("saya ingin bunuh diri")).toBe("self_harm");
  });

  it("does not flag normal questions", () => {
    expect(detectRedFlag("Jadwal obat hari ini apa?")).toBeNull();
    expect(detectRedFlag("Boleh minum metformin sesudah makan?")).toBeNull();
  });
});
