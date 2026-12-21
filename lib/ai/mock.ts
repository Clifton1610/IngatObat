/**
 * Scripted assistant used when OPENROUTER_API_KEY is not set.
 *
 * It parses a few Indonesian intents with simple rules and calls the SAME
 * tool executor as the real LLM, so confirmation cards, safety checks and
 * PendingActions behave identically. Useful for demos, reviewers without an
 * API key, and tests.
 */
import { executeTool, type ToolOutcome } from "./tools";
import { wibToday } from "../time";

export interface MockStep {
  tool?: { name: string; args: Record<string, unknown> };
  text: (outcome?: ToolOutcome) => string;
}

type ScheduleResult = { doses: { doseId: string; medication: string; time: string; status: string; quantity: string }[] };

const STATUS: Record<string, string> = {
  pending: "menunggu",
  snoozed: "ditunda",
  taken: "sudah diminum",
  skipped: "dilewati",
  missed: "terlewat",
};

/** Extract "HH:mm" times from text: "08:00", "8.30", "jam 8", "pukul 20". */
export function extractTimes(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g)) out.add(`${m[1].padStart(2, "0")}:${m[2]}`);
  for (const m of text.matchAll(/\b(?:jam|pukul)\s+([01]?\d|2[0-3])(?![:.\d])/g)) out.add(`${m[1].padStart(2, "0")}:00`);
  // "jam 8 dan 20" style lists
  for (const m of text.matchAll(/\b(?:dan|,)\s*([01]?\d|2[0-3])(?![:.\d])\b/g)) {
    if (/\b(?:jam|pukul)\b/.test(text)) out.add(`${m[1].padStart(2, "0")}:00`);
  }
  return Array.from(out).sort();
}

/** Extract a medication name + strength from "... minum Amlodipine 5 mg jam ...". */
export function extractMedication(text: string): { name?: string; strength?: string } {
  const strength = text.match(/(\d+(?:[.,]\d+)?)\s?(mg|mcg|g|ml|iu)\b/i);
  const nameMatch = text.match(/(?:minum|obat|pengingat(?:\s+obat)?)\s+([A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z][A-Za-z0-9-]*)?)/i);
  let name = nameMatch?.[1]?.trim();
  if (name) {
    name = name.replace(/\s+(jam|pukul|setiap|tiap|sehari|dan|mg|ml)$/i, "").trim();
    if (/^(jam|pukul|setiap|saya|obat)$/i.test(name)) name = undefined;
  }
  return {
    name: name ? name.charAt(0).toUpperCase() + name.slice(1) : undefined,
    strength: strength ? `${strength[1]} ${strength[2].toLowerCase()}` : undefined,
  };
}

function scheduleText(o?: ToolOutcome): string {
  const r = o?.result as ScheduleResult | undefined;
  if (!r?.doses?.length) return "Belum ada jadwal obat untuk hari ini. Anda bisa meminta saya menambahkan pengingat.";
  const lines = r.doses.map((d) => `• ${d.time} WIB: ${d.medication} (${d.quantity}), ${STATUS[d.status] ?? d.status}`);
  return `Jadwal obat Anda hari ini:\n${lines.join("\n")}`;
}

function confirmOrError(o: ToolOutcome | undefined, okText: string): string {
  const r = o?.result as { error?: string; status?: string; message?: string; safetyWarnings?: string[] } | undefined;
  if (r?.error) return `Maaf, belum bisa diproses: ${r.error}`;
  if (r?.status === "already_done") return r.message ?? "Sudah tercatat sebelumnya.";
  const warn = r?.safetyWarnings?.length ? `\n\n⚠️ ${r.safetyWarnings.join("\n⚠️ ")}` : "";
  return `${okText} Silakan periksa kartu di bawah, lalu tekan **Konfirmasi** untuk menyimpan.${warn}`;
}

