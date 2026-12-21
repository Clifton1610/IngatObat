import { handler, json, parseBody, requireUser } from "@/lib/api";
import { applyDoseAction } from "@/lib/services/doses";
import { doseActionSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

/** Body: { action: "take" } | { action: "snooze", minutes: 15|30 } | { action: "skip", reason } | { action: "undo" } */
export const POST = handler<Ctx>(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  const action = await parseBody(req, doseActionSchema);
  return json(await applyDoseAction(user.id, id, action, "user"));
});
