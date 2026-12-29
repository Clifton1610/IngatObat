/**
 * Assistant tool definitions and executor.
 *
 * - Read-only tools return data straight from the database.
 * - Mutation tools (create_reminder, log_dose) NEVER write medications or
 *   doses. They validate arguments, run deterministic checks, and store a
 *   PendingAction that the user must confirm in the UI.
 * - Tool results sent back to the LLM contain only the fields it needs
 *   (data minimization: no name, email, or IDs of other records).
 */
import { z } from "zod";
import { prisma } from "../db";
import { AppError } from "../errors";
import type { DoseAction } from "../dose-rules";
import { checkMedicationSafety, type SafetyWarning } from "../safety";
import { formatWibLongDate, TIME_RE, DATE_RE, wibToday } from "../time";
import { medicationCreateSchema } from "../validation";
import { getAdherenceSummary } from "../services/adherence";
import { getDosesForDate, previewDoseAction } from "../services/doses";
import { getProfile, PROFILE_FIELD_LABELS } from "../services/profile";
import type { ChatCard } from "./cards";
import { interpret } from "../language";
import { parsePrescription } from "../language/prescription";
import { addDays } from "../time";
import type { PendingTool } from "./cards";

export const PENDING_ACTION_TTL_MINUTES = 10;

// ---------- Argument schemas (transform-free so they convert to JSON Schema) ----------

export const toolArgSchemas = {
  get_today_schedule: z.object({}).strict(),
  get_adherence_summary: z
    .object({ days: z.union([z.literal(7), z.literal(30)]).describe("Rentang hari: 7 atau 30") })
    .strict(),
  get_patient_profile: z.object({}).strict(),
  interpret_schedule: z
    .object({
      text: z.string().min(1).max(300).describe("Teks asli pengguna tentang jam minum atau aturan pakai, mis. 'setengah 9 pagi dan habis maghrib' atau '3 dd 1 tab p.c.'"),
    })
    .strict(),
  create_reminder: z
    .object({
      name: z.string().min(1).max(100).describe("Nama obat, mis. 'Amlodipine'"),
      strength: z.string().max(50).optional().describe("Kekuatan, mis. '5 mg'"),
      form: z.string().max(30).optional().describe("Bentuk: tablet, kapsul, sirup, dll."),
      quantityPerDose: z.number().positive().max(100).describe("Jumlah per sekali minum, mis. 1"),
      unit: z.string().max(20).optional().describe("Satuan, mis. 'tablet' atau 'ml'"),
      timesOfDay: z
        .array(z.string().regex(TIME_RE))
        .min(1)
        .max(8)
        .describe("Jam minum setiap hari dalam WIB, format HH:mm, mis. ['08:00','20:00']"),
      startDate: z.string().regex(DATE_RE).optional().describe("Tanggal mulai YYYY-MM-DD (WIB). Default: hari ini"),
      endDate: z.string().regex(DATE_RE).optional().describe("Tanggal selesai YYYY-MM-DD (WIB), opsional"),
      instructions: z.string().max(300).optional().describe("Aturan pakai, mis. 'sesudah makan'"),
      notes: z.string().max(300).optional(),
      stock: z.number().min(0).max(100000).optional().describe("Jumlah stok saat ini, opsional"),
      sourceText: z
        .string()
        .max(300)
        .optional()
        .describe("Kalimat asli pengguna yang menyebut jam/aturan pakai. Server memeriksa ulang jam dari teks ini."),
    })
    .strict(),
  import_prescription: z
    .object({
      text: z
        .string()
        .min(1)
        .max(2000)
        .describe("Teks resep/daftar obat PERSIS seperti yang ditulis pengguna (semua baris, termasuk R/ dan S ...). Jangan diringkas atau diubah."),
    })
    .strict(),
  log_dose: z
    .object({
      doseId: z.string().min(1).max(64).describe("doseId dari get_today_schedule"),
      action: z.enum(["taken", "snoozed", "skipped"]),
      snoozeMinutes: z.union([z.literal(15), z.literal(30)]).optional().describe("Wajib jika action = snoozed"),
      reason: z.string().min(1).max(200).optional().describe("Wajib jika action = skipped"),
    })
    .strict()
    .refine((a) => a.action !== "snoozed" || a.snoozeMinutes !== undefined, {
      message: "snoozeMinutes wajib untuk action snoozed",
      path: ["snoozeMinutes"],
    })
    .refine((a) => a.action !== "skipped" || Boolean(a.reason), {
      message: "reason wajib untuk action skipped",
      path: ["reason"],
    }),
} as const;

