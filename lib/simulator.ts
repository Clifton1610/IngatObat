/**
 * WIB scheduler simulator: replays one day of reminders on a fake clock,
 * using the SAME pure rules as the real reminder job (lib/dose-rules.ts):
 *
 *   - a dose rings at its scheduled minute (the real job runs every minute),
 *   - "Tunda" moves it 15 or 30 minutes later, at most 2 times,
 *   - 60 minutes after the later of scheduled/snoozed time it becomes missed,
 *   - taken / skipped are final.
 *
 * Pure and in-memory: nothing is written to the database and no real
 * notification is sent, so it is safe to play with at any speed.
 * All clock times are WIB (UTC+7), like the rest of the app.
 */
import { checkAction, dueAt, missedDeadline, MISSED_AFTER_MINUTES, scheduledInstantsForDate, snoozeUntil, type DoseAction } from "./dose-rules";
import { toWibTime, wibToUtc } from "./time";

export interface SimMedication {
  id: string;
  name: string;
  strength?: string | null;
  quantityPerDose: number;
  unit: string;
  timesOfDay: string[];
  startDate: string;
  endDate: string | null;
  instructions?: string | null;
}

export type SimStatus = "upcoming" | "ringing" | "snoozed" | "taken" | "skipped" | "missed";

export interface SimDose {
  id: string;
  medicationName: string;
  detail: string;
  scheduledAt: Date;
  timeWib: string;
  status: SimStatus;
  snoozedUntil: Date | null;
  snoozeCount: number;
  takenAt: Date | null;
}

export type SimEventKind = "alarm" | "snoozed" | "taken" | "skipped" | "missed";

export interface SimEvent {
  at: Date;
  timeWib: string;
  kind: SimEventKind;
  doseId: string;
  text: string;
}

export interface SimState {
  date: string;
  now: Date;
  doses: SimDose[];
  log: SimEvent[];
}

const OPEN: SimStatus[] = ["upcoming", "ringing", "snoozed"];
export const isOpenSim = (s: SimStatus) => OPEN.includes(s);

/** Start a simulation for a WIB date at a WIB clock time ("HH:mm"). */
export function createSimulation(meds: SimMedication[], date: string, startTime = "06:00"): SimState {
  const doses: SimDose[] = [];
  for (const m of meds) {
    const instants = scheduledInstantsForDate(
      { timesOfDay: m.timesOfDay, startDate: m.startDate, endDate: m.endDate, scheduleEffectiveFrom: new Date(0), archivedAt: null },
      date,
    );
    for (const at of instants) {
      doses.push({
        id: `${m.id}@${toWibTime(at)}`,
        medicationName: [m.name, m.strength].filter(Boolean).join(" "),
        detail: `${m.quantityPerDose} ${m.unit}${m.instructions ? ` · ${m.instructions}` : ""}`,
        scheduledAt: at,
        timeWib: toWibTime(at),
        status: "upcoming",
        snoozedUntil: null,
        snoozeCount: 0,
        takenAt: null,
      });
    }
  }
  doses.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime() || a.medicationName.localeCompare(b.medicationName));
  const now = wibToUtc(date, startTime);
  // Doses whose whole window already passed before the start count as missed.
  return advance({ date, now, doses, log: [] }, now);
}

function event(kind: SimEventKind, dose: SimDose, at: Date, text: string): SimEvent {
  return { at, timeWib: toWibTime(at), kind, doseId: dose.id, text };
}

/**
 * Move the clock forward to `to`, firing alarms and missed transitions in
 * time order, exactly as minute-by-minute ticks would.
 */
