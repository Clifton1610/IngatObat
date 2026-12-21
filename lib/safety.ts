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

/** DEMO: medication keywords mapped to the allergen classes they belong to. */
const DRUG_CLASSES: Record<string, string[]> = {
  amoxicillin: ["penicillin"],
  amoksisilin: ["penicillin"],
  amoxsan: ["penicillin"],
  ampicillin: ["penicillin"],
  ampisilin: ["penicillin"],
  penicillin: ["penicillin"],
  cefadroxil: ["cephalosporin"],
  sefadroksil: ["cephalosporin"],
  cefixime: ["cephalosporin"],
  sefiksim: ["cephalosporin"],
  ibuprofen: ["nsaid"],
  "asam mefenamat": ["nsaid"],
  "mefenamic acid": ["nsaid"],
  naproxen: ["nsaid"],
  diclofenac: ["nsaid"],
  aspirin: ["nsaid", "aspirin"],
  asetosal: ["nsaid", "aspirin"],
  cotrimoxazole: ["sulfonamide"],
  kotrimoksazol: ["sulfonamide"],
  sulfamethoxazole: ["sulfonamide"],
  codeine: ["opioid"],
  kodein: ["opioid"],
  tramadol: ["opioid"],
  laktosa: ["lactose"],
  lactose: ["lactose"],
};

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
  return ALLERGEN_ALIASES[n] ?? n;
}

/** Allergen classes implied by a medication's text (name, form, notes...). */
function medicationClasses(text: string): Set<string> {
  const classes = new Set<string>();
  for (const [keyword, cls] of Object.entries(DRUG_CLASSES)) {
    if (new RegExp(`(^|\\s)${keyword}(\\s|$)`).test(text)) cls.forEach((c) => classes.add(c));
  }
  return classes;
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
  const classes = medicationClasses(medText);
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

/** Emergency phrases (Indonesian + a few English). Checked before any LLM call. */
const RED_FLAG_PATTERNS: RegExp[] = [
  /sesak\s*(napas|nafas)/,
  /susah\s*(bernapas|bernafas|napas|nafas)/,
  /sulit\s*(bernapas|bernafas)/,
  /tidak\s*bisa\s*(bernapas|bernafas|napas|nafas)/,
  /nyeri\s*dada/,
  /sakit\s*dada/,
  /dada\s*(saya\s*)?(terasa\s*)?(sakit|nyeri|sesak|tertekan)/,
  /pingsan/,
  /tidak\s*sadar(kan\s*diri)?/,
  /kejang/,
  /overdosis/,
  /\boverdose\b/,
  /kelebihan\s*dosis/,
  /minum\s*(semua|banyak sekali)\s*obat/,
  /reaksi\s*alergi\s*(berat|parah|hebat)/,
  /anafilaksis/,
  /bengkak\s*(di\s*)?(wajah|bibir|lidah|tenggorokan)/,
  /(wajah|bibir|lidah|tenggorokan)\s*(saya\s*)?bengkak/,
  /muntah\s*darah/,
  /(bab|berak)\s*(berdarah|hitam)/,
  /lumpuh|mati\s*rasa\s*(separuh|sebelah)/,
  /bicara\s*pelo/,
  /chest\s*pain|can'?t\s*breathe|unconscious|seizure/,
];

const SELF_HARM_PATTERNS: RegExp[] = [/bunuh\s*diri/, /ingin\s*mati/, /mengakhiri\s*hidup/, /menyakiti\s*diri/];

export type RedFlagKind = "medical" | "self_harm";

/** Deterministic red-flag detection; returns the kind of emergency or null. */
export function detectRedFlag(message: string): RedFlagKind | null {
  const n = message.toLowerCase().replace(/\s+/g, " ");
  if (SELF_HARM_PATTERNS.some((re) => re.test(n))) return "self_harm";
  if (RED_FLAG_PATTERNS.some((re) => re.test(n))) return "medical";
  return null;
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
