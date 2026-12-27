/**
 * Text normalization for informal Indonesian.
 *
 * Steps (order matters):
 * 1. lowercase, unify fractions (½ -> 1/2) and whitespace
 * 2. collapse letter elongation used for emphasis ("sesaaak" -> "sesak")
 * 3. colloquial phrases, then single colloquial words (udh -> sudah)
 * 4. number words -> digits ("jam tujuh" -> "jam 7", "dua belas" -> "12")
 *
 * Every change is recorded so the UI can show what was normalized.
 */
import { COLLOQUIAL_LEXICON, COLLOQUIAL_PHRASES, NUMBER_WORDS } from "./lexicon";

export interface Correction {
  from: string;
  to: string;
  reason: "colloquial" | "elongation" | "number";
}

export interface NormalizedText {
  original: string;
  text: string;
  corrections: Correction[];
}

const UNITS = Object.entries(NUMBER_WORDS).filter(([, n]) => n >= 1 && n <= 9);

function numberWordsToDigits(text: string, corrections: Correction[]): string {
  // "dua puluh tiga" -> 23, "dua belas" -> 12, then single words.
  let out = text.replace(/\b(dua)\s+puluh(?:\s+(satu|dua|tiga|empat))?\b/g, (m, _t, u) => {
    const n = 20 + (u ? NUMBER_WORDS[u] : 0);
    corrections.push({ from: m, to: String(n), reason: "number" });
    return String(n);
  });
  out = out.replace(/\b(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\s+belas\b/g, (m, u) => {
    const n = 10 + NUMBER_WORDS[u];
    corrections.push({ from: m, to: String(n), reason: "number" });
    return String(n);
  });
  const words = ["nol", "sepuluh", "sebelas", ...UNITS.map(([w]) => w)];
  out = out.replace(new RegExp(`\\b(${words.join("|")})\\b`, "g"), (m) => {
    corrections.push({ from: m, to: String(NUMBER_WORDS[m]), reason: "number" });
    return String(NUMBER_WORDS[m]);
  });
  return out;
}

export function normalizeIndonesian(input: string): NormalizedText {
  const corrections: Correction[] = [];
  let text = input
    .toLowerCase()
    .replace(/½/g, " 1/2 ")
    .replace(/¼/g, " 1/4 ")
    .replace(/[“”"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Letter elongation: three or more repeats -> one ("sesaaak", "tolonggg").
  text = text.replace(/([a-z])\1{2,}/g, (m, c) => {
    corrections.push({ from: m, to: c, reason: "elongation" });
    return c;
  });

  for (const [re, to] of COLLOQUIAL_PHRASES) {
    text = text.replace(re, (m) => {
      corrections.push({ from: m, to, reason: "colloquial" });
      return to;
    });
  }

  // Word-level lexicon. Tokens with digits or dots (8.30, p.c.) are untouched.
  text = text.replace(/[a-z][a-z0-9]*/g, (w) => {
    const to = COLLOQUIAL_LEXICON[w];
    if (!to || to === w) return w;
    corrections.push({ from: w, to, reason: "colloquial" });
    return to;
  });

  text = numberWordsToDigits(text, corrections);
  return { original: input, text, corrections };
}
