"use client";
import Link from "next/link";
import { useState } from "react";
import type { Interpretation } from "@/lib/language";
import { api } from "@/lib/client/api";
import { Alert, Button, Card, PageHeader, inputClass } from "@/components/ui";

const EXAMPLES = [
  "ingetin minum amlodipin setengah 8 pagi",
  "S 3 dd 1 tab p.c.",
  "obatnya diminum abis magrib sm sebelum tidur",
  "udh minum amoxcillin td jam 7",
  "jam 8 pagi dan malam, 1/2 tablet",
  "saya gk sesak napas, cuma batuk",
  "tidak sesak napas tapi dada sakit bgt",
  "kalau tiba2 pingsan harus gimana?",
  "minum obat darah tinggi tiap malam",
  "diclofenac sodium 2x sehari sesudah makan",
];

const MEAL: Record<string, string> = { before: "sebelum makan", after: "sesudah makan", with: "saat makan" };

export default function LanguagePage() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Interpretation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function analyze(value = text) {
    if (!value.trim()) return;
    setText(value);
    setBusy(true);
    setError(null);
    const r = await api<{ interpretation: Interpretation }>("/api/language/interpret", { body: { text: value } });
    setBusy(false);
    if (r.ok) setResult(r.data.interpretation);
    else setError(r.error.message);
  }

  return (
    <div className="pb-6">
      <PageHeader title="Analisis bahasa" subtitle="Cara IngatObat memahami bahasa Indonesia sehari-hari" />
      <p className="mb-3 text-sm text-slate-700">
        Lapisan bahasa ini berbasis aturan (tanpa AI dan tanpa menyimpan teks Anda). Ia dipakai oleh asisten, formulir obat,
        dan pemeriksa tanda bahaya. <Link href="/asisten" className="font-semibold text-brand-700 underline">Kembali ke Asisten</Link>
      </p>

      <form onSubmit={(e) => { e.preventDefault(); analyze(); }} className="space-y-2">
        <label htmlFor="lang-input" className="block text-sm font-semibold">Tulis kalimat</label>
        <textarea id="lang-input" rows={2} maxLength={500} className={inputClass} value={text}
          placeholder="mis. obatnya diminum setengah 9 malam" onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={busy || !text.trim()}>{busy ? "Menganalisis…" : "Analisis"}</Button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2" aria-label="Contoh kalimat">
        {EXAMPLES.map((ex) => (
          <button key={ex} type="button" onClick={() => analyze(ex)}
            className="min-h-11 rounded-full border border-slate-300 bg-white px-3 text-left text-sm hover:border-brand-600">
            {ex}
          </button>
        ))}
      </div>

      {error && <div className="mt-4"><Alert tone="danger">{error}</Alert></div>}

      {result && (
        <div className="mt-5 space-y-3" aria-live="polite">
          <Section title="1. Normalisasi ejaan informal">
            <p className="break-words font-mono text-sm">{result.normalized}</p>
            {result.corrections.length ? (
              <ul className="mt-2 flex flex-wrap gap-1.5 text-sm">
                {result.corrections.map((c, i) => (
                  <li key={i} className="rounded-lg bg-slate-100 px-2 py-0.5">
                    <s className="text-slate-500">{c.from}</s> → <strong>{c.to}</strong>
                    <span className="ml-1 text-xs text-slate-500">{CORRECTION_LABEL[c.reason]}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>Tidak ada yang perlu dinormalisasi.</Empty>}
          </Section>

          <Section title="2. Ungkapan waktu">
            {result.time.times.map((t) => (
              <Row key={t.time + t.source} label={`“${t.source}”`} value={`${t.time} WIB${t.approximate ? " (perkiraan)" : ""}`} note={t.explanation} />
            ))}
            {result.time.ambiguities.map((a) => (
              <div key={a.source} className="rounded-xl bg-amber-50 p-2 text-sm text-amber-950">
                <strong>Ambigu:</strong> {a.question}
              </div>
            ))}
            {result.time.frequencyPerDay && <Row label="Frekuensi" value={`${result.time.frequencyPerDay}× sehari`} />}
            {!result.time.times.length && !result.time.ambiguities.length && !result.time.frequencyPerDay && <Empty>Tidak ada ungkapan waktu.</Empty>}
            {result.schedule.times.length > 0 && (
              <p className="mt-2 text-sm">
                <strong>Jadwal pengingat:</strong> {result.schedule.times.join(", ")} WIB
                <span className="text-slate-600"> ({result.schedule.source === "explicit" ? "dari jam yang disebut" : "disarankan dari aturan pakai"})</span>
              </p>
            )}
          </Section>

          <Section title="3. Aturan pakai (signa resep)">
            {result.dosage.plain ? (
              <>
                <p className="text-sm"><strong>Artinya:</strong> {result.dosage.plain}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                  <dt className="text-slate-600">Frekuensi</dt><dd>{result.dosage.frequencyPerDay ? `${result.dosage.frequencyPerDay}× sehari` : "–"}</dd>
                  <dt className="text-slate-600">Jumlah</dt><dd>{result.dosage.quantity ?? "–"} {result.dosage.unit ?? ""}</dd>
                  <dt className="text-slate-600">Makan</dt><dd>{result.dosage.mealRelation ? MEAL[result.dosage.mealRelation] : "–"}</dd>
                  <dt className="text-slate-600">Bila perlu</dt><dd>{result.dosage.asNeeded ? "Ya" : "Tidak"}</dd>
                </dl>
                {result.dosage.glossary.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-sm">
                    {result.dosage.glossary.map((g) => (
                      <li key={g.token}><code className="rounded bg-slate-100 px-1">{g.token}</code> = {g.meaning}{g.origin && <span className="text-slate-500"> ({g.origin})</span>}</li>
                    ))}
                  </ul>
                )}
                {result.dosage.notes.map((n) => <p key={n} className="mt-1 text-sm text-slate-600">{n}</p>)}
              </>
            ) : <Empty>Tidak ada aturan pakai yang dikenali.</Empty>}
          </Section>

          <Section title="4. Nama obat">
            {result.drugs.map((d) => (
              <Row key={d.canonical} label={`“${d.matched}”`} value={d.canonical} note={`${METHOD_LABEL[d.method]} · nama internasional: ${d.english}`} />
            ))}
            {result.layTerms.map((l) => (
              <div key={l.phrase} className="rounded-xl bg-sky-50 p-2 text-sm text-sky-950">
                <strong>{l.category}:</strong> {l.question}
              </div>
            ))}
            {!result.drugs.length && !result.layTerms.length && <Empty>Tidak ada nama obat yang dikenali.</Empty>}
          </Section>

          <Section title="5. Tanda bahaya (negasi & intensitas)">
            {result.redFlags.matches.length ? (
              <ul className="space-y-1.5 text-sm">
                {result.redFlags.matches.map((m, i) => (
                  <li key={i} className="rounded-xl bg-slate-50 p-2">
                    <strong>“{m.phrase}”</strong>{" "}
                    {m.negated
                      ? <span className="text-emerald-800">dinegasi oleh “{m.negationCue}” → diabaikan</span>
                      : <span className="text-rose-800">aktif</span>}
                    {m.hypothetical && <span className="text-slate-600"> · kalimat pengandaian (tetap diperlakukan hati-hati)</span>}
                    {m.intensity && <span className="text-slate-600"> · intensitas {m.intensity === "high" ? "tinggi" : "rendah"}</span>}
                  </li>
                ))}
              </ul>
            ) : <Empty>Tidak ada frasa tanda bahaya.</Empty>}
            <p className={`mt-2 text-sm font-semibold ${result.redFlags.kind ? "text-rose-800" : "text-emerald-800"}`}>
              Keputusan: {result.redFlags.kind === "medical" ? "tampilkan kartu darurat (119/IGD)" : result.redFlags.kind === "self_harm" ? "tampilkan dukungan & layanan krisis" : "bukan keadaan darurat"}
            </p>
          </Section>
        </div>
      )}

      <p className="mt-6 text-xs text-slate-500">
        Contoh dan aturan dirancang dari tata bahasa, bukan dari data pengguna. Jam salat dan jam makan adalah perkiraan untuk Jakarta.
      </p>
    </div>
  );
}

const CORRECTION_LABEL = { colloquial: "informal", elongation: "huruf berulang", number: "angka" } as const;
const METHOD_LABEL = { exact: "cocok persis", "spelling-rule": "aturan ejaan serapan", typo: "toleransi salah ketik" } as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <h2 className="mb-2 text-base font-bold">{title}</h2>
      <div className="space-y-1.5">{children}</div>
    </Card>
  );
}
function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="text-sm">
      <p><span className="text-slate-700">{label}</span> → <strong>{value}</strong></p>
      {note && <p className="text-xs text-slate-600">{note}</p>}
    </div>
  );
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-slate-500">{children}</p>;
}
