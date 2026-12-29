/**
 * Confirm / cancel assistant-proposed mutations.
 *
 * Security properties:
 * - The client sends only the PendingAction id; the stored, already-validated
 *   args are executed. Client-supplied arguments are never trusted.
 * - Ownership and expiry are checked in the same atomic claim.
 * - The claim moves status pending -> executing with a conditional update,
 *   so each action can be executed exactly once even under concurrent taps.
 */
import { prisma } from "../db";
import { AppError } from "../errors";
import type { DoseAction } from "../dose-rules";
import { checkMedicationSafety } from "../safety";
import { medicationCreateSchema } from "../validation";
import { applyDoseAction } from "../services/doses";
import { createMedication } from "../services/medications";
import { getProfile } from "../services/profile";
import type { PendingStatus } from "./cards";

export interface DecisionResult {
  status: PendingStatus;
  ok: boolean;
  message: string;
}

export async function cancelPendingAction(userId: string, id: string): Promise<DecisionResult> {
  const res = await prisma.pendingAction.updateMany({ where: { id, userId, status: "pending" }, data: { status: "cancelled" } });
  if (res.count === 0) return describeExisting(userId, id);
  await recordAssistantNote(userId, "Dibatalkan oleh pengguna. Tidak ada perubahan yang disimpan.");
  return { status: "cancelled", ok: true, message: "Dibatalkan. Tidak ada perubahan yang disimpan." };
}

export async function confirmPendingAction(userId: string, id: string, now = new Date()): Promise<DecisionResult> {
  const claim = await prisma.pendingAction.updateMany({
    where: { id, userId, status: "pending", expiresAt: { gt: now } },
    data: { status: "executing" },
  });
  if (claim.count === 0) return describeExisting(userId, id, now);

  const action = await prisma.pendingAction.findUniqueOrThrow({ where: { id } });
  try {
    const message = await execute(userId, action.tool, JSON.parse(action.args), JSON.parse(action.summary), now);
    await prisma.pendingAction.update({
      where: { id },
      data: { status: "executed", executedAt: now, result: JSON.stringify({ ok: true, message }) },
    });
    await recordAssistantNote(userId, `✅ ${message}`);
    return { status: "executed", ok: true, message };
  } catch (err) {
    const message = err instanceof AppError ? err.message : "Gagal menyimpan perubahan.";
    if (!(err instanceof AppError)) console.error("[pending] execution failed", err);
    await prisma.pendingAction.update({ where: { id }, data: { status: "failed", result: JSON.stringify({ ok: false, message }) } });
    await recordAssistantNote(userId, `❌ Tidak tersimpan: ${message}`);
    return { status: "failed", ok: false, message };
  }
}

async function execute(userId: string, tool: string, args: unknown, summary: { warnings?: unknown[] }, now: Date): Promise<string> {
  if (tool === "create_reminder") {
    const input = medicationCreateSchema.parse(args); // re-validate stored args defensively
    // The profile may have changed since the card was shown. If new warnings
    // appeared that the user has not seen, refuse instead of auto-accepting.
    const current = checkMedicationSafety(input, await getProfile(userId));
    if (current.length > (summary.warnings?.length ?? 0)) {
      throw new AppError(409, "safety_changed", "Profil berubah dan ada peringatan baru. Silakan minta asisten mengusulkan ulang.");
    }
    const { medication } = await createMedication(userId, { ...input, acknowledgeWarnings: true }, now);
    return `Pengingat ${medication.name} pukul ${medication.timesOfDay.join(", ")} WIB ditambahkan.`;
  }
  if (tool === "create_reminders_batch") {
    const items = (args as { items: unknown[] }).items.map((a) => medicationCreateSchema.parse(a));
    const profile = await getProfile(userId);
    const current = items.flatMap((i) => checkMedicationSafety(i, profile));
    if (current.length > (summary.warnings?.length ?? 0)) {
      throw new AppError(409, "safety_changed", "Profil berubah dan ada peringatan baru. Silakan minta asisten membaca ulang resepnya.");
    }
    // All or nothing: a prescription is never half-imported.
    const created = await prisma.$transaction(async (tx) => {
      const out = [];
      for (const input of items) out.push((await createMedication(userId, { ...input, acknowledgeWarnings: true }, now, tx)).medication);
      return out;
    });
    return `${created.length} pengingat harian ditambahkan: ${created.map((m) => `${m.name} (${m.timesOfDay.join(", ")})`).join("; ")}.`;
  }
  if (tool === "log_dose") {
    const { doseId, action } = args as { doseId: string; action: DoseAction };
    const r = await applyDoseAction(userId, doseId, action, "assistant", now);
    return `${r.dose.medicationName} (${r.dose.timeWib} WIB): ${r.message}`;
  }
  throw new AppError(400, "unknown_tool", "Jenis aksi tidak dikenal.");
}

async function describeExisting(userId: string, id: string, now = new Date()): Promise<DecisionResult> {
  const a = await prisma.pendingAction.findFirst({ where: { id, userId } });
  if (!a) throw new AppError(404, "not_found", "Usulan tidak ditemukan.");
  const result = a.result ? (JSON.parse(a.result) as { message?: string }) : null;
  if (a.status === "pending" && a.expiresAt <= now) {
    return { status: "expired", ok: false, message: "Usulan sudah kedaluwarsa (lebih dari 10 menit). Minta asisten mengusulkan ulang." };
  }
  const messages: Record<string, string> = {
    executed: "Usulan ini sudah dijalankan sebelumnya.",
    cancelled: "Usulan ini sudah dibatalkan.",
    executing: "Usulan sedang diproses.",
    failed: result?.message ?? "Usulan ini gagal dijalankan.",
  };
  return { status: a.status as PendingStatus, ok: a.status === "executed", message: messages[a.status] ?? "Status tidak dikenal." };
}

/** Store the outcome in chat history so the next LLM turn knows what happened. */
async function recordAssistantNote(userId: string, content: string) {
  await prisma.chatMessage.create({ data: { userId, role: "assistant", content } });
}

/** Effective status for display (pending past expiry shows as expired). */
export function effectiveStatus(status: string, expiresAt: Date, now = new Date()): PendingStatus {
  if (status === "pending" && expiresAt <= now) return "expired";
  return status as PendingStatus;
}
