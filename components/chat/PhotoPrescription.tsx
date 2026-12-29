"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { photoToJpegDataUrl } from "@/lib/client/image";
import { Button, Spinner } from "../ui";
import { IconAlert, IconCamera } from "../icons";

const CONSENT_KEY = "io_photo_consent_v1";

type Step =
  | { kind: "closed" }
  | { kind: "unavailable" }
  | { kind: "consent" }
  | { kind: "pick" }
  | { kind: "reading"; preview: string }
  | { kind: "review"; preview: string; text: string; unclear: number }
  | { kind: "error"; message: string };

/**
 * "Foto resep": photo -> AI transcription -> the user checks and edits the
 * text -> it is sent to the assistant like a typed prescription, so the
 * normal prescription reader and Konfirmasi card apply.
 */
export function PhotoPrescription({ aiEnabled, disabled, onSend }: { aiEnabled: boolean; disabled?: boolean; onSend: (text: string) => void }) {
  const [step, setStep] = useState<Step>({ kind: "closed" });
  const [agree, setAgree] = useState(false);
  const [checked, setChecked] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  function open() {
    setChecked(false);
    if (!aiEnabled) return setStep({ kind: "unavailable" });
    setStep(localStorage.getItem(CONSENT_KEY) === "yes" ? { kind: "pick" } : { kind: "consent" });
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    let image: string;
    try {
      image = await photoToJpegDataUrl(file);
    } catch (e) {
      return setStep({ kind: "error", message: (e as Error).message });
    }
    setStep({ kind: "reading", preview: image });
    const r = await api<{ found: boolean; text: string; unclear: number }>("/api/prescription/photo", { body: { image, consent: true } });
    if (!r.ok) return setStep({ kind: "error", message: r.error.message });
    if (!r.data.found) return setStep({ kind: "error", message: "Tidak ada resep atau label obat yang terbaca pada foto ini. Coba foto lebih dekat dan terang." });
    setStep({ kind: "review", preview: image, text: r.data.text, unclear: r.data.unclear });
  }

  const close = () => setStep({ kind: "closed" });
  const unresolved = step.kind === "review" ? (step.text.match(/\[\?\]/g) ?? []).length : 0;

  return (
    <>
      <button type="button" onClick={open} disabled={disabled} aria-label="Foto resep"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-brand-800 disabled:text-slate-300">
        <IconCamera className="h-5 w-5" />
      </button>

      {/* Hidden pickers: camera, or gallery/screenshots */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="hidden"
        onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />

      {step.kind !== "closed" && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="photo-title">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl">
            <h2 id="photo-title" className="text-xl font-bold">Foto resep</h2>

            {step.kind === "unavailable" && (
              <>
                <p className="mt-2 text-slate-700">
                  Membaca foto membutuhkan model AI, yang belum diaktifkan di aplikasi ini (mode demo). Anda tetap bisa
                  <strong> mengetik atau menempel resep</strong> di kolom pesan, misalnya:
                </p>
                <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-100 p-2 text-sm">{"R/ Amoxicillin 500 mg No. XV\nS 3 dd 1 tab p.c."}</pre>
                <Button block className="mt-4" onClick={close}>Mengerti</Button>
              </>
            )}

            {step.kind === "consent" && (
              <>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                  <li>Foto dikirim ke penyedia AI (lewat OpenRouter) <strong>hanya untuk dibaca</strong>. IngatObat tidak menyimpan foto Anda.</li>
                  <li>Resep berisi data kesehatan. Bila bisa, potong atau tutupi nama dan alamat pasien sebelum memotret.</li>
                  <li>AI bisa salah membaca, terutama tulisan tangan. Anda akan memeriksa teksnya sebelum apa pun disimpan.</li>
                </ul>
                <label className="mt-3 flex min-h-11 items-start gap-2 text-sm font-medium">
                  <input type="checkbox" className="mt-1 h-5 w-5" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                  Saya setuju foto resep dikirim ke penyedia AI untuk dibaca.
                </label>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={close}>Batal</Button>
                  <Button disabled={!agree} onClick={() => { localStorage.setItem(CONSENT_KEY, "yes"); setStep({ kind: "pick" }); }}>Lanjut</Button>
                </div>
              </>
            )}

            {step.kind === "pick" && (
              <>
                <p className="mt-2 text-sm text-slate-700">Foto resep atau etiket obat dengan cahaya terang, tegak lurus, dan seluruh tulisan terlihat. Tangkapan layar resep elektronik juga bisa.</p>
                <div className="mt-4 grid gap-2">
                  <Button block onClick={() => cameraRef.current?.click()}><IconCamera className="h-5 w-5" /> Ambil foto</Button>
                  <Button block variant="secondary" onClick={() => galleryRef.current?.click()}>Pilih dari galeri / tangkapan layar</Button>
                  <Button block variant="ghost" onClick={close}>Batal</Button>
                </div>
                <button type="button" className="mt-2 text-xs text-slate-500 underline" onClick={() => { localStorage.removeItem(CONSENT_KEY); setAgree(false); close(); }}>
                  Tarik persetujuan pengiriman foto
                </button>
              </>
            )}

            {step.kind === "reading" && (
              <div className="mt-3 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={step.preview} alt="Foto resep yang dipilih" className="mx-auto max-h-48 rounded-xl border border-slate-200" />
                <Spinner label="Membaca resep…" />
              </div>
            )}

            {step.kind === "review" && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={step.preview} alt="Foto resep" className="mt-2 max-h-40 rounded-xl border border-slate-200" />
                <p className="mt-3 text-sm font-semibold">Teks yang terbaca. Cocokkan dengan resep asli dan perbaiki bila perlu:</p>
                <label htmlFor="photo-text" className="sr-only">Teks resep</label>
                <textarea id="photo-text" rows={Math.min(12, Math.max(4, step.text.split("\n").length + 1))} maxLength={2000}
                  className="mt-1 w-full rounded-xl border border-slate-300 p-2 font-mono text-sm"
                  value={step.text} onChange={(e) => { setChecked(false); setStep({ ...step, text: e.target.value }); }} />
                {unresolved > 0 && (
                  <p className="mt-2 flex items-start gap-1 rounded-xl bg-amber-50 p-2 text-sm text-amber-950" role="alert">
                    <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    {unresolved} bagian tidak terbaca ([?]). Ganti dengan tulisan pada resep, atau hapus barisnya. Jangan menebak dosis.
                  </p>
                )}
                <label className="mt-3 flex min-h-11 items-start gap-2 text-sm font-medium">
                  <input type="checkbox" className="mt-1 h-5 w-5" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                  Saya sudah mencocokkan nama obat, dosis, dan aturan pakai dengan resep asli.
                </label>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={close}>Batal</Button>
                  <Button disabled={!checked || unresolved > 0 || !step.text.trim()} onClick={() => { onSend(step.text.trim()); close(); }}>
                    Kirim ke asisten
                  </Button>
                </div>
                <p className="mt-2 text-xs text-slate-500">Setelah dikirim, asisten menampilkan kartu pengingat. Belum ada yang tersimpan sebelum Anda menekan Konfirmasi.</p>
              </>
            )}

            {step.kind === "error" && (
              <>
                <p className="mt-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-900" role="alert">{step.message}</p>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={close}>Tutup</Button>
                  <Button onClick={() => setStep({ kind: "pick" })}>Coba lagi</Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
