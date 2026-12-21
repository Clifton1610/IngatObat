import { handler, json, requireUser } from "@/lib/api";
import { getAdherenceSummary } from "@/lib/services/adherence";

export const GET = handler(async (req) => {
  const user = await requireUser();
  const days = new URL(req.url).searchParams.get("days") === "7" ? 7 : 30;
  return json({ summary: await getAdherenceSummary(user.id, days) });
});
