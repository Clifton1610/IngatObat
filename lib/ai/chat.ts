/**
 * Chat turn orchestration.
 *
 * Order of operations for every user message:
 * 1. Deterministic red-flag check: emergencies get a fixed escalation reply
 *    without calling the LLM.
 * 2. If no API key: scripted mock assistant (same tools, same cards).
 * 3. Otherwise: LLM tool loop via OpenRouter (max 4 rounds), streaming text
 *    and emitting cards as tools run.
 */
import { prisma } from "../db";
import { detectRedFlag, redFlagResponse } from "../safety";
import { getProfile, PROFILE_FIELD_LABELS } from "../services/profile";
import type { ChatCard, ChatStreamEvent } from "./cards";
import { planMockTurn } from "./mock";
import { llmConfigFromEnv, streamChatCompletion, type ChatMessageParam } from "./openrouter";
import { contextMessage, SYSTEM_PROMPT } from "./system-prompt";
import { executeTool, toolDefinitions } from "./tools";

export const TURN_BUDGET_MS = 50_000;
import { HISTORY_LIMIT, MAX_TOOL_ROUNDS } from "./prompt-catalog";

type Emit = (e: ChatStreamEvent) => void;

/** Questions whose answer depends on patient data (used for missing-data warnings). */
const PROFILE_DEPENDENT = /(boleh|aman|dosis|hamil|menyusui|berat badan|usia|anak|alergi|efek samping|interaksi|bersamaan|campur)/i;

export async function runChatTurn(userId: string, message: string, emit: Emit, now = new Date()): Promise<void> {
  await prisma.chatMessage.create({ data: { userId, role: "user", content: message } });
  const cards: ChatCard[] = [];
  let text = "";
  const pushText = (t: string) => {
    text += t;
    emit({ type: "text", delta: t });
  };
  const pushCard = (c: ChatCard) => {
    // Avoid duplicate profile warnings in one reply.
    if (c.kind === "profile_missing" && cards.some((x) => x.kind === "profile_missing")) return;
    cards.push(c);
    emit({ type: "card", card: c });
  };

  // 1. Red flags: fixed response, no LLM involved.
  const redFlag = detectRedFlag(message);
  if (redFlag) {
    pushCard({ kind: "emergency", variant: redFlag });
    pushText(redFlagResponse(redFlag));
    const saved = await saveAssistant(userId, text, cards);
    emit({ type: "done", messageId: saved.id, mode: "rule" });
    return;
  }

  // Deterministic missing-data warning for profile-dependent questions.
  if (PROFILE_DEPENDENT.test(message)) {
    const profile = await getProfile(userId);
    if (profile.missingFields.length) {
      pushCard({ kind: "profile_missing", fields: profile.missingFields.map((f) => PROFILE_FIELD_LABELS[f] ?? f) });
    }
  }

  const config = llmConfigFromEnv();
  if (!config) {
    await runMock(userId, message, now, pushText, pushCard);
    const saved = await saveAssistant(userId, text, cards);
    emit({ type: "done", messageId: saved.id, mode: "mock" });
    return;
  }

  // 3. LLM tool loop.
  const history = await prisma.chatMessage.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
  });
  const messages: ChatMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "system", content: contextMessage(now) },
    ...history.reverse().map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
  ];
  const tools = toolDefinitions();
  // Whole-turn budget, below the 60 s serverless limit of /api/chat, so a slow
  // model still ends with a saved message instead of a cut-off stream.
  const deadline = AbortSignal.timeout(TURN_BUDGET_MS);

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      let roundText = "";
      const calls = new Map<number, { id: string; name: string; args: string }>();
      for await (const chunk of streamChatCompletion(config, {
        messages,
        tools,
        signal: deadline,
        onRetry: (i) => console.warn(`[llm] retry model=${i.model} attempt=${i.attempt}: ${i.error}`),
      })) {
        if (chunk.type === "text") {
          roundText += chunk.text;
          pushText(chunk.text);
        } else if (chunk.type === "tool_call") {
          const c = calls.get(chunk.index) ?? { id: "", name: "", args: "" };
          if (chunk.id) c.id = chunk.id;
          if (chunk.name) c.name += chunk.name;
          if (chunk.argsDelta) c.args += chunk.argsDelta;
          calls.set(chunk.index, c);
        }
      }
      if (calls.size === 0) break;

      const toolCalls = Array.from(calls.values()).map((c, i) => ({
        id: c.id || `call_${round}_${i}`,
        type: "function" as const,
        function: { name: c.name, arguments: c.args || "{}" },
      }));
      messages.push({ role: "assistant", content: roundText || null, tool_calls: toolCalls });
      if (roundText) pushText("\n\n");

      for (const call of toolCalls) {
        emit({ type: "status", message: statusLabel(call.function.name) });
        const outcome = await executeTool(userId, call.function.name, call.function.arguments, now);
        outcome.cards.forEach(pushCard);
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(outcome.result) });
      }
      if (round === MAX_TOOL_ROUNDS - 1) pushText("Maaf, permintaan ini terlalu rumit untuk diproses sekaligus. Coba sampaikan satu per satu.");
    }
  } catch (err) {
    console.error("[chat] LLM failed", err);
    if (!text.trim()) {
      pushText("Maaf, asisten AI sedang tidak dapat dihubungi. Silakan coba lagi beberapa saat lagi. Fitur pengingat tetap berjalan normal.");
    } else {
      pushText("\n\n_(Jawaban terputus karena gangguan koneksi.)_");
    }
  }

  const saved = await saveAssistant(userId, text.trim() || "(Tidak ada jawaban.)", cards);
  emit({ type: "done", messageId: saved.id, mode: "llm" });
}

async function runMock(
  userId: string,
  message: string,
  now: Date,
  pushText: (t: string) => void,
  pushCard: (c: ChatCard) => void,
) {
  for (const step of await planMockTurn(userId, message, now)) {
    const outcome = step.tool ? await executeTool(userId, step.tool.name, step.tool.args, now) : undefined;
    step.cards?.forEach(pushCard);
    outcome?.cards.forEach(pushCard);
    // Stream word by word so the UI behaves like a real model.
    const words = step.text(outcome).split(/(\s+)/);
    for (const w of words) {
      pushText(w);
      await new Promise((r) => setTimeout(r, 12));
    }
  }
}

function statusLabel(tool: string): string {
  return (
    {
      get_today_schedule: "Memeriksa jadwal hari ini…",
      get_adherence_summary: "Menghitung kepatuhan…",
      get_patient_profile: "Membaca profil…",
      interpret_schedule: "Memahami ungkapan waktu…",
      create_reminder: "Menyiapkan usulan pengingat…",
      import_prescription: "Membaca resep…",
      log_dose: "Menyiapkan pencatatan dosis…",
    }[tool] ?? "Memproses…"
  );
}

async function saveAssistant(userId: string, content: string, cards: ChatCard[]) {
  return prisma.chatMessage.create({
    data: { userId, role: "assistant", content, cards: cards.length ? JSON.stringify(cards) : null },
  });
}
