import { handler, json, requireUser } from "@/lib/api";
import { getDosesForDate } from "@/lib/services/doses";
import { listMedications } from "@/lib/services/medications";
import { wibToday } from "@/lib/time";

export const GET = handler(async () => {
  const user = await requireUser();
  const now = new Date();
  const date = wibToday(now);
  const [doses, meds] = await Promise.all([getDosesForDate(user.id, date, now), listMedications(user.id)]);
  return json({
    date,
    now: now.toISOString(),
    doses,
    lowStock: meds.filter((m) => m.lowStock).map((m) => ({ id: m.id, name: m.name, stock: m.stock, unit: m.unit, daysLeft: m.daysLeft })),
  });
});
