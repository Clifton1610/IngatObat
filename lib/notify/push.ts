/** Web Push delivery (VAPID). Server-only. */
import webpush from "web-push";
import { prisma } from "../db";
import { isAllowedPushEndpoint } from "../security/push-endpoint";
import { appUrl } from "../app-url";

let configured: boolean | null = null;

export function pushConfigured(): boolean {
  if (configured !== null) return configured;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    configured = false;
    return false;
  }
  // The subject must be a mailto: or https: URL. Default to the app's own
  // https address (push services such as Apple's reject localhost/example).
  const subject = VAPID_SUBJECT || (appUrl().startsWith("https://") ? appUrl() : "mailto:admin@example.com");
  webpush.setVapidDetails(subject, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  configured = true;
  return true;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  doseId?: string;
}

/**
 * Send a payload to every subscription of a user.
 * Subscriptions that the push service reports as gone (404/410) are deleted.
 */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<{ sent: number; removed: number }> {
  if (!pushConfigured()) return { sent: 0, removed: 0 };
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  let sent = 0;
  let removed = 0;
  await Promise.all(
    subs.map(async (s) => {
      // Defense in depth: never send to an endpoint outside the push services,
      // even if one reached the database before validation existed.
      if (!isAllowedPushEndpoint(s.endpoint)) {
        await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        removed++;
        return;
      }
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60, urgency: "high" },
        );
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
          removed++;
        } else {
          console.warn(`[push] send failed (${status ?? "?"}) for subscription ${s.id}`);
        }
      }
    }),
  );
  return { sent, removed };
}
