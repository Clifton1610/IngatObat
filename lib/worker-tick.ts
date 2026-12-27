/**
 * One scheduler tick. Runs every minute, either from the cron endpoint
 * (app/api/cron/tick, used on Vercel) or from worker/index.ts (local / VPS).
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
import { purgeExpiredRateLimits } from "./rate-limit";
import { ensureFreshDemoAccount } from "./demo";

export interface TickResult {
  generated: number;
  missed: number;
  notified: number;
  housekeeping: string[];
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

  // Housekeeping runs after reminders; a failure here never blocks them.
  const housekeeping: string[] = [];
  const step = async (name: string, fn: () => Promise<string | null>) => {
    try {
      const r = await fn();
      if (r) housekeeping.push(`${name}: ${r}`);
    } catch (err) {
      console.error(`[tick] ${name} failed`, err);
      housekeeping.push(`${name}: failed`);
    }
  };
  await step("rateLimits", async () => {
    const n = await purgeExpiredRateLimits(now);
    return n ? `${n} purged` : null;
  });
  await step("sessions", async () => {
    const n = (await prisma.session.deleteMany({ where: { expiresAt: { lt: now } } })).count;
    return n ? `${n} expired removed` : null;
  });
  await step("demo", async () => ((await ensureFreshDemoAccount(now))?.rebuilt ? "rebuilt" : null));

  return { generated, missed, notified, housekeeping };
}
