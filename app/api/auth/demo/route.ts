import { createSession } from "@/lib/auth";
import { handler, json } from "@/lib/api";
import { ensureFreshDemoAccount } from "@/lib/demo";
import { AppError } from "@/lib/errors";
import { clientIp, rateLimit } from "@/lib/rate-limit";

/** One-click sign-in to the shared demo account (only when DEMO_ACCOUNT="true"). */
export const POST = handler(async (req) => {
  if (!(await rateLimit(`demo-login:${clientIp(req)}`, 20, 60 * 60_000)).ok) {
    throw new AppError(429, "rate_limited", "Terlalu banyak percobaan. Coba lagi nanti.");
  }
  const demo = await ensureFreshDemoAccount();
  if (!demo) throw new AppError(404, "demo_disabled", "Akun demo tidak tersedia.");
  await createSession(demo.userId);
  return json({ ok: true });
});
