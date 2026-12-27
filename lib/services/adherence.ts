import { prisma } from "../db";
import { adherence, streak, type AdherenceCounts } from "../dose-rules";
import { addDays, dateRange, toWibDate, toWibTime, wibDayRange, wibToday } from "../time";
import { ensureDoseEvents, markMissedDoses } from "./doses";

export interface DailyAdherence {
  date: string;
  taken: number;
  total: number;
  percent: number | null;
}

export interface AdherenceSummary {
  rangeDays: number;
  from: string;
  to: string;
  overall: AdherenceCounts;
  last7: AdherenceCounts;
  last30: AdherenceCounts;
  streakDays: number;
  daily: DailyAdherence[];
  missed: { id: string; medicationName: string; date: string; time: string; status: string; skipReason: string | null }[];
  perMedication: { medicationId: string; name: string; counts: AdherenceCounts }[];
}

/**
 * Adherence summary over the last `days` WIB days (including today).
 * Backfills dose rows for days the worker did not run, using each
 * medication's current schedule (never before scheduleEffectiveFrom).
 */
export async function getAdherenceSummary(userId: string, days: 7 | 30 = 30, now = new Date()): Promise<AdherenceSummary> {
  const to = wibToday(now);
  const from30 = addDays(to, -29);
  await ensureDoseEvents(userId, dateRange(from30, to));
  await markMissedDoses(now, userId);

  const events = await prisma.doseEvent.findMany({
    where: { userId, scheduledAt: { gte: wibDayRange(from30).start, lte: now } },
    include: { medication: { select: { name: true } } },
    orderBy: { scheduledAt: "asc" },
  });
  // Streak may span longer than 30 days.
  const streakEvents = await prisma.doseEvent.findMany({
    where: { userId, scheduledAt: { lte: wibDayRange(to).end } },
    select: { status: true, scheduledAt: true },
  });

  const from = addDays(to, -(days - 1));
  const inRange = (d: Date, start: string) => toWibDate(d) >= start;
  const rangeEvents = events.filter((e) => inRange(e.scheduledAt, from));
  const last7Events = events.filter((e) => inRange(e.scheduledAt, addDays(to, -6)));

  const daily: DailyAdherence[] = dateRange(from, to).map((date) => {
    const dayEvents = rangeEvents.filter((e) => toWibDate(e.scheduledAt) === date);
    const counts = adherence(dayEvents);
    return { date, taken: counts.taken, total: counts.taken + counts.skipped + counts.missed, percent: counts.percent };
  });

  const byMed = new Map<string, { name: string; events: { status: string }[] }>();
  for (const e of rangeEvents) {
    const entry = byMed.get(e.medicationId) ?? { name: e.medication.name, events: [] };
    entry.events.push(e);
    byMed.set(e.medicationId, entry);
  }

  return {
    rangeDays: days,
    from,
    to,
    overall: adherence(rangeEvents),
    last7: adherence(last7Events),
    last30: adherence(events),
    streakDays: streak(streakEvents, now),
    daily,
    missed: rangeEvents
      .filter((e) => e.status === "missed" || e.status === "skipped")
      .reverse()
      .map((e) => ({
        id: e.id,
        medicationName: e.medication.name,
        date: toWibDate(e.scheduledAt),
        time: toWibTime(e.scheduledAt),
        status: e.status,
        skipReason: e.skipReason,
      })),
    perMedication: Array.from(byMed.entries()).map(([medicationId, v]) => ({
      medicationId,
      name: v.name,
      counts: adherence(v.events),
    })),
  };
}

const STATUS_ID: Record<string, string> = {
  pending: "Menunggu",
  snoozed: "Ditunda",
  taken: "Diminum",
  skipped: "Dilewati",
  missed: "Terlewat",
};
export const statusLabel = (s: string) => STATUS_ID[s] ?? s;

/** CSV export of all dose events in the range, for clinicians/caregivers. */
export async function exportAdherenceCsv(userId: string, days: 7 | 30, now = new Date()): Promise<string> {
  const summary = await getAdherenceSummary(userId, days, now);
  const events = await prisma.doseEvent.findMany({
    where: { userId, scheduledAt: { gte: wibDayRange(summary.from).start, lte: now } },
    include: { medication: true },
    orderBy: { scheduledAt: "asc" },
  });
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    // Quote, and neutralize spreadsheet formula injection.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = ["Tanggal (WIB)", "Jam (WIB)", "Obat", "Kekuatan", "Status", "Diminum pada (WIB)", "Alasan dilewati"];
  const rows = events.map((e) =>
    [
      toWibDate(e.scheduledAt),
      toWibTime(e.scheduledAt),
      e.medication.name,
      e.medication.strength,
      statusLabel(e.status),
      e.takenAt ? `${toWibDate(e.takenAt)} ${toWibTime(e.takenAt)}` : "",
      e.skipReason,
    ].map(esc).join(","),
  );
  const pct = summary.overall.percent === null ? "-" : `${summary.overall.percent}%`;
  const meta = [
    `# Ringkasan kepatuhan ${summary.from} s.d. ${summary.to} (WIB)`,
    `# Kepatuhan: ${pct} | Diminum: ${summary.overall.taken} | Dilewati: ${summary.overall.skipped} | Terlewat: ${summary.overall.missed}`,
  ];
  return [...meta, header.map(esc).join(","), ...rows].join("\n");
}
