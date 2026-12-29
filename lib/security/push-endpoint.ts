/**
 * Push subscription endpoints come from the browser, and the server later
 * POSTs to them from the reminder job. Without a check, a logged-in user
 * could register any URL (e.g. an internal address) and make the server send
 * requests there (server-side request forgery). Only HTTPS endpoints of the
 * real browser push services are accepted.
 */
const PUSH_SERVICE_HOSTS = [
  "fcm.googleapis.com", // Chrome, Edge on Android, Samsung Internet, Opera
  "android.googleapis.com", // legacy Chrome endpoints
  "updates.push.services.mozilla.com", // Firefox
  "web.push.apple.com", // Safari (macOS, iOS home-screen apps)
];
const PUSH_SERVICE_SUFFIXES = [
  ".notify.windows.com", // Edge on Windows (WNS)
  ".push.apple.com",
];

export function isAllowedPushEndpoint(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.includes(host) || PUSH_SERVICE_SUFFIXES.some((s) => host.endsWith(s));
}
