import { handler, json, parseBody, requireUser } from "@/lib/api";
import { createMedication, listMedications } from "@/lib/services/medications";
import { medicationCreateSchema } from "@/lib/validation";

export const GET = handler(async (req) => {
  const user = await requireUser();
  const includeArchived = new URL(req.url).searchParams.get("archived") === "1";
  return json({ medications: await listMedications(user.id, includeArchived) });
});

export const POST = handler(async (req) => {
  const user = await requireUser();
  const input = await parseBody(req, medicationCreateSchema);
  const result = await createMedication(user.id, input);
  return json(result, { status: 201 });
});
