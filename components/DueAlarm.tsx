"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { DoseView } from "@/lib/services/doses";
import { MAX_SNOOZES } from "@/lib/dose-rules";
import { api } from "@/lib/client/api";
import { startAlarm, stopAlarm, unlockAlarm } from "@/lib/client/alarm";
import { AlarmOverlay } from "./AlarmOverlay";
import { Button } from "./ui";
import { IconBell } from "./icons";

const PREF_KEY = "io_alarm";
const SEEN_KEY = "io_alarm_seen";
const CHECK_MS = 15_000;

/** The moment a dose should ring: scheduled time, or the end of its snooze. */
function dueKey(d: DoseView): { key: string; due: number } | null {
  if (d.status === "pending") return { key: `${d.id}@${d.scheduledAt}`, due: new Date(d.scheduledAt).getTime() };
  if (d.status === "snoozed" && d.snoozedUntil) return { key: `${d.id}@${d.snoozedUntil}`, due: new Date(d.snoozedUntil).getTime() };
  return null;
}

function seen(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

/**
 * In-app alarm for the Hari Ini page: when a dose becomes due while the app is
 * open, play a sound and show a full-screen card. Push notifications cover
 * the case where the app is closed. The choice is stored on this device only.
 */
export function DueAlarm({ doses, onChange }: { doses: DoseView[]; onChange: (message: string) => void }) {
  const [enabled, setEnabled] = useState(false);
  const [queue, setQueue] = useState<DoseView[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => setEnabled(localStorage.getItem(PREF_KEY) === "on"), []);

  // Browsers allow sound only after a tap: unlock on the first touch of the page.
  useEffect(() => {
    if (!enabled) return;
    const unlock = () => unlockAlarm();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setTick((n) => n + 1), CHECK_MS);
    return () => clearInterval(t);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const now = Date.now();
    const already = seen();
    const due = doses.filter((d) => {
      const k = dueKey(d);
      return k && k.due <= now && now < new Date(d.missedAt).getTime() && !already.has(k.key);
    });
    if (!due.length) return;
    for (const d of due) already.add(dueKey(d)!.key);
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...already].slice(-200)));
    setQueue((q) => [...q, ...due.filter((d) => !q.some((x) => x.id === d.id))]);
    startAlarm();
  }, [doses, enabled, tick]);

  const current = queue[0] ?? null;
  const dismiss = useCallback(() => {
    setQueue((q) => {
      const rest = q.slice(1);
      if (!rest.length) stopAlarm();
      return rest;
    });
  }, []);

  async function act(body: object) {
    if (!current) return;
    setBusy(true);
    setError(null);
    const r = await api<{ message: string }>(`/api/doses/${current.id}`, { body });
    setBusy(false);
    if (r.ok) {
      onChange(r.data.message);
      dismiss();
    } else setError(r.error.message);
  }

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    localStorage.setItem(PREF_KEY, next ? "on" : "off");
    if (next) {
      unlockAlarm();
      startAlarm(2); // short test so the user hears it works
    } else stopAlarm();
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex items-start gap-2">
          <IconBell className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" />
          <div className="text-sm">
            <p className="font-semibold">Alarm saat aplikasi terbuka</p>
            <p className="text-slate-600">
              {enabled ? "Aktif di perangkat ini." : "Bunyi + layar penuh saat waktunya minum."}{" "}
              <Link href="/simulator" className="font-semibold text-brand-700 underline">Coba di simulator</Link>
            </p>
          </div>
        </div>
        <Button variant={enabled ? "secondary" : "primary"} onClick={toggle} className="shrink-0 px-3 text-sm">
          {enabled ? "Matikan" : "Aktifkan"}
        </Button>
      </div>
      {current && (
        <>
          <AlarmOverlay
            alarm={{
              label: queue.length > 1 ? `1 dari ${queue.length} pengingat` : undefined,
              title: current.status === "snoozed" ? "Pengingat ulang" : "Waktunya minum obat",
              medication: [current.medicationName, current.strength].filter(Boolean).join(" "),
              detail: `${current.quantityPerDose} ${current.unit}${current.instructions ? ` · ${current.instructions}` : ""}`,
              timeWib: current.timeWib,
            }}
            busy={busy}
            canSnooze={current.snoozeCount < MAX_SNOOZES}
            onTake={() => act({ action: "take" })}
            onSnooze={() => act({ action: "snooze", minutes: 15 })}
            onClose={dismiss}
          />
          {error && <p role="alert" className="fixed inset-x-4 top-4 z-[60] mx-auto max-w-md rounded-xl bg-rose-700 p-3 text-center text-sm font-semibold text-white">{error}</p>}
        </>
      )}
    </>
  );
}
