"use client";
import Link from "next/link";
import { Spinner } from "@/components/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatCard, ChatStreamEvent } from "@/lib/ai/cards";
import { api } from "@/lib/client/api";
import { PhotoPrescription } from "@/components/chat/PhotoPrescription";
import { ChatCardView } from "@/components/chat/ChatCards";
import { RichText } from "@/components/chat/RichText";
import { IconAlert, IconSend } from "@/components/icons";

interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
  cards: ChatCard[];
  streaming?: boolean;
}

const SAMPLE_PRESCRIPTION = "R/ Amoxicillin 500 mg No. XV\nS 3 dd 1 tab p.c. selama 5 hari\nR/ Paracetamol 500 mg No. X\nS 3 dd 1 tab p.r.n.\nR/ Cetirizine 10 mg No. V\nS 1 dd 1 tab h.s.";

const SUGGESTIONS = [
  "Jadwal obat hari ini apa?",
  "Ingatkan saya minum Metformin 500 mg jam 07:00 dan 19:00",
  SAMPLE_PRESCRIPTION,
  "Saya sudah minum obat",
  "Bagaimana kepatuhan saya 7 hari ini?",
];

export default function AssistantPage() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [mode, setMode] = useState<"llm" | "mock" | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Sending waits for the history: otherwise the history response could
  // overwrite a message sent while it was still loading.
  const [loaded, setLoaded] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    const r = await api<{ messages: Msg[]; mode: "llm" | "mock" }>("/api/chat");
    if (r.ok) {
      setMessages(r.data.messages);
      setMode(r.data.mode);
    } else {
      setError(r.error.message);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy || !loaded) return;
    setInput("");
    setError(null);
    setBusy(true);
    const tempId = `tmp-${Date.now()}`;
    setMessages((m) => [
      ...m,
      { id: `${tempId}-u`, role: "user", content: message, cards: [] },
      { id: tempId, role: "assistant", content: "", cards: [], streaming: true },
    ]);

    const update = (fn: (m: Msg) => Msg) => setMessages((all) => all.map((m) => (m.id === tempId ? fn(m) : m)));

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error?.message ?? "Gagal mengirim pesan.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as ChatStreamEvent;
          if (ev.type === "text") {
            setStatus(null);
            update((m) => ({ ...m, content: m.content + ev.delta }));
          } else if (ev.type === "card") update((m) => ({ ...m, cards: [...m.cards, ev.card] }));
          else if (ev.type === "status") setStatus(ev.message);
          else if (ev.type === "error") setError(ev.message);
          else if (ev.type === "done") update((m) => ({ ...m, id: ev.messageId, streaming: false }));
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengirim pesan.");
      setMessages((all) => all.filter((m) => m.id !== tempId || m.content));
    } finally {
      update((m) => ({ ...m, streaming: false }));
      setStatus(null);
      setBusy(false);
    }
  }

  async function clearChat() {
    if (!confirm("Hapus riwayat percakapan? Data obat dan catatan dosis tidak terhapus.")) return;
    await api("/api/chat", { method: "DELETE" });
    setMessages([]);
  }

  return (
    <div className="-mt-6 flex min-h-[calc(100dvh-5.5rem)] flex-col">
      {/* Persistent disclaimer */}
      <div className="sticky top-0 z-20 -mx-4 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950">
        <p className="flex items-start gap-2">
          <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Asisten bukan dokter</strong> dan tidak mendiagnosis. Keadaan darurat: hubungi <a href="tel:119" className="font-bold underline">119</a> atau ke IGD.
          </span>
        </p>
      </div>

      <div className="flex items-center justify-between pb-2 pt-4">
        <h1 className="text-2xl font-bold">Asisten</h1>
        <div className="flex items-center gap-2">
          {mode === "mock" && <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700">Mode demo</span>}
          <Link href="/asisten/cara-kerja" className="flex min-h-11 items-center px-1 text-sm font-semibold text-brand-700 underline-offset-2 hover:underline">Cara kerja</Link>
          <Link href="/bahasa" className="flex min-h-11 items-center px-1 text-sm font-semibold text-brand-700 underline-offset-2 hover:underline">Bahasa</Link>
          {messages.length > 0 && (
            <button onClick={clearChat} className="min-h-11 px-2 text-sm font-semibold text-slate-600 hover:text-slate-900">Hapus riwayat</button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 pb-4" aria-live="polite">
        {!loaded && <Spinner label="Memuat percakapan…" />}
        {loaded && messages.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="font-semibold">Halo! Saya bisa membantu mengatur pengingat dan mencatat dosis.</p>
            <p className="mt-1 text-sm text-slate-600">Setiap perubahan data akan ditampilkan sebagai kartu dan baru disimpan setelah Anda menekan Konfirmasi.</p>
            <div className="mt-3 flex flex-col gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)}
                  className="min-h-11 whitespace-pre-line rounded-xl border border-slate-200 px-3 py-2 text-left text-sm font-medium hover:border-brand-500 hover:bg-brand-50">
                  {s === SAMPLE_PRESCRIPTION ? `Contoh resep dokter:\n${s}` : s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-brand-700 px-4 py-2.5 text-white">{m.content}</p>
            </div>
          ) : (
            <div key={m.id} className="space-y-2">
              {m.cards.filter((c) => c.kind === "emergency").map((c, i) => <ChatCardView key={`e${i}`} card={c} onChange={loadHistory} />)}
              {(m.content || m.streaming) && (
                <div className={`max-w-[92%] rounded-2xl rounded-bl-md border border-slate-200 bg-white px-4 py-2.5 ${m.streaming ? "caret" : ""}`}>
                  <RichText text={m.content} />
                </div>
              )}
              {m.cards.filter((c) => c.kind !== "emergency").map((c, i) => <ChatCardView key={i} card={c} onChange={() => {}} />)}
            </div>
          ),
        )}
        {status && <p className="text-sm text-slate-500" role="status">{status}</p>}
        {error && <p className="rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-800" role="alert">{error}</p>}
        <div ref={endRef} className="scroll-mb-40" />
      </div>

      <form
        className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-4 flex gap-2 border-t border-slate-200 bg-slate-50/95 px-4 py-3 backdrop-blur"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <PhotoPrescription aiEnabled={mode === "llm"} disabled={busy || !loaded} onSend={send} />
        <label htmlFor="chat-input" className="sr-only">Tulis pesan</label>
        <textarea
          id="chat-input"
          rows={Math.min(6, Math.max(1, input.split("\n").length))}
          value={input}
          maxLength={2000}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          placeholder="Tulis pesan atau tempel resep…"
          className="min-h-11 flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
        />
        <button type="submit" disabled={busy || !loaded || !input.trim()} aria-label="Kirim"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white disabled:bg-slate-300">
          <IconSend className="h-5 w-5" />
        </button>
      </form>
    </div>
  );
}
