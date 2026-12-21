import { handler, requireUser } from "@/lib/api";
import { exportAdherenceCsv } from "@/lib/services/adherence";
import { wibToday } from "@/lib/time";

export const GET = handler(async (req) => {
  const user = await requireUser();
  const days = new URL(req.url).searchParams.get("days") === "7" ? 7 : 30;
  const csv = await exportAdherenceCsv(user.id, days);
  return new Response("\uFEFF" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="kepatuhan-${days}hari-${wibToday()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
