import { handler, json, parseBody, requireUser } from "@/lib/api";
import {
  archiveMedication,
  getOwnedMedication,
  toMedicationView,
  updateMedication,
} from "@/lib/services/medications";
import { medicationUpdateSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handler<Ctx>(async (_req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  return json({ medication: toMedicationView(await getOwnedMedication(user.id, id)) });
});

export const PATCH = handler<Ctx>(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  const input = await parseBody(req, medicationUpdateSchema);
  return json(await updateMedication(user.id, id, input));
});

/** Soft delete: dose history is kept for adherence reports. */
export const DELETE = handler<Ctx>(async (_req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await archiveMedication(user.id, id);
  return json({ ok: true });
});
