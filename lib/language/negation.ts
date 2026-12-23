/**
 * Negation, hypotheticals and intensity for symptom phrases.
 *
 * Indonesian negates predicates with a preceding particle:
 *   "saya TIDAK sesak napas", "BUKAN nyeri dada, cuma batuk",
 *   "BELUM pingsan", "sudah TIDAK sesak" (after normalization: gak/nggak -> tidak)
 * Negation scope ends at a clause boundary: punctuation or a contrastive
 * conjunction ("tidak sesak TAPI dada nyeri" -> the chest pain is not negated).
 *
 * Hypotheticals ("kalau sesak napas harus bagaimana?") are detected too, but
 * the safety layer still treats them conservatively (see lib/safety.ts).
 */

export const NEGATION_CUES = ["tidak", "bukan", "belum", "tanpa", "tiada", "jangan"];
const CLAUSE_BOUNDARY = /[,.;!?]|\b(?:tapi|tetapi|namun|melainkan|sedangkan|padahal|cuma|hanya|dan juga|terus|lalu)\b/g;
const HYPOTHETICAL = /\b(?:kalau|jika|apabila|bila|seandainya|andaikan|misalnya|bagaimana kalau|gimana kalau|apakah|apa)\b/;
/** Words allowed between the negation and the symptom ("tidak TERLALU sesak", "tidak MERASA nyeri"). */
const FILLERS = new Set(["saya", "merasa", "terasa", "ada", "lagi", "terlalu", "begitu", "sampai", "sama", "sekali", "pernah", "sedang", "mengalami", "kok", "sih", "juga", "sudah"]);

export interface ScopeInfo {
  negated: boolean;
  negationCue: string | null;
  hypothetical: boolean;
}

/** The clause containing position `index`, split at boundaries. */
function clauseBefore(text: string, index: number): string {
  const before = text.slice(0, index);
  let start = 0;
  for (const m of before.matchAll(CLAUSE_BOUNDARY)) start = m.index! + m[0].length;
  return before.slice(start);
}

/** Is the phrase starting at `index` (in normalized text) inside a negation? */
export function scopeAt(normalized: string, index: number): ScopeInfo {
  const clause = clauseBefore(normalized, index);
  const words = clause.trim().split(/\s+/).filter(Boolean);
  let negationCue: string | null = null;
  // Walk back over at most 4 words, skipping fillers; stop at the first content word.
  for (let i = words.length - 1, seen = 0; i >= 0 && seen < 4; i--, seen++) {
    const w = words[i];
    if (NEGATION_CUES.includes(w)) {
      negationCue = w;
      break;
    }
    if (!FILLERS.has(w)) break;
  }
  return { negated: negationCue !== null, negationCue, hypothetical: HYPOTHETICAL.test(clause) };
}

export type Intensity = "low" | "high" | null;
const HIGH = /\b(?:banget|sekali|parah|hebat|sangat|luar biasa|tidak tahan|tidak tertahankan|makin|semakin)\b/;
const LOW = /\b(?:agak|sedikit|dikit|lumayan|kadang|sesekali)\b/;

/** Intensity marked in a clause: "agak pusing" (low) vs "pusing banget" (high). */
export function intensityOf(clause: string): Intensity {
  if (HIGH.test(clause)) return "high";
  if (LOW.test(clause)) return "low";
  return null;
}
