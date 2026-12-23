/**
 * Rule-based allergy/intolerance check and red-flag detection.
 *
 * IMPORTANT: The alias map below is a small DEMO list for a portfolio
 * project. It is NOT a clinical drug database and must not be relied on for
 * real patient safety. A production system needs a curated, maintained drug
 * knowledge base reviewed by pharmacists.
 *
 * The LLM never decides whether a warning applies; it may only explain the
 * result of these deterministic checks.
 */

import { findDrugMentions, resolveDrugName } from "./language/drug-names";
import { normalizeIndonesian } from "./language/normalize";
import { intensityOf, scopeAt, type Intensity } from "./language/negation";

/** Lowercase, strip accents, collapse whitespace. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** DEMO: profile terms (ID/EN spellings) mapped to a canonical allergen class. */
const ALLERGEN_ALIASES: Record<string, string> = {
  penisilin: "penicillin",
  penicillin: "penicillin",
  sulfa: "sulfonamide",
  sulfonamid: "sulfonamide",
  sulfonamide: "sulfonamide",
  nsaid: "nsaid",
  ains: "nsaid",
  "obat anti inflamasi": "nsaid",
  aspirin: "aspirin",
  sefalosporin: "cephalosporin",
  cephalosporin: "cephalosporin",
  susu: "lactose",
  laktosa: "lactose",
  lactose: "lactose",
  "intoleransi laktosa": "lactose",
  opioid: "opioid",
  kodein: "opioid",
  codeine: "opioid",
};

/**
 * DEMO: allergen classes by canonical Indonesian generic name.
 * Drug names are first resolved with lib/language/drug-names.ts, so English
 * spellings ("amoxicillin"), Indonesian spellings ("amoksisilin") and small
 * typos all reach the same entry.
 */
const DRUG_CLASSES: Record<string, string[]> = {
  amoksisilin: ["penicillin"],
  ampisilin: ["penicillin"],
  sefadroksil: ["cephalosporin"],
  sefiksim: ["cephalosporin"],
  ibuprofen: ["nsaid"],
  "asam mefenamat": ["nsaid"],
  "natrium diklofenak": ["nsaid"],
  naproksen: ["nsaid"],
  aspirin: ["nsaid", "aspirin"],
  asetosal: ["nsaid", "aspirin"],
  kotrimoksazol: ["sulfonamide"],
  kodein: ["opioid"],
  tramadol: ["opioid"],
};

/** Medication text that mentions lactose directly. */
const LACTOSE_WORDS = /\b(laktosa|lactose)\b/;

export interface SafetyWarning {
  kind: "allergy" | "intolerance";
  /** The profile entry as the user typed it. */
  entry: string;
  /** What in the medication matched (a keyword or allergen class). */
  matchedOn: string;
  message: string;
}

function canonicalAllergen(entry: string): string {
  const n = normalize(entry);
  if (ALLERGEN_ALIASES[n]) return ALLERGEN_ALIASES[n];
  // A specific drug named as the allergy ("alergi amoxicillin") -> canonical name.
  return resolveDrugName(n)?.canonical ?? n;
}

/** Canonical drug names and allergen classes implied by a medication's text. */
function medicationClasses(text: string): { classes: Set<string>; drugs: string[] } {
  const classes = new Set<string>();
  const { drugs } = findDrugMentions(text);
  for (const d of drugs) {
    classes.add(d.canonical);
    (DRUG_CLASSES[d.canonical] ?? []).forEach((c) => classes.add(c));
  }
  if (LACTOSE_WORDS.test(text)) classes.add("lactose");
  return { classes, drugs: drugs.map((d) => d.canonical) };
}

export interface MedicationText {
  name: string;
  strength?: string | null;
  form?: string | null;
  instructions?: string | null;
  notes?: string | null;
}

/**
 * Match a medication against the profile's allergies and intolerances.
 * Matching is case-insensitive and whitespace-normalized:
 *  1. direct text match (allergy text appears in the medication text, or the
 *     medication name appears in the allergy text), min 3 characters;
 *  2. class match through the demo alias maps (e.g. amoxicillin -> penicillin).
 */
export function checkMedicationSafety(
  med: MedicationText,
  profile: { allergies: string[]; intolerances: string[] },
): SafetyWarning[] {
  const medText = normalize([med.name, med.strength, med.form, med.instructions, med.notes].filter(Boolean).join(" "));
  const medName = normalize(med.name);
  const { classes } = medicationClasses(medText);
  const warnings: SafetyWarning[] = [];

  const scan = (entries: string[], kind: SafetyWarning["kind"]) => {
    for (const entry of entries) {
      const n = normalize(entry);
      if (n.length < 3) continue;
      const canonical = canonicalAllergen(entry);
      let matchedOn: string | null = null;
      if (medText.includes(n)) matchedOn = n;
      else if (medName.length >= 3 && n.includes(medName)) matchedOn = medName;
      else if (classes.has(canonical)) matchedOn = canonical;
      if (matchedOn) {
        const label = kind === "allergy" ? "alergi" : "intoleransi";
        warnings.push({
          kind,
          entry,
          matchedOn,
          message: `Profil Anda mencatat ${label} "${entry}". Obat "${med.name}" cocok dengan "${matchedOn}". Konsultasikan dengan dokter atau apoteker sebelum mengonsumsi.`,
        });
      }
    }
  };

  scan(profile.allergies, "allergy");
  scan(profile.intolerances, "intolerance");
  return warnings;
}

// ---------- Red flags ----------

/**
 * Emergency phrases, matched on NORMALIZED text (lib/language/normalize.ts),
 * so "gk bisa napas", "sesek", "semaput" and "dada sakit bgt" are covered.
 */
