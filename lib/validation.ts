/**
 * Zod schemas for every input that can change data: API bodies, profile
 * updates, and assistant tool arguments. Error messages are in Indonesian
 * because they are shown to users.
 */
import { z } from "zod";
import { isAllowedPushEndpoint } from "./security/push-endpoint";
import { DATE_RE, TIME_RE } from "./time";

// Indonesian default messages for any check without a custom message.
z.config(z.locales.id());

export const DOSE_STATUSES = ["pending", "snoozed", "taken", "skipped", "missed"] as const;
export type DoseStatus = (typeof DOSE_STATUSES)[number];
export const ACTORS = ["user", "assistant", "system"] as const;
export type Actor = (typeof ACTORS)[number];

export const SEXES = ["male", "female"] as const;
export const PREGNANCY_STATUSES = ["none", "pregnant", "breastfeeding", "not_applicable"] as const;

const wibDate = z.string().regex(DATE_RE, "Format tanggal harus YYYY-MM-DD");
const wibTime = z.string().regex(TIME_RE, "Format jam harus HH:mm (00:00–23:59)");
const shortText = (max: number) => z.string().trim().max(max, `Maksimal ${max} karakter`);
const optionalText = (max: number) =>
  shortText(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

// ---------- Auth ----------

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Nama wajib diisi").max(80),
  email: z.string().trim().toLowerCase().email("Email tidak valid").max(120),
  password: z.string().min(8, "Kata sandi minimal 8 karakter").max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email tidak valid"),
  password: z.string().min(1, "Kata sandi wajib diisi").max(128),
});

// ---------- Medications ----------

const medicationBase = z.object({
  name: z.string().trim().min(1, "Nama obat wajib diisi").max(100),
  strength: optionalText(50),
  form: optionalText(30),
  instructions: optionalText(300),
  notes: optionalText(300),
  timesOfDay: z
    .array(wibTime)
    .min(1, "Minimal satu jam minum")
    .max(8, "Maksimal 8 jam minum per hari")
    .transform((t) => Array.from(new Set(t)).sort()),
  startDate: wibDate,
  endDate: wibDate.optional().nullable().transform((v) => v ?? null),
  quantityPerDose: z.number().positive("Jumlah per dosis harus lebih dari 0").max(100),
  unit: shortText(20).min(1).default("tablet"),
  stock: z.number().min(0, "Stok tidak boleh negatif").max(100000).optional().nullable().transform((v) => v ?? null),
});

const endAfterStart = (v: { startDate?: string; endDate?: string | null }) =>
  !v.startDate || !v.endDate || v.endDate >= v.startDate;
const endAfterStartMsg = { message: "Tanggal selesai tidak boleh sebelum tanggal mulai", path: ["endDate"] };

export const medicationCreateSchema = medicationBase
  .extend({ acknowledgeWarnings: z.boolean().optional().default(false) })
  .refine(endAfterStart, endAfterStartMsg);
export type MedicationCreateInput = z.infer<typeof medicationCreateSchema>;

export const medicationUpdateSchema = medicationBase
  .partial()
  .extend({ acknowledgeWarnings: z.boolean().optional().default(false) })
  .refine(endAfterStart, endAfterStartMsg);
export type MedicationUpdateInput = z.infer<typeof medicationUpdateSchema>;

// ---------- Dose actions ----------

export const doseActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("take") }),
  z.object({ action: z.literal("snooze"), minutes: z.union([z.literal(15), z.literal(30)]) }),
  z.object({ action: z.literal("skip"), reason: z.string().trim().min(1, "Alasan wajib diisi").max(200) }),
  z.object({ action: z.literal("undo") }),
]);
export type DoseActionInput = z.infer<typeof doseActionSchema>;

// ---------- Profile ----------

const listField = z
  .array(z.string().trim().min(1).max(60))
  .max(30, "Maksimal 30 item")
  .default([]);

export const profileUpdateSchema = z.object({
  age: z.number().int().min(0).max(120).nullable(),
  sex: z.enum(SEXES).nullable(),
  weightKg: z.number().min(1).max(400).nullable(),
  allergies: listField,
  intolerances: listField,
  pregnancyStatus: z.enum(PREGNANCY_STATUSES).nullable(),
});
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

// ---------- Push ----------

export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(1000)
    .refine(isAllowedPushEndpoint, "Alamat layanan notifikasi tidak dikenal."),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

// ---------- Chat ----------

export const chatRequestSchema = z.object({
  message: z.string().trim().min(1, "Pesan kosong").max(2000, "Pesan terlalu panjang"),
});

export const pendingDecisionSchema = z.object({
  decision: z.enum(["confirm", "cancel"]),
});

/** Turn a ZodError into { field: message } for forms. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