export function advance(state: SimState, to: Date): SimState {
  if (to.getTime() < state.now.getTime()) return state;
  const doses = state.doses.map((d) => ({ ...d }));
  const log = [...state.log];
  for (;;) {
    // Next pending transition among all doses, up to `to`.
    let next: { at: Date; dose: SimDose; kind: "alarm" | "missed" } | null = null;
    for (const d of doses) {
      if (!isOpenSim(d.status)) continue;
      const candidates: { at: Date; kind: "alarm" | "missed" }[] = [{ at: missedDeadline(d), kind: "missed" }];
      if (d.status !== "ringing") candidates.push({ at: dueAt(d), kind: "alarm" });
      for (const c of candidates) {
        if (c.at.getTime() <= to.getTime() && (!next || c.at.getTime() < next.at.getTime())) next = { ...c, dose: d };
      }
    }
    if (!next) break;
    const d = next.dose;
    if (next.kind === "missed") {
      d.status = "missed";
      log.push(event("missed", d, next.at, `${d.medicationName} (${d.timeWib}) terlewat: tidak dicatat dalam ${MISSED_AFTER_MINUTES} menit.`));
    } else {
      d.status = "ringing";
      log.push(
        event("alarm", d, next.at, d.snoozeCount ? `Pengingat ulang ${d.medicationName} (jadwal ${d.timeWib})` : `Alarm: waktunya minum ${d.medicationName}`),
      );
    }
  }
  return { ...state, now: to, doses, log };
}

export type SimAction = "take" | "snooze15" | "snooze30" | "skip";

/** Apply a user action at the simulated `now`, with the real rules. */
export function act(state: SimState, doseId: string, action: SimAction): { state: SimState; error?: string } {
  const dose = state.doses.find((d) => d.id === doseId);
  if (!dose) return { state, error: "Dosis tidak ditemukan." };
  const rule: DoseAction =
    action === "take" ? { action: "take" } : action === "skip" ? { action: "skip", reason: "Simulasi" } : { action: "snooze", minutes: action === "snooze15" ? 15 : 30 };
  const realStatus = dose.status === "snoozed" ? "snoozed" : isOpenSim(dose.status) ? "pending" : dose.status;
  const check = checkAction({ ...dose, status: realStatus }, rule, state.now);
  if (!check.ok) return { state, error: check.message };
  if (check.noop) return { state, error: check.message };

  const updated: SimDose = { ...dose };
  let entry: SimEvent;
  if (rule.action === "take") {
    updated.status = "taken";
    updated.takenAt = state.now;
    entry = event("taken", updated, state.now, `${dose.medicationName} (${dose.timeWib}) dicatat sudah diminum.`);
  } else if (rule.action === "skip") {
    updated.status = "skipped";
    entry = event("skipped", updated, state.now, `${dose.medicationName} (${dose.timeWib}) dilewati.`);
  } else {
    updated.status = "snoozed";
    updated.snoozeCount += 1;
    updated.snoozedUntil = snoozeUntil(dose, rule.minutes, state.now);
    entry = event("snoozed", updated, state.now, `${dose.medicationName} ditunda ${rule.minutes} menit, berbunyi lagi pukul ${toWibTime(updated.snoozedUntil)}.`);
  }
  return {
    state: { ...state, doses: state.doses.map((d) => (d.id === doseId ? updated : d)), log: [...state.log, entry] },
  };
}

/** The next moment something will happen (alarm or missed), or null at end of day. */
export function nextEventAt(state: SimState): Date | null {
  let best: number | null = null;
  for (const d of state.doses) {
    if (!isOpenSim(d.status)) continue;
    const times = [missedDeadline(d).getTime()];
    if (d.status !== "ringing") times.push(dueAt(d).getTime());
    for (const t of times) if (t > state.now.getTime() && (best === null || t < best)) best = t;
  }
  return best === null ? null : new Date(best);
}

/** Example medicines for people who have none yet. */
export const SAMPLE_MEDICATIONS = (date: string): SimMedication[] => [
  { id: "contoh-1", name: "Amlodipin", strength: "5 mg", quantityPerDose: 1, unit: "tablet", timesOfDay: ["07:00"], startDate: date, endDate: null, instructions: "pagi hari" },
  { id: "contoh-2", name: "Metformin", strength: "500 mg", quantityPerDose: 1, unit: "tablet", timesOfDay: ["07:00", "19:00"], startDate: date, endDate: null, instructions: "sesudah makan" },
  { id: "contoh-3", name: "Amoksisilin", strength: "500 mg", quantityPerDose: 1, unit: "kapsul", timesOfDay: ["07:00", "12:00", "19:00"], startDate: date, endDate: null, instructions: "sesudah makan" },
];
