/**
 * BASELINE: the app's language handling BEFORE the Indonesian language layer
 * (copied verbatim from the first commit) so the evaluation compares old vs new
 * behaviour honestly. Do not "improve" this file.
 */

// From lib/ai/mock.ts (v1): regex time extraction.
/** Extract "HH:mm" times from text: "08:00", "8.30", "jam 8", "pukul 20". */
export function baselineTimes(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g)) out.add(`${m[1].padStart(2, "0")}:${m[2]}`);
  for (const m of text.matchAll(/\b(?:jam|pukul)\s+([01]?\d|2[0-3])(?![:.\d])/g)) out.add(`${m[1].padStart(2, "0")}:00`);
  // "jam 8 dan 20" style lists
  for (const m of text.matchAll(/\b(?:dan|,)\s*([01]?\d|2[0-3])(?![:.\d])\b/g)) {
    if (/\b(?:jam|pukul)\b/.test(text)) out.add(`${m[1].padStart(2, "0")}:00`);
  }
  return Array.from(out).sort();
}

// From lib/safety.ts (v1): red-flag patterns on lowercased text, no negation.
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

export function baselineRedFlag(message: string): boolean {
  const n = message.toLowerCase().replace(/\s+/g, " ");
  return RED_FLAG_PATTERNS.some((re) => re.test(n));
}

// From lib/safety.ts (v1): exact keyword list for drug names.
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

/** v1 recognized a drug only if its exact keyword appeared. */
export function baselineDrug(text: string): string | null {
  const t = text.toLowerCase();
  for (const k of Object.keys(DRUG_CLASSES)) if (new RegExp(`(^|\\s)${k}(\\s|$)`).test(t)) return k;
  return null;
}

/** v1 had no normalization and no prescription-shorthand reader. */
export const baselineNormalize = (text: string) => text.toLowerCase();
