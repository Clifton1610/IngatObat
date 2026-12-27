"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { MedicationView } from "@/lib/services/medications";
import type { SafetyWarning } from "@/lib/safety";
import { wibToday } from "@/lib/time";
import { api } from "@/lib/client/api";
import { Alert, Button, Field, inputClass } from "./ui";
import { InstructionHelper } from "./InstructionHelper";
import { IconAlert, IconPlus, IconX } from "./icons";

interface FormState {
  name: string;
  strength: string;
  form: string;
  instructions: string;
  notes: string;
  timesOfDay: string[];
  startDate: string;
  endDate: string;
  quantityPerDose: string;
  unit: string;
  stock: string;
}

const FORMS = ["tablet", "kapsul", "sirup", "tetes", "salep", "inhaler", "injeksi", "lainnya"];

function initial(med?: MedicationView): FormState {
  return {
    name: med?.name ?? "",
    strength: med?.strength ?? "",
    form: med?.form ?? "tablet",
    instructions: med?.instructions ?? "",
    notes: med?.notes ?? "",
    timesOfDay: med?.timesOfDay ?? ["08:00"],
    startDate: med?.startDate ?? wibToday(),
    endDate: med?.endDate ?? "",
    quantityPerDose: String(med?.quantityPerDose ?? 1),
    unit: med?.unit ?? "tablet",
    stock: med?.stock === null || med?.stock === undefined ? "" : String(med.stock),
  };
}

