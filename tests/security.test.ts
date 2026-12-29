import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint } from "@/lib/security/push-endpoint";
import { isCrossSiteRequest } from "@/lib/security/origin";
import { pushSubscriptionSchema } from "@/lib/validation";

describe("push endpoint allowlist (SSRF guard)", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
    "https://web.push.apple.com/QGx",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc", // not https
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/push",
    "https://fcm.googleapis.com.evil.example/x", // suffix trick
    "https://evilnotify.windows.com/x", // not a subdomain
    "https://user:pw@fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "not a url",
  ])("rejects %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(false));

  it("is enforced by the subscription schema", () => {
    const keys = { p256dh: "k", auth: "a" };
    expect(pushSubscriptionSchema.safeParse({ endpoint: "https://10.0.0.1/x", keys }).success).toBe(false);
    expect(pushSubscriptionSchema.safeParse({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys }).success).toBe(true);
  });
});

describe("cross-site request check (CSRF defense in depth)", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("allows same-origin POSTs", () => {
    expect(isCrossSiteRequest("POST", h({ host: "ingat-obat.vercel.app", origin: "https://ingat-obat.vercel.app", "sec-fetch-site": "same-origin" }))).toBe(false);
  });
  it("allows reads and non-browser clients without Origin", () => {
    expect(isCrossSiteRequest("GET", h({ host: "a.test", origin: "https://evil.test" }))).toBe(false);
    expect(isCrossSiteRequest("POST", h({ host: "a.test" }))).toBe(false);
  });
  it("blocks POSTs from another site", () => {
    expect(isCrossSiteRequest("POST", h({ host: "a.test", origin: "https://evil.test" }))).toBe(true);
    expect(isCrossSiteRequest("DELETE", h({ host: "a.test", "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(isCrossSiteRequest("POST", h({ host: "a.test", origin: "null" }))).toBe(true);
  });
  it("honors the proxy's forwarded host", () => {
    expect(isCrossSiteRequest("POST", h({ host: "internal:3000", "x-forwarded-host": "a.test", origin: "https://a.test" }))).toBe(false);
  });
});
