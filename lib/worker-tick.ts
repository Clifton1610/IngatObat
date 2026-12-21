/**
 * One scheduler tick. Runs every minute from worker/index.ts, but is a plain
 * function so it can be tested and triggered manually.
 *
 * 1. Generate today's dose rows for every active medication.
 * 2. Mark overdue doses as missed.
 * 3. Send one reminder per due (or snooze-due) dose, claiming each
 *    notification atomically first so overlapping runs never double-send.
 */
import { prisma } from "./db";
import { claimNotification, ensureDoseEventsForMeds, findDosesToNotify, markMissedDoses } from "./services/doses";
import { sendPushToUser } from "./notify/push";
import { sendWhatsAppReminder } from "./notify/whatsapp";
import { toWibTime, wibToday } from "./time";

export interface TickResult {
  generated: number;
  missed: number;
  notified: number;
}

export async function runTick(now = new Date()): Promise<TickResult> {
  const meds = await prisma.medication.findMany({ where: { archivedAt: null } });
  const generated = await ensureDoseEventsForMeds(meds, [wibToday(now)]);
  const missed = await markMissedDoses(now);

  let notified = 0;
  for (const dose of await findDosesToNotify(now)) {
    if (!(await claimNotification(dose, now))) continue;
    const med = dose.medication;
    const isSnooze = dose.status === "snoozed";
    const time = toWibTime(dose.scheduledAt);
    await sendPushToUser(dose.userId, {
      title: isSnooze ? `Pengingat ulang: ${med.name}` : `Waktunya minum ${med.name}`,
      body: `${med.quantityPerDose} ${med.unit}${med.strength ? ` (${med.strength})` : ""} · jadwal ${time} WIB${
        med.instructions ? ` · ${med.instructions}` : ""
      }`,
      url: "/hari-ini",
      tag: `dose-${dose.id}`,
      doseId: dose.id,
    });
    await sendWhatsAppReminder({ userId: dose.userId, medicationName: med.name, timeWib: time });
    notified++;
  }
  return { generated, missed, notified };
}
