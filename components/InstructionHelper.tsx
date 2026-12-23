"use client";
import { useState } from "react";
import type { Interpretation } from "@/lib/language";
import { api } from "@/lib/client/api";
import { Button, inputClass } from "./ui";

export interface InstructionFill {
  timesOfDay?: string[];
  quantityPerDose?: number;
  unit?: string;
  instructions?: string;
}

/**
 * "Isi dari aturan pakai": paste the instruction from a label or prescription
 * ("3 dd 1 tab p.c.", "3x1 sesudah makan", "setengah 8 pagi dan abis magrib")
 * and fill the form fields from the language layer's interpretation.
 */
export function InstructionHelper({ onFill }: { onFill: (fill: InstructionFill) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Interpretation | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    const r = await api<{ interpretation: Interpretation }>("/api/language/interpret", { body: { text } });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    const i = r.data.interpretation;
    setResult(i);
    const meal = i.dosage.mealRelation ? { before: "sebelum makan", after: "sesudah makan", with: "saat makan" }[i.dosage.mealRelation] : undefined;
    const extra = i.dosage.timing.includes("sebelum tidur") && meal !== "sebelum tidur" ? "sebelum tidur" : undefined;
    onFill({
      timesOfDay: !i.schedule.needsClarification && i.schedule.times.length ? i.schedule.times : undefined,
      quantityPerDose: i.dosage.quantity ?? undefined,
      unit: i.dosage.unit ?? undefined,
      instructions: [meal, extra].filter(Boolean).join(", ") || undefined,
    });
  }

  return (
    <div className="space-y-2 rounded-2xl border border-sky-200 bg-sky-50 p-3">
      <label htmlFor="instruction-helper" className="block text-sm font-semibold text-sky-950">
        Isi otomatis dari aturan pakai
      </label>
      <p className="text-sm text-sky-900">Salin dari label/resep, atau tulis dengan bahasa sehari-hari.</p>
      <div className="flex gap-2">
        <input id="instruction-helper" className={inputClass} value={text} maxLength={300}
          placeholder="mis. 3 dd 1 tab p.c. / setengah 8 pagi" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); run(); } }} />
        <Button type="button" variant="secondary" onClick={run} disabled={busy || !text.trim()}>Baca</Button>
      </div>
      {error && <p className="text-sm font-medium text-rose-700" role="alert">{error}</p>}
      {result && (
        <div className="space-y-1 text-sm text-sky-950" aria-live="polite">
          {result.dosage.plain && <p><strong>Artinya:</strong> {result.dosage.plain}</p>}
          {result.time.times.map((t) => (
            <p key={t.time + t.source}>“{t.source}” → <strong>{t.time} WIB</strong>{t.approximate ? " (perkiraan)" : ""} · {t.explanation}</p>
          ))}
          {result.schedule.source === "suggested" && <p>Jam disarankan: <strong>{result.schedule.times.join(", ")} WIB</strong></p>}
          {result.dosage.glossary.filter((g) => g.origin).map((g) => (
            <p key={g.token}><code className="rounded bg-white px-1">{g.token}</code> = {g.meaning} <span className="text-sky-800">({g.origin})</span></p>
          ))}
          {result.time.ambiguities.map((a) => <p key={a.source} className="font-medium text-amber-900">⚠ {a.question}</p>)}
          {result.dosage.notes.map((n) => <p key={n} className="text-sky-800">{n}</p>)}
          {!result.dosage.plain && !result.time.times.length && !result.time.ambiguities.length && (
            <p>Tidak ada jam atau aturan pakai yang dikenali.</p>
          )}
        </div>
      )}
    </div>
  );
}