export function MedicationForm({ medication }: { medication?: MedicationView }) {
  const router = useRouter();
  const [f, setF] = useState<FormState>(() => initial(medication));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<SafetyWarning[] | null>(null);
  const [busy, setBusy] = useState(false);
  const isEdit = Boolean(medication);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  async function save(acknowledgeWarnings = false) {
    setBusy(true);
    setErrors({});
    setMessage(null);
    const body = {
      name: f.name,
      strength: f.strength || null,
      form: f.form || null,
      instructions: f.instructions || null,
      notes: f.notes || null,
      timesOfDay: f.timesOfDay.filter(Boolean),
      startDate: f.startDate,
      endDate: f.endDate || null,
      quantityPerDose: Number(f.quantityPerDose),
      unit: f.unit || "tablet",
      stock: f.stock === "" ? null : Number(f.stock),
      acknowledgeWarnings,
    };
    const res = await api(isEdit ? `/api/medications/${medication!.id}` : "/api/medications", {
      method: isEdit ? "PATCH" : "POST",
      body,
    });
    setBusy(false);
    if (res.ok) {
      router.push("/obat");
      router.refresh();
      return;
    }
    if (res.error.code === "safety_warning") {
      setWarnings((res.error.warnings as SafetyWarning[]) ?? []);
      return;
    }
    setErrors(res.error.fields ?? {});
    setMessage(res.error.message);
  }

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      {message && <Alert tone="danger">{message}</Alert>}

      <Field label="Nama obat" htmlFor="name" error={errors.name}>
        <input id="name" className={inputClass} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="mis. Amlodipine" required />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Kekuatan" htmlFor="strength" error={errors.strength}>
          <input id="strength" className={inputClass} value={f.strength} onChange={(e) => set("strength", e.target.value)} placeholder="mis. 5 mg" />
        </Field>
        <Field label="Bentuk" htmlFor="form" error={errors.form}>
          <select id="form" className={inputClass} value={f.form} onChange={(e) => set("form", e.target.value)}>
            {FORMS.map((x) => <option key={x}>{x}</option>)}
          </select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Jumlah per dosis" htmlFor="qty" error={errors.quantityPerDose}>
          <input id="qty" type="number" inputMode="decimal" min="0.25" step="0.25" className={inputClass}
            value={f.quantityPerDose} onChange={(e) => set("quantityPerDose", e.target.value)} />
        </Field>
        <Field label="Satuan" htmlFor="unit" error={errors.unit}>
          <input id="unit" className={inputClass} value={f.unit} onChange={(e) => set("unit", e.target.value)} placeholder="tablet / ml" />
        </Field>
      </div>

      <InstructionHelper
        onFill={(fill) =>
          setF((s) => ({
            ...s,
            ...(fill.timesOfDay ? { timesOfDay: fill.timesOfDay } : {}),
            ...(fill.quantityPerDose ? { quantityPerDose: String(fill.quantityPerDose) } : {}),
            ...(fill.unit ? { unit: fill.unit.replace(/\s*\(.*\)$/, "") } : {}),
            ...(fill.instructions ? { instructions: fill.instructions } : {}),
          }))
        }
      />

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-slate-800">Jam minum (WIB)</legend>
        {f.timesOfDay.map((t, i) => (
          <div key={i} className="flex gap-2">
            <input type="time" aria-label={`Jam minum ke-${i + 1}`} className={inputClass} value={t}
              onChange={(e) => set("timesOfDay", f.timesOfDay.map((x, j) => (j === i ? e.target.value : x)))} />
            {f.timesOfDay.length > 1 && (
              <Button type="button" variant="secondary" aria-label={`Hapus jam ke-${i + 1}`}
                onClick={() => set("timesOfDay", f.timesOfDay.filter((_, j) => j !== i))}>
                <IconX className="h-5 w-5" />
              </Button>
            )}
          </div>
        ))}
        {errors.timesOfDay && <p className="text-sm font-medium text-rose-700" role="alert">{errors.timesOfDay}</p>}
        {Object.entries(errors).filter(([k]) => k.startsWith("timesOfDay.")).slice(0, 1).map(([k, v]) => (
          <p key={k} className="text-sm font-medium text-rose-700" role="alert">{v}</p>
        ))}
        {f.timesOfDay.length < 8 && (
          <Button type="button" variant="ghost" onClick={() => set("timesOfDay", [...f.timesOfDay, "12:00"])}>
            <IconPlus className="h-5 w-5" /> Tambah jam
          </Button>
        )}
        <p className="text-sm text-slate-500">Diminum setiap hari pada jam-jam ini.</p>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Mulai" htmlFor="start" error={errors.startDate}>
          <input id="start" type="date" className={inputClass} value={f.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </Field>
        <Field label="Selesai (opsional)" htmlFor="end" error={errors.endDate}>
          <input id="end" type="date" className={inputClass} value={f.endDate} onChange={(e) => set("endDate", e.target.value)} />
        </Field>
      </div>

      <Field label="Aturan pakai" htmlFor="instructions" error={errors.instructions} hint="mis. sesudah makan, jangan dikunyah">
        <input id="instructions" className={inputClass} value={f.instructions} onChange={(e) => set("instructions", e.target.value)} />
      </Field>

      <Field label="Catatan" htmlFor="notes" error={errors.notes} hint="mis. hindari susu, resep dr. Sari">
        <textarea id="notes" rows={2} className={inputClass} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>

      <Field label="Stok saat ini (opsional)" htmlFor="stock" error={errors.stock} hint="Kosongkan jika tidak ingin melacak stok.">
        <input id="stock" type="number" inputMode="decimal" min="0" className={inputClass} value={f.stock}
          onChange={(e) => set("stock", e.target.value)} />
      </Field>

      {warnings && warnings.length > 0 && (
        <Alert tone="danger" icon={<IconAlert className="h-5 w-5" />} title="Peringatan keamanan dari profil Anda">
          <ul className="list-disc space-y-1 pl-4">
            {warnings.map((w, i) => <li key={i}>{w.message}</li>)}
          </ul>
          <p className="mt-2 text-xs">Pemeriksaan ini berbasis aturan sederhana (demo), bukan pengganti saran dokter/apoteker.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="danger" disabled={busy} onClick={() => save(true)}>Saya mengerti, tetap simpan</Button>
            <Button type="button" variant="secondary" onClick={() => setWarnings(null)}>Ubah data</Button>
          </div>
        </Alert>
      )}

      {!warnings && (
        <Button type="submit" block disabled={busy}>{busy ? "Menyimpan…" : isEdit ? "Simpan perubahan" : "Simpan obat"}</Button>
      )}
      {isEdit && (
        <p className="text-sm text-slate-500">Perubahan jadwal hanya berlaku untuk dosis berikutnya; riwayat dosis sebelumnya tidak diubah.</p>
      )}
    </form>
  );
}
