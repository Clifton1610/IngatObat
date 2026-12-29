import { prisma } from "@/lib/db";
import { handler, json, parseBody, requireUser } from "@/lib/api";
import { pushSubscriptionSchema } from "@/lib/validation";
import { z } from "zod";

const MAX_SUBSCRIPTIONS_PER_USER = 10;

export const POST = handler(async (req) => {
  const user = await requireUser();
  const sub = await parseBody(req, pushSubscriptionSchema);
  const data = {
    userId: user.id,
    p256dh: sub.keys.p256dh,
    auth: sub.keys.auth,
    userAgent: req.headers.get("user-agent")?.slice(0, 200) ?? null,
  };
  // Bound the number of devices per account so one account cannot fan out
  // reminder pushes to an unlimited list of endpoints: the oldest go first.
  const others = await prisma.pushSubscription.findMany({
    where: { userId: user.id, NOT: { endpoint: sub.endpoint } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const evict = others.slice(MAX_SUBSCRIPTIONS_PER_USER - 1).map((s) => s.id);
  if (evict.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: evict } } });
  // An endpoint belongs to one browser; re-subscribing moves it to the current user.
  await prisma.pushSubscription.upsert({ where: { endpoint: sub.endpoint }, create: { endpoint: sub.endpoint, ...data }, update: data });
  return json({ ok: true }, { status: 201 });
});

export const DELETE = handler(async (req) => {
  const user = await requireUser();
  const { endpoint } = await parseBody(req, z.object({ endpoint: z.string().url() }));
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: user.id } });
  return json({ ok: true });
});