export type ToolName = keyof typeof toolArgSchemas;
export const MUTATION_TOOLS: ToolName[] = ["create_reminder", "import_prescription", "log_dose"];

const DESCRIPTIONS: Record<ToolName, string> = {
  get_today_schedule: "Ambil jadwal dosis hari ini (WIB) beserta status dan doseId. Read-only.",
  get_adherence_summary: "Ambil ringkasan kepatuhan (persentase, streak, dosis terlewat) 7 atau 30 hari. Read-only.",
  interpret_schedule:
    "Pahami ungkapan waktu dan aturan pakai berbahasa Indonesia secara deterministik (mis. 'setengah 9' = 08:30, 'habis maghrib', '3x1 sesudah makan', singkatan resep Latin 'p.c.', 'h.s.'). Gunakan SEBELUM create_reminder bila pengguna tidak menulis jam HH:mm yang jelas. Read-only.",
  get_patient_profile:
    "Ambil profil pasien (usia, jenis kelamin, berat, alergi, intoleransi, status hamil/menyusui) dan daftar field yang belum diisi. Read-only.",
  create_reminder:
    "USULKAN pengingat obat baru. Tidak langsung tersimpan: pengguna harus menekan Konfirmasi pada kartu yang muncul.",
  import_prescription:
    "USULKAN pengingat harian untuk SEMUA obat dalam resep dokter atau daftar obat yang ditempel pengguna (mis. 'R/ Amoxicillin 500 mg No. XV / S 3 dd 1 tab p.c.'). Server membaca resep secara deterministik (nama, kekuatan, aturan pakai, jumlah, lama pemakaian) dan menampilkan satu kartu konfirmasi. Obat 'bila perlu' tidak dijadwalkan. Tidak langsung tersimpan.",
  log_dose:
    "USULKAN pencatatan dosis (diminum/ditunda/dilewati). Tidak langsung tersimpan: pengguna harus menekan Konfirmasi.",
};

/** OpenAI-compatible tool definitions generated from the Zod schemas. */
export function toolDefinitions() {
  return (Object.keys(toolArgSchemas) as ToolName[]).map((name) => {
    const { $schema: _ignored, ...parameters } = z.toJSONSchema(toolArgSchemas[name], { io: "input" }) as Record<string, unknown>;
    return { type: "function" as const, function: { name, description: DESCRIPTIONS[name], parameters } };
  });
}

// ---------- Executor ----------

export interface ToolOutcome {
  /** JSON-serializable result returned to the LLM. */
  result: unknown;
  /** Cards to render in the chat. */
  cards: ChatCard[];
}