const RED_FLAG_PATTERNS: RegExp[] = [
  /sesak\s*napas/g,
  /\bsesak\s+(?:banget|sekali|parah|hebat)\b/g,
  /napas\s*(?:sesak|berat|tersengal)/g,
  /(?:susah|sulit|tidak\s*bisa)\s*(?:bernapas|napas)/g,
  /\bengap\b/g,
  /nyeri\s*dada/g,
  /sakit\s*dada/g,
  /dada\s*(?:saya\s*)?(?:terasa\s*)?(?:sakit|nyeri|sesak|tertekan|nyesek|seperti\s*ditindih)/g,
  /pingsan/g,
  /tidak\s*sadar(?:kan\s*diri)?/g,
  /kejang/g,
  /overdosis|\boverdose\b|kelebihan\s*dosis/g,
  /minum\s*(?:semua|banyak\s*sekali)\s*obat/g,
  /salah\s*minum\s*obat/g,
  /reaksi\s*alergi\s*(?:berat|parah|hebat)/g,
  /anafilaksis/g,
  /bengkak\s*(?:di\s*)?(?:wajah|muka|bibir|lidah|tenggorokan)/g,
  /(?:wajah|muka|bibir|lidah|tenggorokan)\s*(?:saya\s*)?bengkak/g,
  /muntah\s*darah/g,
  /(?:bab|berak)\s*(?:berdarah|hitam)/g,
  /lumpuh|mati\s*rasa\s*(?:separuh|sebelah)/g,
  /bicara\s*pelo/g,
  /chest\s*pain|can'?t\s*breathe|unconscious|seizure/g,
];

const SELF_HARM_PATTERNS: RegExp[] = [/bunuh\s*diri/g, /ingin\s*mati/g, /mengakhiri\s*hidup/g, /menyakiti\s*diri/g];

export type RedFlagKind = "medical" | "self_harm";

export interface RedFlagMatch {
  phrase: string;
  kind: RedFlagKind;
  negated: boolean;
  negationCue: string | null;
  hypothetical: boolean;
  intensity: Intensity;
}

export interface RedFlagAnalysis {
  kind: RedFlagKind | null;
  normalized: string;
  matches: RedFlagMatch[];
}

/**
 * Find emergency phrases and decide, per phrase, whether it is negated.
 *
 * Policy (conservative by design):
 * - Negated medical phrases ("saya tidak sesak napas") do NOT trigger.
 * - Hypotheticals ("kalau sesak napas harus apa?") DO trigger: a false alarm
 *   costs less than a missed emergency.
 * - Self-harm phrases always trigger supportive resources, even when negated.
 */
export function analyzeRedFlags(message: string): RedFlagAnalysis {
  const normalized = normalizeIndonesian(message).text;
  const matches: RedFlagMatch[] = [];
  const scan = (patterns: RegExp[], kind: RedFlagKind) => {
    for (const re of patterns) {
      re.lastIndex = 0;
      for (const m of normalized.matchAll(re)) {
        const scope = scopeAt(normalized, m.index!);
        const clauseEnd = normalized.slice(m.index!).search(/[,.;!?]|\b(?:tapi|tetapi|namun)\b/);
        const clause = normalized.slice(Math.max(0, m.index! - 30), clauseEnd < 0 ? undefined : m.index! + clauseEnd);
        matches.push({ phrase: m[0], kind, ...scope, intensity: intensityOf(clause) });
      }
    }
  };
  scan(SELF_HARM_PATTERNS, "self_harm");
  scan(RED_FLAG_PATTERNS, "medical");

  let kind: RedFlagKind | null = null;
  if (matches.some((m) => m.kind === "self_harm")) kind = "self_harm";
  else if (matches.some((m) => m.kind === "medical" && !m.negated)) kind = "medical";
  return { kind, normalized, matches };
}

/** Deterministic red-flag detection; returns the kind of emergency or null. */
export function detectRedFlag(message: string): RedFlagKind | null {
  return analyzeRedFlags(message).kind;
}

export const SELF_HARM_RESPONSE =
  "Terima kasih sudah mau bercerita. Anda tidak sendirian, dan perasaan ini layak mendapat pertolongan sekarang.\n\n" +
  "Jika Anda dalam bahaya atau berpikir untuk menyakiti diri sendiri, segera hubungi **119 ext. 8** (layanan kesehatan jiwa) " +
  "atau **119** / datang ke **IGD terdekat**. Bila bisa, hubungi orang yang Anda percaya dan minta mereka menemani.\n\n" +
  "Saya adalah asisten pengingat obat dan bukan tenaga kesehatan, jadi mohon cari bantuan dari orang yang bisa hadir untuk Anda.";

export function redFlagResponse(kind: RedFlagKind): string {
  return kind === "self_harm" ? SELF_HARM_RESPONSE : RED_FLAG_RESPONSE;
}

export const RED_FLAG_RESPONSE =
  "⚠️ **Ini bisa menjadi kondisi darurat.**\n\n" +
  "Segera hubungi **119** (layanan gawat darurat) atau pergi ke **IGD rumah sakit terdekat** sekarang. " +
  "Jika memungkinkan, minta orang di sekitar Anda untuk menemani.\n\n" +
  "Bila terkait obat (misalnya salah minum atau kelebihan dosis), bawa kemasan obatnya ke IGD.\n\n" +
  "Saya adalah asisten pengingat obat, bukan dokter, dan tidak dapat menangani keadaan darurat. " +
  "Mohon jangan menunda mencari pertolongan medis.";
