import { prisma } from "@/lib/db";
import { handler, json, parseBody, requireUser } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { chatRequestSchema } from "@/lib/validation";
import type { ChatCard, ChatStreamEvent } from "@/lib/ai/cards";
import { runChatTurn } from "@/lib/ai/chat";
import { effectiveStatus } from "@/lib/ai/pending";
import { llmConfigFromEnv } from "@/lib/ai/openrouter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Chat history (latest 50 messages), with live status for confirmation cards. */
export const GET = handler(async () => {
  const user = await requireUser();
  const rows = await prisma.chatMessage.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 });
  const messages = rows.reverse().map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    cards: m.cards ? (JSON.parse(m.cards) as ChatCard[]) : [],
    createdAt: m.createdAt.toISOString(),
  }));

  const pendingIds = messages.flatMap((m) => m.cards).filter((c) => c.kind === "confirm").map((c) => c.pendingActionId);
  const actions = await prisma.pendingAction.findMany({ where: { id: { in: pendingIds }, userId: user.id } });
  const byId = new Map(actions.map((a) => [a.id, a]));
  for (const m of messages) {
    for (const c of m.cards) {
      if (c.kind !== "confirm") continue;
      const a = byId.get(c.pendingActionId);
      if (!a) continue;
      c.status = effectiveStatus(a.status, a.expiresAt);
      c.resultMessage = a.result ? (JSON.parse(a.result) as { message?: string }).message ?? null : null;
    }
  }
  return json({ messages, mode: llmConfigFromEnv() ? "llm" : "mock" });
});

const CHAT_DAILY_LIMIT = Math.max(1, Number(process.env.CHAT_DAILY_LIMIT) || 200);

// LLM replies stream for a while; allow up to 60 s on serverless hosts.
export const maxDuration = 60;

/** Send a message; the reply streams back as newline-delimited JSON events. */
export const POST = handler(async (req) => {
  const user = await requireUser();
  const limit = await rateLimit(`chat:${user.id}`, 20, 60_000);
  if (!limit.ok) {
    throw new AppError(429, "rate_limited", `Terlalu banyak pesan. Coba lagi dalam ${limit.retryAfterSec} detik.`);
  }
  // Daily cap protects the LLM budget on a public deployment (e.g. the shared demo account).
  const daily = await rateLimit(`chat-day:${user.id}`, CHAT_DAILY_LIMIT, 24 * 60 * 60_000);
  if (!daily.ok) {
    throw new AppError(429, "rate_limited", "Batas pesan harian tercapai. Coba lagi besok.");
  }
  const { message } = await parseBody(req, chatRequestSchema);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (e: ChatStreamEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        await runChatTurn(user.id, message, emit);
      } catch (err) {
        console.error("[chat] turn failed", err);
        emit({ type: "error", message: "Terjadi kesalahan saat memproses pesan." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
});

/** Clear chat history (does not touch medications or dose logs). */
export const DELETE = handler(async () => {
  const user = await requireUser();
  await prisma.chatMessage.deleteMany({ where: { userId: user.id } });
  await prisma.pendingAction.updateMany({ where: { userId: user.id, status: "pending" }, data: { status: "cancelled" } });
  return json({ ok: true });
});
