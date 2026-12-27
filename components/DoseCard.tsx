"use client";
import { useEffect, useState } from "react";
import type { DoseView } from "@/lib/services/doses";
import { MAX_SNOOZES } from "@/lib/dose-rules";
import { toWibTime } from "@/lib/time";
import { api } from "@/lib/client/api";
import { StatusBadge } from "./StatusBadge";
import { Button, inputClass } from "./ui";
import { IconCheck, IconClock, IconSkip, IconUndo } from "./icons";

const SKIP_REASONS = ["Lupa membawa obat", "Merasa efek samping", "Sesuai saran dokter", "Obat habis", "Lainnya"];

export function DoseCard({ dose, onChange }: { dose: DoseView; onChange: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<"none" | "snooze" | "skip">("none");
  const [reason, setReason] = useState(SKIP_REASONS[0]);
  const [otherReason, setOtherReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const open = dose.status === "pending" || dose.status === "snoozed";
  const canUndo = dose.canUndoUntil !== null && new Date(dose.canUndoUntil).getTime() > now;
  const isDue = new Date(dose.scheduledAt).getTime() <= now;

  async function act(body: object) {
    setBusy(true);
    setError(null);
    const res = await api<{ message: string }>(`/api/doses/${dose.id}`, { body });
    setBusy(false);
    setPanel("none");
    if (res.ok) onChange(res.data.message);
    else {
      setError(res.error.message);
      onChange("");
    }
  }

  return (
    <article
      className={`rounded-2xl border bg-white p-4 shadow-sm ${open && isDue ? "border-brand-500 ring-1 ring-brand-200" : "border-slate-200"}`}
      aria-label={`${dose.medicationName} pukul ${dose.timeWib}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-500">{dose.timeWib} WIB</p>
          <h3 className="truncate text-lg font-bold text-slate-900">
            {dose.medicationName} {dose.strength && <span className="font-medium text-slate-600">{dose.strength}</span>}
          </h3>
          <p className="text-base text-slate-700">
            {dose.quantityPerDose} {dose.unit}
            {dose.instructions ? ` · ${dose.instructions}` : ""}
          </p>
          {dose.notes && <p className="mt-0.5 text-sm text-slate-500">Catatan: {dose.notes}</p>}
        </div>
        <StatusBadge status={dose.status} />
      </div>

      {dose.status === "snoozed" && dose.snoozedUntil && (
        <p className="mt-2 text-sm text-amber-900">
          Ditunda sampai {toWibTime(new Date(dose.snoozedUntil))} WIB ({dose.snoozeCount}/{MAX_SNOOZES}x)
        </p>
      )}
      {dose.status === "taken" && dose.takenAt && (
        <p className="mt-2 text-sm text-emerald-900">Diminum pukul {toWibTime(new Date(dose.takenAt))} WIB</p>
      )}
      {dose.status === "skipped" && dose.skipReason && <p className="mt-2 text-sm text-slate-600">Alasan: {dose.skipReason}</p>}
      {open && (
        <p className="mt-2 text-sm text-slate-500">Tercatat terlewat jika belum dicatat sampai {toWibTime(new Date(dose.missedAt))} WIB.</p>
      )}

      {error && <p className="mt-2 text-sm font-medium text-rose-700" role="alert">{error}</p>}

      {open && panel === "none" && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button onClick={() => act({ action: "take" })} disabled={busy} className="col-span-2">
            <IconCheck className="h-5 w-5" /> Sudah diminum
          </Button>
          <Button variant="secondary" onClick={() => setPanel("snooze")} disabled={busy || dose.snoozeCount >= MAX_SNOOZES}>
            <IconClock className="h-5 w-5" /> Tunda
          </Button>
          <Button variant="secondary" onClick={() => setPanel("skip")} disabled={busy}>
            <IconSkip className="h-5 w-5" /> Lewati
          </Button>
        </div>
      )}

      {panel === "snooze" && (
        <div className="mt-3 space-y-2">
          <p className="text-sm font-semibold">Tunda berapa lama?</p>
          <div className="grid grid-cols-3 gap-2">
            <Button variant="secondary" onClick={() => act({ action: "snooze", minutes: 15 })} disabled={busy}>15 menit</Button>
            <Button variant="secondary" onClick={() => act({ action: "snooze", minutes: 30 })} disabled={busy}>30 menit</Button>
            <Button variant="ghost" onClick={() => setPanel("none")}>Batal</Button>
          </div>
        </div>
      )}

      {panel === "skip" && (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const r = reason === "Lainnya" ? otherReason.trim() : reason;
            if (!r) return setError("Tuliskan alasan melewati dosis.");
            act({ action: "skip", reason: r });
          }}
        >
          <label htmlFor={`reason-${dose.id}`} className="text-sm font-semibold">Alasan melewati dosis</label>
          <select id={`reason-${dose.id}`} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)}>
            {SKIP_REASONS.map((r) => <option key={r}>{r}</option>)}
          </select>
          {reason === "Lainnya" && (
            <input className={inputClass} placeholder="Tulis alasan" maxLength={200} value={otherReason}
              onChange={(e) => setOtherReason(e.target.value)} aria-label="Alasan lainnya" />
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button type="submit" variant="danger" disabled={busy}>Lewati dosis</Button>
            <Button type="button" variant="ghost" onClick={() => setPanel("none")}>Batal</Button>
          </div>
        </form>
      )}

      {canUndo && (
        <div className="mt-3">
          <Button variant="ghost" onClick={() => act({ action: "undo" })} disabled={busy}>
            <IconUndo className="h-5 w-5" /> Batalkan (maks. 5 menit)
          </Button>
        </div>
      )}
    </article>
  );
}
