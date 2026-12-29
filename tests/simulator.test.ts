import { describe, expect, it } from "vitest";
import { act, advance, createSimulation, nextEventAt, type SimMedication } from "@/lib/simulator";
import { wibToUtc } from "@/lib/time";

const DAY = "2026-12-29";
const at = (t: string) => wibToUtc(DAY, t);
const meds: SimMedication[] = [
  { id: "a", name: "Amlodipin", strength: "5 mg", quantityPerDose: 1, unit: "tablet", timesOfDay: ["07:00"], startDate: DAY, endDate: null },
  { id: "m", name: "Metformin", quantityPerDose: 1, unit: "tablet", timesOfDay: ["07:00", "19:00"], startDate: DAY, endDate: null },
  { id: "x", name: "Ended", quantityPerDose: 1, unit: "tablet", timesOfDay: ["08:00"], startDate: "2026-12-01", endDate: "2026-12-28" },
];

describe("WIB scheduler simulator", () => {
  it("builds the day's doses in WIB order and skips medicines outside their dates", () => {
    const s = createSimulation(meds, DAY, "06:00");
    expect(s.doses.map((d) => `${d.timeWib} ${d.medicationName}`)).toEqual(["07:00 Amlodipin 5 mg", "07:00 Metformin", "19:00 Metformin"]);
    expect(s.doses[0].scheduledAt.toISOString()).toBe("2026-12-29T00:00:00.000Z"); // 07:00 WIB = 00:00 UTC
    expect(nextEventAt(s)).toEqual(at("07:00"));
  });

  it("rings at the scheduled minute, not before", () => {
    let s = createSimulation(meds, DAY, "06:00");
    s = advance(s, at("06:59"));
    expect(s.log).toHaveLength(0);
    s = advance(s, at("07:00"));
    expect(s.log.filter((e) => e.kind === "alarm").map((e) => e.timeWib)).toEqual(["07:00", "07:00"]);
    expect(s.doses.filter((d) => d.status === "ringing")).toHaveLength(2);
  });

  it("snooze rings again 15 minutes later, at most twice", () => {
    let s = advance(createSimulation(meds, DAY, "06:00"), at("07:00"));
    const id = s.doses[0].id;
    s = act(s, id, "snooze15").state;
    expect(s.doses[0]).toMatchObject({ status: "snoozed", snoozeCount: 1 });
    expect(nextEventAt(s)).toEqual(at("07:15"));
    s = advance(s, at("07:15"));
    expect(s.log.at(-1)).toMatchObject({ kind: "alarm", timeWib: "07:15" });
    s = act(s, id, "snooze15").state;
    s = advance(s, at("07:30"));
    const third = act(s, id, "snooze15");
    expect(third.error).toMatch(/2 kali/);
  });

  it("marks a dose missed 60 minutes after its (snoozed) due time", () => {
    let s = advance(createSimulation(meds, DAY, "06:00"), at("07:00"));
    s = act(s, s.doses[0].id, "snooze30").state; // due 07:30 -> missed 08:30
    s = advance(s, at("08:00"));
    expect(s.doses[1].status).toBe("missed"); // Metformin 07:00 was never handled
    expect(s.doses[0].status).toBe("ringing");
    s = advance(s, at("08:30"));
    expect(s.doses[0].status).toBe("missed");
    expect(act(s, s.doses[0].id, "take").error).toMatch(/terlewat|60 menit/);
  });

  it("taking a dose is final and never rings again", () => {
    let s = advance(createSimulation(meds, DAY, "06:00"), at("07:00"));
    s = act(s, s.doses[0].id, "take").state;
    s = advance(s, at("23:59"));
    expect(s.doses[0].status).toBe("taken");
    expect(s.log.filter((e) => e.doseId === s.doses[0].id && e.kind === "alarm")).toHaveLength(1);
  });

  it("starting late marks earlier windows as missed immediately", () => {
    const s = createSimulation(meds, DAY, "12:00");
    expect(s.doses.slice(0, 2).every((d) => d.status === "missed")).toBe(true);
    expect(s.doses[2].status).toBe("upcoming");
  });
});
