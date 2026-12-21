import { prisma } from "@/lib/db";
import { createSession, verifyPassword } from "@/lib/auth";
import { handler, json, parseBody } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

export const POST = handler(async (req) => {
  const input = await parseBody(req, loginSchema);
  if (!rateLimit(`login:${input.email}`, 10, 15 * 60_000).ok) {
    throw new AppError(429, "rate_limited", "Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.");
  }
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  // Same message for unknown email and wrong password (no account enumeration).
  if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
    throw new AppError(401, "invalid_credentials", "Email atau kata sandi salah.");
  }
  await createSession(user.id);
  return json({ user: { id: user.id, email: user.email, name: user.name } });
});
