import { prisma } from "@/lib/db";
import { createSession, hashPassword } from "@/lib/auth";
import { handler, json, parseBody } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { registerSchema } from "@/lib/validation";

export const POST = handler(async (req) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!rateLimit(`register:${ip}`, 10, 60 * 60_000).ok) {
    throw new AppError(429, "rate_limited", "Terlalu banyak percobaan. Coba lagi nanti.");
  }
  const input = await parseBody(req, registerSchema);
  const exists = await prisma.user.findUnique({ where: { email: input.email } });
  if (exists) throw new AppError(409, "email_taken", "Email sudah terdaftar.", { fields: { email: "Email sudah terdaftar." } });
  const user = await prisma.user.create({
    data: { email: input.email, name: input.name, passwordHash: await hashPassword(input.password), profile: { create: {} } },
  });
  await createSession(user.id);
  return json({ user: { id: user.id, email: user.email, name: user.name } }, { status: 201 });
});
