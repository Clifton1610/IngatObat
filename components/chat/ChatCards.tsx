"use client";
import Link from "next/link";
import { useState } from "react";
import type { ChatCard, PendingStatus } from "@/lib/ai/cards";
import { api } from "@/lib/client/api";
import { Button } from "../ui";
import { IconAlert, IconCheck, IconX } from "../icons";

const STATUS_TEXT: Record<PendingStatus, string> = {
  pending: "Menunggu konfirmasi",
  executing: "Memproses…",
  executed: "Tersimpan",
  cancelled: "Dibatalkan",
  failed: "Gagal",
  expired: "Kedaluwarsa",
};

function ConfirmCard({ card, onDone }: { card: Extract<ChatCard, { kind: "confirm" }>; onDone: () => void }) {
  const expired = card.status === "pending" && new Date(card.expiresAt).getTime() < Date.now();
  const [status, setStatus] = useState<PendingStatus>(expired ? "expired" : (card.status ?? "pending"));
  const [message, setMessage] = useState<string | null>(card.resultMessage ?? null);
  const [busy, setBusy] = useState(false);

  async function decide(decision: "confirm" | "cancel") {
    setBusy(true);
    const r = await api<{ status: PendingStatus; ok: boolean; message: string }>(`/api/chat/actions/${card.pendingActionId}`, {
      body: { decision },
    });
    setBusy(false);
    if (r.ok) {
      setStatus(r.data.status);
      setMessage(r.data.message);
      onDone();
    } else setMessage(r.error.message);
  }

  const done = status !== "pending";
  const tone =
    status === "executed" ? "border-emerald-300 bg-emerald-50" : status === "failed" ? "border-rose-300 bg-rose-50" : done ? "border-slate-200 bg-slate-50" : "border-brand-500 bg-white";

  return (
    <div className={`rounded-2xl border-2 p-3 ${tone}`} aria-live="polite">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-bold">{card.title}</p>
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-white/70 px-2 py-0.5 text-xs font-semibold text-slate-700">
          {status === "executed" ? <IconCheck className="h-3.5 w-3.5" /> : status === "failed" || status === "cancelled" ? <IconX className="h-3.5 w-3.5" /> : null}
          {STATUS_TEXT[status]}
        </span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {card.lines.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate-500">{k}</dt>
            <dd className="font-medium text-slate-900">{v}</dd>
          </div>
        ))}
      </dl>
      {card.languageMismatch && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-2 text-sm text-amber-950" role="alert">
          <p className="flex items-center gap-1 font-semibold"><IconAlert className="h-4 w-4" /> Periksa jam</p>
          <p className="mt-1">{card.languageMismatch}</p>
        </div>
      )}
      {card.languageNotes && card.languageNotes.length > 0 && (
        <details className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-2 text-sm text-sky-950">
          <summary className="min-h-8 cursor-pointer font-semibold">Cara kalimat Anda dipahami</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{card.languageNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}
      {card.warnings.length > 0 && (
        <div className="mt-3 rounded-xl border border-rose-300 bg-rose-50 p-2 text-sm text-rose-950" role="alert">
          <p className="flex items-center gap-1 font-semibold"><IconAlert className="h-4 w-4" /> Peringatan dari profil Anda</p>
          <ul className="mt-1 list-disc pl-5">{card.warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
          <p className="mt-1 text-xs">Pemeriksaan berbasis aturan (demo), bukan pengganti saran dokter/apoteker.</p>
        </div>
      )}
      {!done && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button onClick={() => decide("confirm")} disabled={busy} variant={card.warnings.length ? "danger" : "primary"}>
            {card.warnings.length ? "Tetap konfirmasi" : "Konfirmasi"}
          </Button>
          <Button variant="secondary" onClick={() => decide("cancel")} disabled={busy}>Batal</Button>
        </div>
      )}
      {!done && <p className="mt-2 text-xs text-slate-500">Belum ada yang disimpan sampai Anda menekan Konfirmasi.</p>}
      {message && <p className={`mt-2 text-sm font-medium ${status === "failed" ? "text-rose-800" : "text-slate-700"}`}>{message}</p>}
    </div>
  );
}

export function ChatCardView({ card, onChange }: { card: ChatCard; onChange: () => void }) {
  switch (card.kind) {
    case "confirm":
      return <ConfirmCard card={card} onDone={onChange} />;
    case "profile_missing":
      return (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">
          <p className="flex items-center gap-1 font-semibold"><IconAlert className="h-4 w-4" /> Data profil belum lengkap</p>
          <p className="mt-1">Jawaban bisa bergantung pada: <strong>{card.fields.join(", ")}</strong>.</p>
          <Link href="/profil" className="mt-1 inline-flex min-h-11 items-center font-semibold text-amber-900 underline underline-offset-4">
            Lengkapi profil →
          </Link>
        </div>
      );
    case "clarify":
      return (
        <div className="rounded-2xl border border-sky-300 bg-sky-50 p-3 text-sm text-sky-950" role="status">
          <p className="font-semibold">Perlu klarifikasi waktu</p>
          <p className="mt-1">{card.question}</p>
          <p className="mt-2 flex flex-wrap gap-2">
            {card.options.map((o) => (
              <span key={o} className="rounded-full border border-sky-300 bg-white px-3 py-1 font-semibold">{o} WIB</span>
            ))}
          </p>
        </div>
      );
    case "emergency":
      return (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-50 p-3 text-rose-950" role="alert">
          <p className="flex items-center gap-1 text-lg font-bold"><IconAlert className="h-5 w-5" /> Kemungkinan kondisi darurat</p>
          <a href="tel:119" className="mt-2 flex min-h-12 items-center justify-center rounded-xl bg-rose-700 text-lg font-bold text-white">
            Telepon 119
          </a>
          {card.variant === "self_harm" && (
            <p className="mt-2 text-sm">Layanan kesehatan jiwa: 119 ext. 8</p>
          )}
        </div>
      );
    case "result":
      return (
        <p className={`rounded-xl p-2 text-sm font-medium ${card.ok ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-900"}`}>{card.message}</p>
      );
  }
}
