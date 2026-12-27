import { z } from "zod";
import { handler, json, parseBody, requireUser } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { interpret } from "@/lib/language";

/** Run the Indonesian language layer on a piece of text (no data is stored). */
export const POST = handler(async (req) => {
  const user = await requireUser();
  if (!(await rateLimit(`lang:${user.id}`, 60, 60_000)).ok) throw new AppError(429, "rate_limited", "Terlalu banyak permintaan.");
  const { text } = await parseBody(req, z.object({ text: z.string().trim().min(1).max(500) }));
  return json({ interpretation: interpret(text) });
});
