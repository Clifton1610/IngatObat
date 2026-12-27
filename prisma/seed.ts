/**
 * Seed: one demo user with a profile, three medications, and ~4 weeks of
 * dose history so the adherence dashboard has data.
 *   Login: demo@ingatobat.test / demo12345
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { addDays, wibToUtc, wibToday } from "../lib/time";

const prisma = new PrismaClient();

// Deterministic pseudo-random so the seed is reproducible.
let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

async function main() {
  const email = "demo@ingatobat.test";
  await prisma.user.deleteMany({ where: { email } });

  const now = new Date();
  const today = wibToday(now);
  const start = addDays(today, -28);

  const user = await prisma.user.create({
    data: {
      email,
      name: "Ibu Sari (Demo)",
      passwordHash: await bcrypt.hash("demo12345", 12),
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

  const effective = wibToUtc(start, "00:00");
  const meds = await Promise.all([
    prisma.medication.create({
      data: {
        userId: user.id, name: "Amlodipine", strength: "5 mg", form: "tablet", unit: "tablet",
        instructions: "1 tablet pagi hari", notes: "Obat tekanan darah, resep dr. Budi",
        timesOfDay: JSON.stringify(["07:00"]), startDate: start, quantityPerDose: 1, stock: 24, scheduleEffectiveFrom: effective,
      },
    }),
    prisma.medication.create({
      data: {
        userId: user.id, name: "Metformin", strength: "500 mg", form: "tablet", unit: "tablet",
        instructions: "sesudah makan", timesOfDay: JSON.stringify(["07:00", "19:00"]), startDate: start,
        quantityPerDose: 1, stock: 5, scheduleEffectiveFrom: effective,
      },
    }),
    prisma.medication.create({
      data: {
        userId: user.id, name: "Atorvastatin", strength: "20 mg", form: "tablet", unit: "tablet",
        instructions: "malam sebelum tidur", timesOfDay: JSON.stringify(["21:00"]), startDate: start,
        quantityPerDose: 1, stock: 30, scheduleEffectiveFrom: effective,
      },
    }),
  ]);

  // History: past days only (today's doses are generated on demand).
  let count = 0;
  for (let d = start; d < today; d = addDays(d, 1)) {
    const recent = d >= addDays(today, -4); // keep a clean streak for the last 4 days
    for (const med of meds) {
      for (const t of JSON.parse(med.timesOfDay) as string[]) {
        const scheduledAt = wibToUtc(d, t);
        const r = rand();
        const status = recent || r < 0.86 ? "taken" : r < 0.94 ? "missed" : "skipped";
        await prisma.doseEvent.create({
          data: {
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
          },
        });
        count++;
      }
    }
  }

  await prisma.chatMessage.create({
    data: {
      userId: user.id,
      role: "assistant",
      content: "Halo Ibu Sari! Saya bisa membantu melihat jadwal, mencatat dosis, atau membuat pengingat baru. Silakan bertanya.",
    },
  });

  console.log(`Seeded ${email} / demo12345 with ${meds.length} medications and ${count} past dose events.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