/** Decide what to do with a message. Steps run in order; each may call one tool. */
export async function planMockTurn(userId: string, message: string, now = new Date()): Promise<MockStep[]> {
  const m = message.toLowerCase();

  // Create reminder
  if (/(ingatkan|tambah(kan)?|buat(kan)?|pasang)\b/.test(m) && /(obat|minum|pengingat)/.test(m)) {
    const times = extractTimes(m);
    const { name, strength } = extractMedication(message);
    if (!name || times.length === 0) {
      return [{
        text: () =>
          "Baik, saya bantu buat pengingat. Mohon sebutkan nama obat, jumlah per minum, dan jam minumnya (WIB). " +
          "Contoh: \"Ingatkan saya minum Amlodipine 5 mg 1 tablet jam 08:00\".",
      }];
    }
    const qty = m.match(/(\d+(?:[.,]\d+)?)\s*(tablet|kapsul|tab|kaplet|sendok|ml)\b/);
    return [{
      tool: {
        name: "create_reminder",
        args: {
          name,
          ...(strength ? { strength } : {}),
          quantityPerDose: qty ? Number(qty[1].replace(",", ".")) : 1,
          unit: qty ? (qty[2] === "tab" ? "tablet" : qty[2]) : "tablet",
          timesOfDay: times,
          startDate: wibToday(now),
          ...(/sesudah makan|setelah makan/.test(m) ? { instructions: "sesudah makan" } : /sebelum makan/.test(m) ? { instructions: "sebelum makan" } : {}),
        },
      },
      text: (o) => confirmOrError(o, `Saya siapkan pengingat ${name}${strength ? ` ${strength}` : ""} pukul ${times.join(", ")} WIB.`),
    }];
  }

  // Log dose (taken / snooze / skip)
  const wantsTake = /(sudah|udah|telah)\s+(saya\s+)?minum/.test(m);
  const wantsSnooze = /\b(tunda|snooze|nanti)\b/.test(m);
  const wantsSkip = /\b(lewati|skip|lewatkan)\b/.test(m);
  if (wantsTake || wantsSnooze || wantsSkip) {
    const schedule = await executeTool(userId, "get_today_schedule", {}, now);
    const doses = (schedule.result as ScheduleResult).doses.filter((d) => d.status === "pending" || d.status === "snoozed");
    const named = doses.find((d) => m.includes(d.medication.toLowerCase().split(" ")[0]));
    const nowHHmm = `${String((now.getUTCHours() + 7) % 24).padStart(2, "0")}:${String(now.getUTCMinutes()).padStart(2, "0")}`;
    const target = named ?? doses.filter((d) => d.time <= nowHHmm).at(-1) ?? doses[0];
    if (!target) return [{ text: () => "Tidak ada dosis yang perlu dicatat saat ini. Semua dosis hari ini sudah tercatat." }];
    const args = wantsTake
      ? { doseId: target.doseId, action: "taken" }
      : wantsSnooze
        ? { doseId: target.doseId, action: "snoozed", snoozeMinutes: /30/.test(m) ? 30 : 15 }
        : { doseId: target.doseId, action: "skipped", reason: "Dilewati melalui asisten" };
    const verb = wantsTake ? "mencatat sudah diminum" : wantsSnooze ? "menunda pengingat" : "melewati";
    return [{ tool: { name: "log_dose", args }, text: (o) => confirmOrError(o, `Saya akan ${verb} untuk ${target.medication} (${target.time} WIB).`) }];
  }

  if (/(jadwal|hari ini|obat apa|minum apa)/.test(m)) {
    return [{ tool: { name: "get_today_schedule", args: {} }, text: scheduleText }];
  }

  if (/(kepatuhan|patuh|ringkasan|statistik|streak|adherence)/.test(m)) {
    const days = /30|sebulan|bulan/.test(m) ? 30 : 7;
    return [{
      tool: { name: "get_adherence_summary", args: { days } },
      text: (o) => {
        const r = o?.result as { adherencePercent: number | null; taken: number; skipped: number; missed: number; streakDays: number };
        if (r.adherencePercent === null) return `Belum ada data kepatuhan untuk ${days} hari terakhir.`;
        return `Kepatuhan ${days} hari terakhir: **${r.adherencePercent}%** (diminum ${r.taken}, dilewati ${r.skipped}, terlewat ${r.missed}). Hari beruntun: ${r.streakDays}.`;
      },
    }];
  }

  if (/(profil|data saya|alergi saya|berat badan saya)/.test(m)) {
    return [{
      tool: { name: "get_patient_profile", args: {} },
      text: (o) => {
        const r = o?.result as { age: number | null; weightKg: number | null; allergies: string[]; intolerances: string[]; missingFields: string[] };
        const parts = [
          `Usia: ${r.age ?? "belum diisi"}`,
          `Berat: ${r.weightKg ? `${r.weightKg} kg` : "belum diisi"}`,
          `Alergi: ${r.allergies.join(", ") || "tidak ada yang dicatat"}`,
          `Intoleransi: ${r.intolerances.join(", ") || "tidak ada yang dicatat"}`,
        ];
        return `Data profil Anda:\n• ${parts.join("\n• ")}${r.missingFields.length ? `\n\nBelum diisi: ${r.missingFields.join(", ")}. Lengkapi di tab Profil.` : ""}`;
      },
    }];
  }

  if (/(boleh|aman|bahaya|efek samping|interaksi|dosis|hamil|menyusui|susu|alkohol)/.test(m)) {
    return [{
      tool: { name: "get_patient_profile", args: {} },
      text: () =>
        "Pertanyaan ini sebaiknya dijawab oleh apoteker atau dokter yang mengetahui kondisi Anda. " +
        "Saat ini asisten berjalan dalam **mode demo** (tanpa model AI), jadi saya tidak memberikan informasi obat. " +
        "Anda bisa membaca aturan pakai pada kemasan atau bertanya ke apoteker terdekat.",
    }];
  }

  return [{
    text: () =>
      "Halo! Saya bisa membantu:\n• \"Jadwal obat hari ini apa?\"\n• \"Ingatkan saya minum Metformin 500 mg jam 07:00 dan 19:00\"\n" +
      "• \"Saya sudah minum obat\"\n• \"Tunda 15 menit\"\n• \"Bagaimana kepatuhan saya 7 hari ini?\"\n\n" +
      "_(Mode demo: asisten berbasis aturan karena kunci API AI belum diatur.)_",
  }];
}
