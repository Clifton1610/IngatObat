import { describe, expect, it } from "vitest";
import { normalizeIndonesian } from "@/lib/language/normalize";
import { applyPeriod, parseTimeExpressions } from "@/lib/language/time-expressions";
import { interpretDosage } from "@/lib/language/dosage";
import { phoneticKey, resolveDrugName, findDrugMentions } from "@/lib/language/drug-names";
import { scopeAt, intensityOf } from "@/lib/language/negation";
import { interpret } from "@/lib/language";
import { analyzeRedFlags, checkMedicationSafety } from "@/lib/safety";

const times = (s: string) => parseTimeExpressions(normalizeIndonesian(s).text);
const dosage = (s: string) => interpretDosage(s.toLowerCase(), normalizeIndonesian(s).text);

describe("normalizeIndonesian", () => {
  it("expands colloquial words and records each correction", () => {
    const r = normalizeIndonesian("udh minum obat td mlm");
    expect(r.text).toBe("sudah minum obat tadi malam");
    expect(r.corrections.map((c) => c.from)).toEqual(["udh", "td", "mlm"]);
  });
  it("collapses expressive elongation and converts number words", () => {
    expect(normalizeIndonesian("sesaaak bangeeet").text).toBe("sesak banget");
    expect(normalizeIndonesian("jam dua belas").text).toBe("jam 12");
  });
  it("keeps 'setengah' and 'sekali' for the time and dosage readers", () => {
    expect(normalizeIndonesian("setengah sembilan").text).toBe("setengah 9");
    expect(normalizeIndonesian("sekali sehari").text).toBe("sekali sehari");
  });
});

describe("time expressions", () => {
  it("applies day-period rules to 12-hour times", () => {
    expect(applyPeriod(8, "malam")).toEqual([20]);
    expect(applyPeriod(2, "malam")).toEqual([2]);
    expect(applyPeriod(11, "siang")).toEqual([11]);
    expect(applyPeriod(1, "siang")).toEqual([13]);
    expect(applyPeriod(7, null)).toEqual([7, 19]);
  });
  it("reads 'setengah N' as half an hour before N", () => {
    expect(times("setengah 9 pagi").times[0].time).toBe("08:30");
    expect(times("jam setengah tujuh mlm").times[0].time).toBe("18:30");
  });
  it("handles kurang/lewat, coordination, and anchors", () => {
    expect(times("jam 8 kurang seperempat pagi").times[0].time).toBe("07:45");
    expect(times("jam 7 lewat 15 malam").times[0].time).toBe("19:15");
    expect(times("jam 8 pagi dan malam").times.map((t) => t.time)).toEqual(["08:00", "20:00"]);
    const anchor = times("abis magrib").times[0];
    expect(anchor).toMatchObject({ time: "18:15", approximate: true, kind: "anchor" });
  });
  it("asks instead of guessing when the time is ambiguous", () => {
    expect(times("jam 7").ambiguities[0].options).toEqual(["07:00", "19:00"]);
    expect(times("tiap malam").ambiguities[0].options).toEqual(["19:00", "21:00"]);
    expect(times("jam 7 dan 19").ambiguities).toHaveLength(0);
  });
  it("ignores greetings and durations", () => {
    expect(times("selamat pagi").times).toHaveLength(0);
    expect(times("selama 3 malam").ambiguities).toHaveLength(0);
  });
});

describe("prescription shorthand", () => {
  it("reads Latin signa with a glossary", () => {
    const d = dosage("S 3 dd 1 tab p.c.");
    expect(d).toMatchObject({ frequencyPerDay: 3, quantity: 1, unit: "tablet", mealRelation: "after" });
    expect(d.suggestedTimes).toEqual(["07:00", "12:00", "19:00"]);
    expect(d.glossary.find((g) => g.token === "p.c.")?.origin).toBe("post coenam");
    expect(d.plain).toBe("3 kali sehari, 1 tablet, sesudah makan");
  });
  it("reads Indonesian NxM shorthand and fractions", () => {
    expect(dosage("2x1/2 tablet")).toMatchObject({ frequencyPerDay: 2, quantity: 0.5 });
    expect(dosage("sehari 2 kali setengah tablet")).toMatchObject({ frequencyPerDay: 2, quantity: 0.5, unit: "tablet" });
  });
  it("does not schedule as-needed medicines and shifts before-meal times", () => {
    expect(dosage("1 tab prn")).toMatchObject({ asNeeded: true, suggestedTimes: [] });
    expect(dosage("2 dd 1 caps a.c.").suggestedTimes).toEqual(["06:30", "18:30"]);
  });
});

describe("drug names across spellings", () => {
  it("maps English and Indonesian spellings to one key", () => {
    expect(phoneticKey("amoxicillin")).toBe(phoneticKey("amoksisilin"));
    expect(phoneticKey("mefenamic acid")).toBe("asam mefenamat");
    expect(phoneticKey("diclofenac sodium")).toBe("natrium diklofenak");
  });
  it("tolerates small typos only for long names", () => {
    expect(resolveDrugName("amoxcillin")).toMatchObject({ canonical: "amoksisilin", method: "typo" });
    expect(resolveDrugName("mama")).toBeNull();
  });
  it("flags lay category terms", () => {
    expect(findDrugMentions("obat darah tinggi").layTerms[0].category).toContain("tekanan darah");
  });
  it("allergy check works across spellings", () => {
    const w = checkMedicationSafety({ name: "Amoksisilin" }, { allergies: ["amoxicillin"], intolerances: [] });
    expect(w.length).toBeGreaterThan(0);
    const w2 = checkMedicationSafety({ name: "Amoxcillin" }, { allergies: ["Penisilin"], intolerances: [] });
    expect(w2[0]?.kind).toBe("allergy");
  });
});

describe("negation and scope", () => {
  it("finds the negator within the clause, skipping filler words", () => {
    const s = "saya tidak terlalu sesak napas";
    expect(scopeAt(s, s.indexOf("sesak"))).toMatchObject({ negated: true, negationCue: "tidak" });
    const t = "tidak demam tapi sesak napas";
    expect(scopeAt(t, t.indexOf("sesak")).negated).toBe(false);
  });
  it("red flags respect negation but stay conservative", () => {
    expect(analyzeRedFlags("saya gak sesak napas").kind).toBeNull();
    expect(analyzeRedFlags("gk bisa napas").kind).toBe("medical");
    expect(analyzeRedFlags("tidak sesak tapi dada sakit bgt").kind).toBe("medical");
    expect(analyzeRedFlags("kalau sesak napas gimana?").kind).toBe("medical");
    expect(analyzeRedFlags("saya tidak ingin bunuh diri").kind).toBe("self_harm");
  });
  it("marks intensity", () => {
    expect(intensityOf("dada sakit banget")).toBe("high");
    expect(intensityOf("agak pusing")).toBe("low");
  });
});

describe("interpret()", () => {
  it("prefers explicit times over suggested ones", () => {
    expect(interpret("3x1 jam 6 pagi, jam 2 siang, jam 10 malam").schedule).toMatchObject({ source: "explicit", times: ["06:00", "14:00", "22:00"] });
    expect(interpret("3 dd 1 tab p.c.").schedule).toMatchObject({ source: "suggested", times: ["07:00", "12:00", "19:00"] });
  });
});
