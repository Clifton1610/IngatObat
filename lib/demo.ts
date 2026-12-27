/**
 * Shared demo account for portfolio reviewers.
 *
 * Enabled with DEMO_ACCOUNT="true". The account is rebuilt once per WIB day
 * (by the cron tick, or on the first demo login of the day), so whatever a
 * visitor changes disappears the next day and the 28-day history stays
 * current. Only the demo user is ever deleted: no other data is touched.
 */
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { addDays, toWibDate, wibToUtc, wibToday } from "./time";

export const DEMO_EMAIL = "demo@ingatobat.test";
export const DEMO_PASSWORD = "demo12345";

export const demoEnabled = () => process.env.DEMO_ACCOUNT === "true";

/** Delete and recreate the demo user with a profile, 3 medications and 28 days of history. */
export async function seedDemoAccount(now = new Date()): Promise<{ userId: string; doseEvents: number }> {
  // Deterministic pseudo-random history, identical every day.
  let seed = 42;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const today = wibToday(now);
  const start = addDays(today, -28);
  const effective = wibToUtc(start, "00:00");
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  return prisma.$transaction(
    async (tx) => {
      await tx.user.deleteMany({ where: { email: DEMO_EMAIL } });
      const user = await tx.user.create({
        data: {
          email: DEMO_EMAIL,
          name: "Ibu Sari (Demo)",
          passwordHash,
          createdAt: now,
          profile: {
            create: {
              age: 58,
              sex: "female",
              weightKg: 62,
              allergies: JSON.stringify(["Penisilin"]),
              intolerances: JSON.stringify(["Laktosa"]),
              pregnancyStatus: "none",
            },
          },
        },
      });

      const medDefs = [
        { name: "Amlodipine", strength: "5 mg", instructions: "1 tablet pagi hari", notes: "Obat tekanan darah, resep dr. Budi", times: ["07:00"], stock: 24 },
        { name: "Metformin", strength: "500 mg", instructions: "sesudah makan", notes: null, times: ["07:00", "19:00"], stock: 5 },
        { name: "Atorvastatin", strength: "20 mg", instructions: "malam sebelum tidur", notes: null, times: ["21:00"], stock: 30 },
      ];
      const meds = [];
      for (const m of medDefs) {
        meds.push(
          await tx.medication.create({
            data: {
              userId: user.id, name: m.name, strength: m.strength, form: "tablet", unit: "tablet",
              instructions: m.instructions, notes: m.notes, timesOfDay: JSON.stringify(m.times),
              startDate: start, quantityPerDose: 1, stock: m.stock, scheduleEffectiveFrom: effective,
            },
          }),
        );
      }

      // History: past days only (today's doses are generated on demand).
      const rows: Prisma.DoseEventCreateManyInput[] = [];
      for (let d = start; d < today; d = addDays(d, 1)) {
        const recent = d >= addDays(today, -4); // a clean streak for the last 4 days
        for (const med of meds) {
          for (const t of JSON.parse(med.timesOfDay) as string[]) {
            const scheduledAt = wibToUtc(d, t);
            const r = rand();
            const status = recent || r < 0.86 ? "taken" : r < 0.94 ? "missed" : "skipped";
            rows.push({
              userId: user.id,
              medicationId: med.id,
              scheduledAt,
              status,
              takenAt: status === "taken" ? new Date(scheduledAt.getTime() + Math.floor(rand() * 40) * 60_000) : null,
              quantityDeducted: status === "taken" ? 1 : null,
              skipReason: status === "skipped" ? (rand() < 0.5 ? "Lupa membawa obat" : "Merasa efek samping") : null,
              notifiedAt: scheduledAt,
              statusChangedAt: scheduledAt,
              statusChangedBy: status === "missed" ? "system" : "user",
            });
          }
        }
      }
      await tx.doseEvent.createMany({ data: rows });

      await tx.chatMessage.create({
        data: {
          userId: user.id,
          role: "assistant",
          content: "Halo Ibu Sari! Saya bisa membantu melihat jadwal, mencatat dosis, atau membuat pengingat baru. Silakan bertanya.",
        },
      });
      return { userId: user.id, doseEvents: rows.length };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}

/**
 * Rebuild the demo account if it is missing or was built on an earlier WIB
 * day. Returns the demo user's id, or null when the demo is disabled.
 * Safe to call concurrently: a parallel rebuild loses on the unique email.
 */
export async function ensureFreshDemoAccount(now = new Date()): Promise<{ userId: string; rebuilt: boolean } | null> {
  if (!demoEnabled()) return null;
  const existing = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true, createdAt: true } });
  if (existing && toWibDate(existing.createdAt) === wibToday(now)) return { userId: existing.id, rebuilt: false };
  try {
    const { userId } = await seedDemoAccount(now);
    return { userId, rebuilt: true };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: DEMO_EMAIL }, select: { id: true } });
      return { userId: user.id, rebuilt: false };
    }
    throw e;
  }
}
