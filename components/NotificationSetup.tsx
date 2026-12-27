"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { Alert, Button } from "./ui";
import { IconBell } from "./icons";

type State = "loading" | "unsupported" | "ios-needs-install" | "no-server-key" | "denied" | "off" | "on";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

/**
 * Enables Web Push for this device and explains platform limits.
 * `compact` hides the card entirely once notifications are on.
 */
export function NotificationSetup({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(isIos() && !isStandalone() ? "ios-needs-install" : "unsupported");
        return;
      }
      const key = await api<{ publicKey: string | null }>("/api/push/public-key");
      if (!key.ok || !key.data.publicKey) return setState("no-server-key");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    setBusy(true);
    setMsg(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const key = await api<{ publicKey: string }>("/api/push/public-key");
      if (!key.ok || !key.data.publicKey) return setState("no-server-key");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key.data.publicKey) });
      const res = await api("/api/push/subscribe", { body: sub.toJSON() });
      if (!res.ok) throw new Error(res.error.message);
      setState("on");
      setMsg("Notifikasi aktif di perangkat ini.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Gagal mengaktifkan notifikasi.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api("/api/push/subscribe", { method: "DELETE", body: { endpoint: sub.endpoint } });
      await sub.unsubscribe();
    }
    setState("off");
    setBusy(false);
  }

  async function test() {
    setBusy(true);
    const r = await api("/api/push/test", { body: {} });
    setMsg(r.ok ? "Notifikasi tes dikirim." : r.error.message);
    setBusy(false);
  }

  if (state === "loading") return null;
  if (compact && (state === "on" || state === "no-server-key" || state === "unsupported")) return null;

  const icon = <IconBell className="h-5 w-5" />;
  switch (state) {
    case "ios-needs-install":
      return (
        <Alert tone="info" icon={icon} title="Aktifkan pengingat di iPhone">
          Di iPhone/iPad, notifikasi hanya berfungsi jika aplikasi ditambahkan ke Layar Utama (iOS 16.4+): ketuk tombol
          <strong> Bagikan</strong> di Safari, pilih <strong>Tambah ke Layar Utama</strong>, lalu buka IngatObat dari ikon tersebut.
        </Alert>
      );
    case "unsupported":
      return <Alert tone="info" icon={icon} title="Notifikasi tidak didukung">Browser ini tidak mendukung Web Push. Coba Chrome, Edge, Firefox, atau Safari terbaru.</Alert>;
    case "no-server-key":
      return <Alert tone="info" icon={icon} title="Notifikasi belum dikonfigurasi">Server belum memiliki kunci VAPID. Lihat README untuk mengaktifkan Web Push.</Alert>;
    case "denied":
      return (
        <Alert tone="warning" icon={icon} title="Izin notifikasi diblokir">
          Buka pengaturan situs di browser Anda dan izinkan notifikasi untuk menerima pengingat.
        </Alert>
      );
    case "off":
      return (
        <Alert tone="info" icon={icon} title="Aktifkan notifikasi pengingat">
          Pengingat dikirim oleh server, jadi tetap muncul walau aplikasi ditutup. Browser akan meminta izin Anda.
          <div className="mt-2">
            <Button onClick={enable} disabled={busy}>{busy ? "Memproses…" : "Aktifkan notifikasi"}</Button>
          </div>
          {msg && <p className="mt-2 font-medium">{msg}</p>}
        </Alert>
      );
    case "on":
      return (
        <Alert tone="success" icon={icon} title="Notifikasi aktif di perangkat ini">
          <div className="mt-1 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={test} disabled={busy}>Kirim tes</Button>
            <Button variant="ghost" onClick={disable} disabled={busy}>Matikan</Button>
          </div>
          {msg && <p className="mt-2 font-medium">{msg}</p>}
        </Alert>
      );
  }
}