export function parseToolArgs(name: string, raw: unknown): { ok: true; name: ToolName; args: unknown } | { ok: false; error: string } {
  if (!(name in toolArgSchemas)) return { ok: false, error: `Tool tidak dikenal: ${name}` };
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = raw.trim() === "" ? {} : JSON.parse(raw);
    } catch {
      return { ok: false, error: "Argumen tool bukan JSON yang valid." };
    }
  }
  const parsed = toolArgSchemas[name as ToolName].safeParse(value);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".") || "args"}: ${i.message}`).join("; ") };
  }
  return { ok: true, name: name as ToolName, args: parsed.data };
}

export async function executeTool(userId: string, name: string, rawArgs: unknown, now = new Date()): Promise<ToolOutcome> {
  const parsed = parseToolArgs(name, rawArgs);
  if (!parsed.ok) return { result: { error: parsed.error }, cards: [] };

  try {
    switch (parsed.name) {
      case "get_today_schedule":
        return await getTodaySchedule(userId, now);
      case "get_adherence_summary":
        return await adherenceSummary(userId, (parsed.args as { days: 7 | 30 }).days, now);
      case "get_patient_profile":
        return await patientProfile(userId);
      case "interpret_schedule":
        return interpretSchedule((parsed.args as { text: string }).text);
      case "create_reminder":
        return await proposeCreateReminder(userId, parsed.args as z.infer<typeof toolArgSchemas.create_reminder>, now);
      case "import_prescription":
        return await proposeImportPrescription(userId, (parsed.args as { text: string }).text, now);
      case "log_dose":
        return await proposeLogDose(userId, parsed.args as z.infer<typeof toolArgSchemas.log_dose>, now);
    }
  } catch (err) {
    if (err instanceof AppError) return { result: { error: err.message }, cards: [] };
    throw err;
  }
}

async function getTodaySchedule(userId: string, now: Date): Promise<ToolOutcome> {
  const date = wibToday(now);
  const doses = await getDosesForDate(userId, date, now);
  return {
    result: {
      date,
      dateLabel: formatWibLongDate(date),
      timeZone: "WIB (UTC+7)",
      doses: doses.map((d) => ({
        doseId: d.id,
        medication: d.medicationName,
        strength: d.strength,
        time: d.timeWib,
        quantity: `${d.quantityPerDose} ${d.unit}`,
        instructions: d.instructions,
        status: d.status,
        snoozeCount: d.snoozeCount,
      })),
    },
    cards: [],
  };
}

async function adherenceSummary(userId: string, days: 7 | 30, now: Date): Promise<ToolOutcome> {
  const s = await getAdherenceSummary(userId, days, now);
  return {
    result: {
      rangeDays: days,
      from: s.from,
      to: s.to,
      adherencePercent: s.overall.percent,
      taken: s.overall.taken,
      skipped: s.overall.skipped,
      missed: s.overall.missed,
      streakDays: s.streakDays,
      perMedication: s.perMedication.map((m) => ({ name: m.name, adherencePercent: m.counts.percent })),
      recentMissed: s.missed.slice(0, 5).map((m) => ({ medication: m.medicationName, date: m.date, time: m.time, status: m.status })),
      formula: "diminum / (diminum + dilewati + terlewat); dosis belum waktunya tidak dihitung",
    },
    cards: [],
  };
}

function interpretSchedule(text: string): ToolOutcome {
  const r = interpret(text);
  return {
    result: {
      normalized: r.normalized,
      times: r.time.times.map((t) => ({ time: t.time, from: t.source, approximate: t.approximate, explanation: t.explanation })),
      ambiguities: r.time.ambiguities.map((a) => ({ from: a.source, options: a.options, askUser: a.question })),
      dosage: {
        frequencyPerDay: r.dosage.frequencyPerDay,
        quantity: r.dosage.quantity,
        unit: r.dosage.unit,
        mealRelation: r.dosage.mealRelation,
        asNeeded: r.dosage.asNeeded,
        plainIndonesian: r.dosage.plain,
        abbreviations: r.dosage.glossary.map((g) => `${g.token} = ${g.meaning}`),
      },
      suggestedTimesOfDay: r.schedule.times,
      scheduleSource: r.schedule.source,
      instruction: r.schedule.needsClarification
        ? "Ada waktu yang ambigu: tanyakan dulu kepada pengguna sebelum membuat pengingat."
        : r.dosage.asNeeded
          ? "Obat 'bila perlu' tidak dijadwalkan; jelaskan ke pengguna."
          : "Gunakan suggestedTimesOfDay sebagai timesOfDay dan kirim teks asli sebagai sourceText.",
    },
    cards: r.time.ambiguities.map((a) => ({ kind: "clarify" as const, question: a.question, options: a.options })),
  };
}

async function patientProfile(userId: string): Promise<ToolOutcome> {
  const p = await getProfile(userId);
  const missingLabels = p.missingFields.map((f) => PROFILE_FIELD_LABELS[f] ?? f);
  return {
    result: {
      age: p.age,
      sex: p.sex,
      weightKg: p.weightKg,
      allergies: p.allergies,
      intolerances: p.intolerances,
      pregnancyStatus: p.pregnancyStatus,
      missingFields: missingLabels,
      note: missingLabels.length
        ? "Beberapa data belum diisi. Sebutkan ini kepada pengguna jika jawaban bergantung padanya."
        : "Profil lengkap.",
    },
    cards: missingLabels.length ? [{ kind: "profile_missing", fields: missingLabels }] : [],
  };
}

async function createPendingAction(
  userId: string,
  tool: PendingTool,
  args: unknown,
  card: { title: string; lines: [string, string][]; warnings: SafetyWarning[]; languageNotes?: string[]; languageMismatch?: string | null },
  now: Date,
) {
  const expiresAt = new Date(now.getTime() + PENDING_ACTION_TTL_MINUTES * 60_000);
  const pending = await prisma.pendingAction.create({
    data: { userId, tool, args: JSON.stringify(args), summary: JSON.stringify(card), expiresAt },
  });
  const confirmCard: ChatCard = {
    kind: "confirm",
    pendingActionId: pending.id,
    tool,
    title: card.title,
    lines: card.lines,
    warnings: card.warnings,
    languageNotes: card.languageNotes?.length ? card.languageNotes : undefined,
    languageMismatch: card.languageMismatch ?? null,
    expiresAt: expiresAt.toISOString(),
    status: "pending",
  };
  return { pending, confirmCard };
}

async function proposeCreateReminder(
  userId: string,
  args: z.infer<typeof toolArgSchemas.create_reminder>,
  now: Date,
): Promise<ToolOutcome> {
  // Full validation with the same schema the REST API uses.
  const full = medicationCreateSchema.safeParse({
    ...args,
    unit: args.unit ?? args.form ?? "tablet",
    startDate: args.startDate ?? wibToday(now),
    endDate: args.endDate ?? null,
    stock: args.stock ?? null,
  });
  if (!full.success) {
    return { result: { error: full.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, cards: [] };
  }
  const input = full.data;
  if (input.startDate < wibToday(now)) {
    return { result: { error: "startDate tidak boleh di masa lalu." }, cards: [] };
  }

  // Deterministic safety rule: the LLM does not decide this.
  const profile = await getProfile(userId);
  const warnings = checkMedicationSafety(input, profile);

  const lines: [string, string][] = [
    ["Obat", [input.name, input.strength].filter(Boolean).join(" ")],
    ["Dosis", `${input.quantityPerDose} ${input.unit}`],
    ["Jam (WIB)", input.timesOfDay.join(", ")],
    ["Mulai", formatWibLongDate(input.startDate)],
    ["Selesai", input.endDate ? formatWibLongDate(input.endDate) : "Tidak ditentukan"],
  ];
  if (input.instructions) lines.push(["Aturan pakai", input.instructions]);
  if (input.notes) lines.push(["Catatan", input.notes]);
  if (input.stock !== null) lines.push(["Stok", `${input.stock} ${input.unit}`]);

  // Language cross-check: re-read the user's own words deterministically and
  // compare with the times the assistant proposed (catches e.g. an LLM reading
  // "setengah 9" as 09:30).
  const languageNotes: string[] = [];
  let languageMismatch: string | null = null;
  if (args.sourceText) {
    const r = interpret(args.sourceText);
    for (const t of r.time.times) languageNotes.push(`"${t.source}" → ${t.time}${t.approximate ? " (perkiraan)" : ""}: ${t.explanation}`);
    if (r.dosage.plain && r.dosage.glossary.length) languageNotes.push(`Aturan pakai: ${r.dosage.plain}`);
    for (const g of r.dosage.glossary) if (g.origin) languageNotes.push(`${g.token} = ${g.meaning} (${g.origin})`);
    if (r.schedule.times.length) {
      const expected = [...r.schedule.times].sort().join(", ");
      const proposed = input.timesOfDay.join(", ");
      if (expected !== proposed) {
        languageMismatch = `Teks Anda dibaca sebagai ${expected} WIB, tetapi usulan berisi ${proposed} WIB. Periksa jamnya sebelum konfirmasi.`;
      }
    }
    for (const a of r.time.ambiguities) languageNotes.push(`Ambigu: ${a.question}`);
  }

  const { acknowledgeWarnings: _a, sourceText: _s, ...storedArgs } = { ...input, sourceText: args.sourceText };
  const { pending, confirmCard } = await createPendingAction(
    userId,
    "create_reminder",
    storedArgs,
    { title: "Tambah pengingat obat", lines, warnings, languageNotes, languageMismatch },
    now,
  );

  return {
    result: {
      status: "awaiting_user_confirmation",
      pendingActionId: pending.id,
      message: "Kartu konfirmasi ditampilkan. Belum tersimpan sampai pengguna menekan Konfirmasi.",
      safetyWarnings: warnings.map((w) => w.message),
      ...(languageMismatch ? { timeMismatchWarning: languageMismatch } : {}),
    },
    cards: [confirmCard],
  };
}

/** Prescription -> one confirmation card that creates every daily reminder at once. */
async function proposeImportPrescription(userId: string, text: string, now: Date): Promise<ToolOutcome> {
  const reading = parsePrescription(text);
  const today = wibToday(now);
  const profile = await getProfile(userId);

  const ready: z.infer<typeof medicationCreateSchema>[] = [];
  const lines: [string, string][] = [];
  const notes: string[] = [];
  const warnings: SafetyWarning[] = [];
  const notScheduled: { name: string; reason: string }[] = [];

  for (const item of reading.items) {
    const label = [item.name ?? "(nama tidak terbaca)", item.strength].filter(Boolean).join(" ");
    if (item.status !== "ready") {
      notScheduled.push({ name: label, reason: item.problems[0] ?? "Belum lengkap" });
      continue;
    }
    const parsed = medicationCreateSchema.safeParse({
      name: item.name,
      strength: item.strength,
      quantityPerDose: item.quantityPerDose,
      unit: item.unit,
      timesOfDay: item.times,
      startDate: today,
      endDate: item.durationDays ? addDays(today, item.durationDays - 1) : null,
      instructions: item.instructions,
      notes: "Dari resep (dibaca otomatis)",
      stock: item.dispensed,
    });
    if (!parsed.success) {
      notScheduled.push({ name: label, reason: parsed.error.issues[0]?.message ?? "Data tidak valid" });
      continue;
    }
    ready.push(parsed.data);
    for (const w of checkMedicationSafety(parsed.data, profile)) warnings.push({ ...w, message: `${item.name}: ${w.message}` });
    const end = parsed.data.endDate ? ` · s.d. ${formatWibLongDate(parsed.data.endDate)}` : "";
    lines.push([`${ready.length}. ${label}`, `${parsed.data.quantityPerDose} ${parsed.data.unit} · ${parsed.data.timesOfDay.join(", ")} WIB${end}`]);
    for (const g of item.glossary) notes.push(`${item.name}: ${g.token} = ${g.meaning}${g.origin ? ` (${g.origin})` : ""}`);
    for (const p of item.problems) notes.push(`${item.name}: ${p}`);
  }
  for (const n of notScheduled) lines.push(["Tidak dijadwalkan", `${n.name}: ${n.reason}`]);

  const questions = reading.items.flatMap((i) => i.questions);
  if (ready.length === 0) {
    return {
      result: {
        status: "nothing_to_schedule",
        itemsFound: reading.items.length,
        notScheduled,
        instruction: reading.items.length
          ? "Tidak ada obat yang bisa dijadwalkan. Sampaikan alasannya dan tanyakan informasi yang kurang."
          : "Teks ini tidak terbaca sebagai resep. Minta pengguna menulis satu obat per baris, mis. 'Amlodipin 5 mg 1x1 pagi'.",
      },
      cards: questions.map((q) => ({ kind: "clarify" as const, question: q.question, options: q.options })),
    };
  }

  const { pending, confirmCard } = await createPendingAction(
    userId,
    "create_reminders_batch",
    { items: ready },
    { title: `Pengingat harian dari resep (${ready.length} obat)`, lines, warnings, languageNotes: notes },
    now,
  );
  return {
    result: {
      status: "awaiting_user_confirmation",
      pendingActionId: pending.id,
      message: "Kartu konfirmasi ditampilkan. Belum tersimpan sampai pengguna menekan Konfirmasi.",
      scheduled: ready.map((r) => ({ name: r.name, strength: r.strength, timesOfDay: r.timesOfDay, endDate: r.endDate })),
      notScheduled,
      safetyWarnings: warnings.map((w) => w.message),
    },
    cards: [confirmCard, ...questions.map((q) => ({ kind: "clarify" as const, question: q.question, options: q.options }))],
  };
}

const ACTION_LABEL = { taken: "Tandai sudah diminum", snoozed: "Tunda pengingat", skipped: "Lewati dosis" } as const;

async function proposeLogDose(userId: string, args: z.infer<typeof toolArgSchemas.log_dose>, now: Date): Promise<ToolOutcome> {
  const action: DoseAction =
    args.action === "taken"
      ? { action: "take" }
      : args.action === "snoozed"
        ? { action: "snooze", minutes: args.snoozeMinutes! }
        : { action: "skip", reason: args.reason! };

  // Pre-check now so the user is not asked to confirm something impossible.
  // The rules are checked again at execution time.
  const { dose, check } = await previewDoseAction(userId, args.doseId, action, now);
  if (!check.ok) return { result: { error: check.message }, cards: [] };
  if (check.noop) return { result: { status: "already_done", message: check.message }, cards: [] };

  const lines: [string, string][] = [
    ["Obat", [dose.medicationName, dose.strength].filter(Boolean).join(" ")],
    ["Jadwal", `${dose.timeWib} WIB`],
    ["Aksi", args.action === "snoozed" ? `${ACTION_LABEL.snoozed} ${args.snoozeMinutes} menit` : ACTION_LABEL[args.action]],
  ];
  if (args.action === "skipped") lines.push(["Alasan", args.reason!]);
  if (args.action === "taken" && dose.quantityPerDose) lines.push(["Stok berkurang", `${dose.quantityPerDose} ${dose.unit}`]);

  const { pending, confirmCard } = await createPendingAction(
    userId,
    "log_dose",
    { doseId: args.doseId, action },
    { title: "Catat dosis", lines, warnings: [] },
    now,
  );
  return {
    result: {
      status: "awaiting_user_confirmation",
      pendingActionId: pending.id,
      message: "Kartu konfirmasi ditampilkan. Belum tercatat sampai pengguna menekan Konfirmasi.",
    },
    cards: [confirmCard],
  };
}
