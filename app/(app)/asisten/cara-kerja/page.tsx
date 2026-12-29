import type { Metadata } from "next";
import Link from "next/link";
import { PROMPT_EXAMPLES, promptBudget } from "@/lib/ai/prompt-catalog";
import { contextMessage, SYSTEM_PROMPT } from "@/lib/ai/system-prompt";
import { toolDefinitions } from "@/lib/ai/tools";
import { VISION_PROMPT } from "@/lib/ai/photo";
import { Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Cara kerja asisten" };
// Reads the model settings from the server environment and the current WIB time.
export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("id-ID");

/**
 * Loads the real system prompt, tool list and context budget from the server
 * code, and runs each example through the deterministic layers live.
 * Shows model names only; the API key never leaves the server.
 */
export default function HowItWorksPage() {
  const now = new Date();
  const b = promptBudget(now);
  const tools = toolDefinitions();
  const pct = b.contextWindow ? ((b.totalMaxTokens / b.contextWindow) * 100).toFixed(1).replace(".", ",") : null;

  return (
    <div className="space-y-5 pb-8">
      <PageHeader title="Cara kerja asisten" subtitle="Prompt sistem, contoh masukan, masalah, dan keluaran" />
      <p className="text-sm text-slate-700">
        Halaman ini memuat langsung prompt dan aturan yang dipakai server, jadi selalu sama dengan yang dijalankan.{" "}
        <Link href="/asisten" className="font-semibold text-brand-700 underline">Kembali ke Asisten</Link>
      </p>

      <Card>
        <h2 className="text-lg font-bold">Model dan jendela konteks</h2>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-slate-500">Mode</dt>
          <dd className="font-medium">{b.mode === "llm" ? "Model AI (OpenRouter)" : "Mode demo (berbasis aturan, tanpa model AI)"}</dd>
          <dt className="text-slate-500">Model</dt>
          <dd className="font-medium break-all">{b.models.join(" → cadangan: ")}</dd>
          <dt className="text-slate-500">Model foto</dt>
          <dd className="font-medium break-all">{b.mode === "llm" ? b.visionModels[0] : "nonaktif (mode demo)"}</dd>
          <dt className="text-slate-500">Jendela konteks</dt>
          <dd className="font-medium">{b.contextWindow ? `${fmt(b.contextWindow)} token` : "lihat halaman model di OpenRouter"}</dd>
        </dl>
        <h3 className="mt-4 font-semibold">Yang dikirim ke model setiap giliran (perkiraan)</h3>
        <table className="mt-1 w-full text-sm">
          <tbody className="[&_td]:py-1">
            <tr><td>Prompt sistem</td><td className="text-right font-medium">~{fmt(b.systemPromptTokens)}</td></tr>
            <tr><td>Konteks tanggal & jam WIB</td><td className="text-right font-medium">~{fmt(b.contextMessageTokens)}</td></tr>
            <tr><td>Definisi {tools.length} tool</td><td className="text-right font-medium">~{fmt(b.toolDefinitionTokens)}</td></tr>
            <tr><td>Riwayat ({b.historyMessages} pesan terakhir, maks.)</td><td className="text-right font-medium">~{fmt(b.historyMaxTokens)}</td></tr>
            <tr className="border-t border-slate-200 font-bold"><td>Batas atas total</td><td className="text-right">~{fmt(b.totalMaxTokens)} token</td></tr>
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-600">
          {pct ? `Paling banyak ±${pct}% dari jendela model. ` : ""}
          Riwayat sengaja dibatasi: jadwal dan catatan dosis selalu dibaca ulang dari database lewat tool, bukan dari ingatan
          percakapan. Perkiraan memakai ±3,5 karakter per token.
        </p>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">Prompt sistem</h2>
        <p className="mt-1 text-sm text-slate-600">Dikirim di awal setiap percakapan, diikuti pesan konteks:</p>
        <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-100 p-3 text-xs text-slate-800">{contextMessage(now)}</pre>
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer content-center font-semibold text-brand-700">Tampilkan prompt sistem lengkap</summary>
          <pre className="mt-2 max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-xl bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{SYSTEM_PROMPT}</pre>
        </details>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">Prompt membaca foto resep</h2>
        <p className="mt-1 text-sm text-slate-600">
          Model hanya menyalin teks dari foto, tanpa tool. Anda memeriksa dan mengedit teksnya; bagian [?] harus dilengkapi
          sebelum dikirim. Foto tidak disimpan.
        </p>
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer content-center font-semibold text-brand-700">Tampilkan prompt foto</summary>
          <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{VISION_PROMPT}</pre>
        </details>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">Tool yang boleh dipakai model</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {tools.map((t) => (
            <li key={t.function.name}>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold">{t.function.name}</code>
              <span className="ml-1 text-slate-700">{t.function.description}</span>
            </li>
          ))}
        </ul>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Contoh: masukan → masalah → keluaran</h2>
        <p className="text-sm text-slate-600">Keluaran di bawah dihitung langsung oleh server saat halaman dibuka.</p>
        {PROMPT_EXAMPLES.map((e) => (
          <Card key={e.id}>
            <h3 className="font-bold">{e.title}</h3>
            <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Masukan</p>
            <pre className="mt-1 whitespace-pre-wrap rounded-xl bg-brand-50 p-2 text-sm text-brand-900">{e.input}</pre>
            <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Masalah</p>
            <p className="mt-1 text-sm text-slate-800">{e.problem}</p>
            <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Ditangani oleh</p>
            <p className="mt-1 text-sm text-slate-800">{e.handledBy}</p>
            <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Keluaran</p>
            <pre className="mt-1 whitespace-pre-wrap rounded-xl bg-slate-100 p-2 text-sm text-slate-900">{e.output()}</pre>
          </Card>
        ))}
      </section>
    </div>
  );
}
