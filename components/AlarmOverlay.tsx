"use client";
import { useEffect } from "react";
import { Button } from "./ui";
import { IconBell, IconCheck, IconClock } from "./icons";

export interface AlarmInfo {
  title: string;
  medication: string;
  detail: string;
  timeWib: string;
  /** Shown above the medication, e.g. "Simulasi" or the WIB clock. */
  label?: string;
}

/**
 * Full-screen alarm shown when a dose is due while the app is open.
 * Used by the real Hari Ini page and by the simulator.
 */
export function AlarmOverlay({
  alarm,
  onTake,
  onSnooze,
  onClose,
  busy,
  canSnooze = true,
}: {
  alarm: AlarmInfo;
  onTake: () => void;
  onSnooze: () => void;
  onClose: () => void;
  busy?: boolean;
  canSnooze?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/70 p-4 sm:items-center" role="alertdialog" aria-modal="true" aria-labelledby="alarm-title" aria-describedby="alarm-desc">
      <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 animate-pulse items-center justify-center rounded-full bg-brand-100 text-brand-800">
            <IconBell className="h-7 w-7" />
          </span>
          <div>
            {alarm.label && <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{alarm.label}</p>}
            <h2 id="alarm-title" className="text-xl font-bold">{alarm.title}</h2>
          </div>
        </div>
        <div id="alarm-desc" className="mt-4 rounded-2xl bg-brand-50 p-4">
          <p className="text-lg font-bold text-brand-900">{alarm.medication}</p>
          <p className="text-slate-700">{alarm.detail}</p>
          <p className="mt-1 text-sm font-semibold text-slate-600">Jadwal {alarm.timeWib} WIB</p>
        </div>
        <div className="mt-4 grid gap-2">
          <Button autoFocus onClick={onTake} disabled={busy} block><IconCheck className="h-5 w-5" /> Sudah diminum</Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={onSnooze} disabled={busy || !canSnooze}><IconClock className="h-5 w-5" /> Tunda 15 menit</Button>
            <Button variant="ghost" onClick={onClose} disabled={busy}>Tutup</Button>
          </div>
          {!canSnooze && <p className="text-center text-xs text-slate-600">Sudah ditunda 2 kali (batas maksimal).</p>}
        </div>
      </div>
    </div>
  );
}
