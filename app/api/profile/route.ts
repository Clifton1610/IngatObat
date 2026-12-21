import { handler, json, parseBody, requireUser } from "@/lib/api";
import { getProfile, updateProfile } from "@/lib/services/profile";
import { profileUpdateSchema } from "@/lib/validation";

export const GET = handler(async () => {
  const user = await requireUser();
  return json({ profile: await getProfile(user.id) });
});

export const PUT = handler(async (req) => {
  const user = await requireUser();
  const input = await parseBody(req, profileUpdateSchema);
  return json({ profile: await updateProfile(user.id, input) });
});
