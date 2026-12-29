import { describe, expect, it } from "vitest";
import { looksLikePrescription, parsePrescription, romanToNumber } from "@/lib/language/prescription";

const DOCTOR_RX = `dr. Budi Santoso, Sp.PD
SIP 123/2026
Jakarta, 28-12-2026
R/ Amoxicillin 500 mg No. XV
   S 3 dd 1 tab p.c. selama 5 hari (habiskan)
R/ Paracetamol 500 mg No. X
   S 3 dd 1 tab p.r.n.
R/ Ambroxol syr 60 ml No. I
   S 3 dd 1 cth
Pro: Ibu Sari (45 th)`;

describe("Roman numerals on prescriptions", () => {
  it.each([["I", 1], ["V", 5], ["X", 10], ["XV", 15], ["XIV", 14], ["XXX", 30], ["LX", 60], ["C", 100]])("%s = %i", (r, n) => {
    expect(romanToNumber(r)).toBe(n);
  });
  it("rejects non-numerals", () => expect(romanToNumber("tab")).toBeNull());
});

describe("parsePrescription", () => {
  const r = parsePrescription(DOCTOR_RX);

  it("splits R/ items, keeps signa with its drug, and ignores the sheet header", () => {
    expect(r.items.map((i) => i.name)).toEqual(["Amoxicillin", "Paracetamol", "Ambroxol"]);
    expect(r.ignoredLines).toEqual(["dr. Budi Santoso, Sp.PD", "SIP 123/2026", "Jakarta, 28-12-2026", "Pro: Ibu Sari (45 th)"]);
  });

  it("reads strength, dose, Latin signa, duration and dispensed amount", () => {
    const amox = r.items[0];
    expect(amox).toMatchObject({
      genericName: "amoksisilin",
      strength: "500 mg",
      quantityPerDose: 1,
      unit: "tablet",
      times: ["07:00", "12:00", "19:00"],
      timesSource: "suggested",
      mealRelation: "after",
      dispensed: 15,
      durationDays: 5,
      status: "ready",
    });
    expect(amox.problems.join(" ")).toMatch(/dihabiskan/);
    expect(amox.glossary.map((g) => g.token)).toContain("No. XV");
  });

  it("does not schedule p.r.n. (as needed) drugs", () => {
    expect(r.items[1]).toMatchObject({ status: "as_needed", times: [] });
  });

  it("reads the dose from the signa line, not the bottle size on the R/ line", () => {
    expect(r.items[2]).toMatchObject({ unit: "sendok teh (5 ml)", quantityPerDose: 1, status: "ready" });
    // "No. I" of a syrup is one bottle, not 1 ml of stock.
    expect(r.items[2].dispensed).toBeNull();
  });

  it("reads a plain list, one medicine per line or separated by semicolons", () => {
    const list = parsePrescription("Amlodipin 5 mg 1x1 pagi\nMetformin 500mg 2x1 sesudah makan, selama 30 hari; Cetirizine 10 mg 1x1 hs");
    expect(list.items.map((i) => [i.name, i.times, i.durationDays])).toEqual([
      ["Amlodipin", ["07:00"], null],
      ["Metformin", ["07:00", "19:00"], 30],
      ["Cetirizine", ["21:00"], null],
    ]);
  });

  it("keeps explicit times over suggested ones and asks when a time is ambiguous", () => {
    const list = parsePrescription("Omeprazol 20 mg setengah 7 pagi\nSimvastatin 20 mg 1x1 malam");
    expect(list.items[0]).toMatchObject({ times: ["06:30"], timesSource: "explicit", status: "ready" });
    expect(list.items[1].status).toBe("needs_info");
    expect(list.items[1].questions[0].options.length).toBeGreaterThan(1);
  });

  it("does not read 'No. 15' or '2 hari sekali' as a time or a course length", () => {
    const one = parsePrescription("R/ Captopril 25 mg No. 15\nS 2 dd 1 tab");
    expect(one.items[0]).toMatchObject({ dispensed: 15, times: ["07:00", "19:00"] });
    expect(parsePrescription("Vitamin D 1000 iu 1 tablet 2 hari sekali pagi").items[0].durationDays).toBeNull();
  });

  it("caps the number of items", () => {
    const many = Array.from({ length: 15 }, (_, i) => `Parasetamol ${i + 1}00 mg 3x1`).join("\n");
    expect(parsePrescription(many).items.length).toBe(10);
  });
});

describe("looksLikePrescription", () => {
  it.each([
    [DOCTOR_RX, true],
    ["R/ Amoxicillin 500 mg No. XV S 3 dd 1 tab p.c.", true],
    ["Amlodipin 5 mg 1x1 pagi\nMetformin 500 mg 2x1 sesudah makan", true],
    ["Ingatkan minum Amlodipine 5 mg jam 7 pagi", false],
    ["Saya sudah minum obat", false],
    ["Jadwal obat hari ini apa?\nTerima kasih", false],
  ])("%s -> %s", (text, expected) => expect(looksLikePrescription(text)).toBe(expected));
});
