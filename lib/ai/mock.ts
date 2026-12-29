/**
 * Scripted assistant used when OPENROUTER_API_KEY is not set.
 *
 * It parses a few Indonesian intents with simple rules and calls the SAME
 * tool executor as the real LLM, so confirmation cards, safety checks and
 * PendingActions behave identically. Useful for demos, reviewers without an
 * API key, and tests.
 */
import { executeTool, type ToolOutcome } from "./tools";
import type { ChatCard } from "./cards";
import { wibToday } from "../time";
import { interpret, normalizeIndonesian, phoneticKey } from "../language";
import { looksLikePrescription } from "../language/prescription";

export interface MockStep {
  tool?: { name: string; args: Record<string, unknown> };
  text: (outcome?: ToolOutcome) => string;
  cards?: ChatCard[];
}

type ScheduleResult = { doses: { doseId: string; medication: string; time: string; status: string; quantity: string }[] };

const STATUS: Record<string, string> = {
  pending: "menunggu",
  snoozed: "ditunda",
  taken: "sudah diminum",
  skipped: "dilewati",
  missed: "terlewat",
};

/** Reminder times from free text, via the Indonesian language layer. */
export function extractTimes(text: string): string[] {
  return interpret(text).schedule.times;
}

/** Extract a medication name + strength from "... minum Amlodipine 5 mg jam ...". */
export function extractMedication(text: string): { name?: string; strength?: string } {
  const strength = text.match(/(\d+(?:[.,]\d+)?)\s?(mg|mcg|g|ml|iu)\b/i);
  const nameMatch = text.match(/(?:minum|obat|pengingat(?:\s+obat)?)\s+([A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z][A-Za-z0-9-]*)?)/i);
  let name = nameMatch?.[1]?.trim();
  if (name) {
    name = name.replace(/\s+(jam|pukul|setiap|tiap|sehari|dan|mg|ml|sesudah|sebelum|setelah|habis|pagi|siang|sore|malam|tablet|kapsul)$/i, "").trim();
    if (/^(jam|pukul|setiap|tiap|saya|obat|sesudah|sebelum|setelah|habis)$/i.test(name)) name = undefined;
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
  // Normalize informal Indonesian first: "udh minum", "abis magrib", "jam 8 mlm".
  const m = normalizeIndonesian(message).text;

  // A pasted prescription or list of several medicines: one batch proposal.
  if (looksLikePrescription(message)) {
    return [{
      tool: { name: "import_prescription", args: { text: message } },
      text: (o) => {
        const r = o?.result as { status?: string; error?: string; scheduled?: { name: string }[]; notScheduled?: { name: string; reason: string }[]; safetyWarnings?: string[] } | undefined;
        if (r?.error) return `Maaf, resep belum bisa diproses: ${r.error}`;
        const skipped = r?.notScheduled?.length ? `\n\nTidak dijadwalkan:\n${r.notScheduled.map((n) => `• ${n.name}: ${n.reason}`).join("\n")}` : "";
        if (r?.status === "nothing_to_schedule") {
          return `Saya membaca resep Anda, tetapi belum ada obat yang bisa dijadwalkan.${skipped}\n\nTulis satu obat per baris dengan aturan pakainya, mis. "Amlodipin 5 mg 1x1 pagi".`;
        }
        const names = r?.scheduled?.map((s) => s.name).join(", ") ?? "";
        const warn = r?.safetyWarnings?.length ? `\n\n⚠️ ${r.safetyWarnings.join("\n⚠️ ")}` : "";
        return `Saya membaca resep Anda dan menyiapkan pengingat harian untuk ${r?.scheduled?.length ?? 0} obat: ${names}.${skipped}\n\nSilakan periksa kartu di bawah, lalu tekan **Konfirmasi** untuk menyimpan semuanya sekaligus. Jam bisa diubah nanti di halaman Obat.${warn}`;
      },
    }];
  }

  // Create reminder
  if (/\b(ingatkan|ingetin|tambah(kan)?|buat(kan)?|pasang|jadwalkan)\b/.test(m) && /(obat|minum|pengingat|tablet|kapsul|\bdd\b|\dx\s*\d|kali sehari)/.test(m)) {
    const r = interpret(message);
    const nameGuess = extractMedication(m);
    const name = r.drugs[0] ? capitalize(r.drugs[0].matched) : nameGuess.name;
    const strength = nameGuess.strength;

    if (!name && r.layTerms.length) return [{ text: () => r.layTerms[0].question }];
    if (r.time.ambiguities.length) {
      const a = r.time.ambiguities[0];
      return [{
        cards: r.time.ambiguities.map((x) => ({ kind: "clarify" as const, question: x.question, options: x.options })),
        text: () => `Sebelum saya buatkan pengingat${name ? ` ${name}` : ""}, satu pertanyaan: ${a.question} Silakan kirim ulang dengan jam yang jelas.`,
      }];
    }
    if (r.dosage.asNeeded) {
      return [{ text: () => `"${r.dosage.glossary.find((g) => g.meaning.startsWith("bila perlu"))?.token ?? "bila perlu"}" berarti obat diminum hanya saat dibutuhkan, jadi tidak saya jadwalkan sebagai pengingat rutin. Ikuti petunjuk dokter untuk batas penggunaannya.` }];
    }
    const times = r.schedule.times;
    if (!name || times.length === 0) {
      return [{
        text: () =>
          "Baik, saya bantu buat pengingat. Mohon sebutkan nama obat, jumlah per minum, dan jam minumnya (WIB). " +
          "Contoh: \"Ingatkan saya minum Amlodipine 5 mg 1 tablet jam 7 pagi\" atau \"Ingatkan minum amoxicillin 3x1 sesudah makan\".",
      }];
    }
    const meal = r.dosage.mealRelation ? { before: "sebelum makan", after: "sesudah makan", with: "saat makan" }[r.dosage.mealRelation] : null;
    const understood = r.time.times.length
      ? r.time.times.map((t) => `"${t.source}" → ${t.time}${t.approximate ? " (perkiraan)" : ""}`).join(", ")
      : r.dosage.plain
        ? `"${r.dosage.plain}" → ${times.join(", ")} (jam yang disarankan)`
        : "";
    return [{
      tool: {
        name: "create_reminder",
        args: {
          name,
          ...(strength ? { strength } : {}),
          quantityPerDose: r.dosage.quantity ?? 1,
          unit: r.dosage.unit ?? "tablet",
          timesOfDay: times,
          startDate: wibToday(now),
          ...(meal ? { instructions: meal } : {}),
          sourceText: message.slice(0, 300),
        },
      },
      text: (o) =>
        confirmOrError(o, `Saya siapkan pengingat ${name}${strength ? ` ${strength}` : ""} pukul ${times.join(", ")} WIB.`) +
        (understood ? `\n\n_Saya memahami: ${understood}._` : ""),
    }];
  }

  // Log dose (taken / snooze / skip). Works on normalized text: "udh minum" -> "sudah minum".
  const wantsTake = /\b(sudah|telah)\s+(saya\s+)?minum\b/.test(m) && !/\b(belum|tidak)\s+minum\b/.test(m);
  const wantsSnooze = /\b(tunda|snooze|nanti)\b/.test(m);
  const wantsSkip = /\b(lewati|skip|lewatkan)\b/.test(m);
  if (wantsTake || wantsSnooze || wantsSkip) {
    const schedule = await executeTool(userId, "get_today_schedule", {}, now);
    const doses = (schedule.result as ScheduleResult).doses.filter((d) => d.status === "pending" || d.status === "snoozed");
    // Match medication names across spellings ("amoxicillin" vs "Amoksisilin").
    const mentioned = interpret(message).drugs.map((d) => phoneticKey(d.canonical));
    const named = doses.find((d) => {
      const key = phoneticKey(d.medication.split(" ")[0]);
      return mentioned.includes(key) || m.includes(d.medication.toLowerCase().split(" ")[0]);
    });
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
      "Halo! Saya bisa membantu, juga dengan bahasa sehari-hari:\n• \"Jadwal obat hari ini apa?\"\n• \"Ingatkan minum Metformin 500 mg setengah 8 pagi dan abis magrib\"\n" +
      "• \"Ingatkan minum amoxicillin 3 dd 1 tab p.c.\"\n• Tempel resep dokter, mis. \"R/ Amoxicillin 500 mg No. XV S 3 dd 1 tab p.c.\"\n• \"udh minum obat\"\n• \"Tunda 15 menit\"\n• \"Bagaimana kepatuhan saya 7 hari ini?\"\n\n" +
      "_(Mode demo: asisten berbasis aturan karena kunci API AI belum diatur.)_",
  }];
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
