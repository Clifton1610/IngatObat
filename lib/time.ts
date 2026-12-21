/**
 * Time utilities. The app runs on WIB (Asia/Jakarta, UTC+7) only.
 *
 * - The database stores UTC instants.
 * - User-facing dates ("YYYY-MM-DD") and times ("HH:mm") are always WIB.
 * - Indonesia has no daylight saving time, so a fixed +7h offset is exact.
 *   We use arithmetic instead of the host time zone so results never depend
 *   on where the server runs.
 */

export const WIB_TIME_ZONE = "Asia/Jakarta";
export const WIB_OFFSET_MINUTES = 7 * 60;
const OFFSET_MS = WIB_OFFSET_MINUTES * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Shifted Date whose UTC fields read as WIB wall-clock fields. */
function shifted(date: Date): Date {
  return new Date(date.getTime() + OFFSET_MS);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** WIB calendar date of an instant, e.g. "2026-12-21". */
export function toWibDate(date: Date): string {
  const s = shifted(date);
  return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`;
}

/** WIB wall-clock time of an instant, e.g. "08:00". */
export function toWibTime(date: Date): string {
  const s = shifted(date);
  return `${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}`;
}

/** UTC instant for a WIB date + time ("2026-12-21", "08:00" -> 2026-12-21T01:00Z). */
export function wibToUtc(dateStr: string, timeStr = "00:00"): Date {
  if (!DATE_RE.test(dateStr)) throw new Error(`Invalid WIB date: ${dateStr}`);
  if (!TIME_RE.test(timeStr)) throw new Error(`Invalid WIB time: ${timeStr}`);
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - OFFSET_MS);
}

/** UTC instant range [start, end) covering one WIB calendar day. */
export function wibDayRange(dateStr: string): { start: Date; end: Date } {
  const start = wibToUtc(dateStr, "00:00");
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** Add whole days to a WIB date string. */
export function addDays(dateStr: string, days: number): string {
  return toWibDate(new Date(wibToUtc(dateStr).getTime() + days * DAY_MS));
}

/** Today's WIB date. */
export function wibToday(now: Date = new Date()): string {
  return toWibDate(now);
}

/** Inclusive list of WIB dates from `from` to `to`. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB_TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const shortDateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB_TIME_ZONE,
  day: "numeric",
  month: "short",
});

/** "Senin, 21 Desember 2026" */
export function formatWibLongDate(dateOrStr: Date | string): string {
  const d = typeof dateOrStr === "string" ? wibToUtc(dateOrStr, "12:00") : dateOrStr;
  return dateFormatter.format(d);
}

/** "21 Des" */
export function formatWibShortDate(dateOrStr: Date | string): string {
  const d = typeof dateOrStr === "string" ? wibToUtc(dateOrStr, "12:00") : dateOrStr;
  return shortDateFormatter.format(d);
}

/** "08:00 WIB" */
export function formatWibTime(date: Date | string): string {
  return `${toWibTime(typeof date === "string" ? new Date(date) : date)} WIB`;
}
