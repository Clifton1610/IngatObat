/* IngatObat service worker: Web Push + notification actions. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "IngatObat", body: event.data ? event.data.text() : "" };
  }
  const options = {
    body: data.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: data.tag,
    renotify: Boolean(data.tag),
    requireInteraction: true,
    data: { url: data.url || "/hari-ini", doseId: data.doseId || null },
    // Action buttons are supported on Android/desktop Chrome; iOS ignores them.
    actions: data.doseId
      ? [
          { action: "take", title: "Sudah diminum" },
          { action: "snooze", title: "Tunda 15 menit" },
        ]
      : [],
  };
  event.waitUntil(self.registration.showNotification(data.title || "IngatObat", options));
});

async function focusOrOpen(url) {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of all) {
    if ("focus" in client) {
      client.navigate(url).catch(() => {});
      return client.focus();
    }
  }
  return self.clients.openWindow(url);
}

self.addEventListener("notificationclick", (event) => {
  const { url, doseId } = event.notification.data || {};
  event.notification.close();

  if (doseId && (event.action === "take" || event.action === "snooze")) {
    const body = event.action === "take" ? { action: "take" } : { action: "snooze", minutes: 15 };
    event.waitUntil(
      fetch(`/api/doses/${doseId}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
        .then((res) => {
          // If the session expired or the action failed, open the app instead.
          if (!res.ok) return focusOrOpen(url || "/hari-ini");
        })
        .catch(() => focusOrOpen(url || "/hari-ini")),
    );
    return;
  }
  event.waitUntil(focusOrOpen(url || "/hari-ini"));
});
