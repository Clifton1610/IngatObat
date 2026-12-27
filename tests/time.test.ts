import { describe, expect, it } from "vitest";
import { addDays, dateRange, toWibDate, toWibTime, wibDayRange, wibToUtc } from "@/lib/time";

describe("WIB time utilities", () => {
  it("converts WIB wall-clock to UTC (UTC+7, no DST)", () => {
    expect(wibToUtc("2026-12-21", "08:00").toISOString()).toBe("2026-12-21T01:00:00.000Z");
    expect(wibToUtc("2026-06-21", "08:00").toISOString()).toBe("2026-06-21T01:00:00.000Z"); // same offset mid-year
    expect(wibToUtc("2026-12-21", "03:30").toISOString()).toBe("2026-12-20T20:30:00.000Z"); // previous UTC day
  });

  it("derives the WIB date across the UTC midnight boundary", () => {
    expect(toWibDate(new Date("2026-12-20T16:59:59Z"))).toBe("2026-12-20"); // 23:59:59 WIB
    expect(toWibDate(new Date("2026-12-20T17:00:00Z"))).toBe("2026-12-21"); // 00:00 WIB next day
    expect(toWibTime(new Date("2026-12-20T17:00:00Z"))).toBe("00:00");
  });

  it("round-trips date + time", () => {
    const at = wibToUtc("2026-01-31", "23:45");
    expect(toWibDate(at)).toBe("2026-01-31");
    expect(toWibTime(at)).toBe("23:45");
  });

  it("builds day ranges and handles month/year rollover", () => {
    const { start, end } = wibDayRange("2026-12-31");
    expect(start.toISOString()).toBe("2026-12-30T17:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-31T17:00:00.000Z");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(dateRange("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("rejects malformed input", () => {
    expect(() => wibToUtc("2026-13-01", "08:00")).toThrow();
    expect(() => wibToUtc("2026-12-01", "24:00")).toThrow();
  });
});
