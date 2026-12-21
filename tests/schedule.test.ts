import { describe, expect, it } from "vitest";
import { scheduledInstantsForDate } from "@/lib/dose-rules";
import { wibToUtc } from "@/lib/time";

const med = {
  timesOfDay: ["08:00", "20:00"],
  startDate: "2026-12-20",
  endDate: "2026-12-25",
  scheduleEffectiveFrom: new Date("2026-01-01T00:00:00Z"),
  archivedAt: null,
};

describe("dose schedule generation in WIB", () => {
  it("generates one UTC instant per WIB time", () => {
    expect(scheduledInstantsForDate(med, "2026-12-21").map((d) => d.toISOString())).toEqual([
      "2026-12-21T01:00:00.000Z",
      "2026-12-21T13:00:00.000Z",
    ]);
  });

  it("respects start and end dates (inclusive)", () => {
    expect(scheduledInstantsForDate(med, "2026-12-19")).toHaveLength(0);
    expect(scheduledInstantsForDate(med, "2026-12-20")).toHaveLength(2);
    expect(scheduledInstantsForDate(med, "2026-12-25")).toHaveLength(2);
    expect(scheduledInstantsForDate(med, "2026-12-26")).toHaveLength(0);
  });

  it("never generates doses before scheduleEffectiveFrom (create/edit mid-day)", () => {
    const createdAt3pm = { ...med, scheduleEffectiveFrom: wibToUtc("2026-12-21", "15:00") };
    expect(scheduledInstantsForDate(createdAt3pm, "2026-12-21").map((d) => d.toISOString())).toEqual(["2026-12-21T13:00:00.000Z"]);
    expect(scheduledInstantsForDate(createdAt3pm, "2026-12-22")).toHaveLength(2);
  });

  it("generates nothing for archived medications", () => {
    expect(scheduledInstantsForDate({ ...med, archivedAt: new Date() }, "2026-12-21")).toHaveLength(0);
  });

  it("handles early-morning WIB times that fall on the previous UTC day", () => {
    const early = { ...med, timesOfDay: ["05:00"] };
    expect(scheduledInstantsForDate(early, "2026-12-21")[0].toISOString()).toBe("2026-12-20T22:00:00.000Z");
  });
});
