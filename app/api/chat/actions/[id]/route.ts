import { handler, json, parseBody, requireUser } from "@/lib/api";
import { pendingDecisionSchema } from "@/lib/validation";
import { cancelPendingAction, confirmPendingAction } from "@/lib/ai/pending";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Confirm or cancel an assistant proposal. The body carries ONLY the
 * decision; what gets executed is the server-stored, validated action.
 */
export const POST = handler<Ctx>(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  const { decision } = await parseBody(req, pendingDecisionSchema);
  const result = decision === "confirm" ? await confirmPendingAction(user.id, id) : await cancelPendingAction(user.id, id);
  return json(result);
});
