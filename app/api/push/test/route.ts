import { handler, json, requireUser } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { pushConfigured, sendPushToUser } from "@/lib/notify/push";

export const POST = handler(async () => {
  const user = await requireUser();
  if (!pushConfigured()) throw new AppError(503, "push_not_configured", "Kunci VAPID belum diatur di server.");
  const result = await sendPushToUser(user.id, {
    title: "Tes notifikasi IngatObat",
    body: "Notifikasi berfungsi. Pengingat obat akan muncul seperti ini.",
    url: "/hari-ini",
    tag: "test",
  });
  if (result.sent === 0) throw new AppError(404, "no_subscription", "Perangkat ini belum terdaftar untuk notifikasi.");
  return json(result);
});
