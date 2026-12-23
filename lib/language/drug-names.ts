/**
 * Drug-name recognition across spelling systems.
 *
 * Indonesian writes international drug names with its own spelling rules for
 * loanwords (PUEBI / EYD adaptation of foreign terms), e.g.:
 *   x -> ks      (amoxicillin -> amoksisilin)
 *   c -> k / s   (c before e, i, y -> s; otherwise k: captopril -> kaptopril, cetirizine -> setirizin)
 *   ph -> f, th -> t, ch -> k, y -> i, qu -> kw
 *   final -e dropped (amlodipine -> amlodipin, omeprazole -> omeprazol)
 *   double consonants simplified (allopurinol -> alopurinol)
 * Some names also change word order or morphology:
 *   "mefenamic acid" -> "asam mefenamat", "diclofenac sodium" -> "natrium diklofenak"
 *
 * Both spellings reduce to the same "phonetic key", so either one (and small
 * typos) maps to one canonical Indonesian generic name.
 */

export interface DrugMatch {
  canonical: string; // Indonesian generic name
  english: string;
  matched: string; // text as written
  method: "exact" | "spelling-rule" | "typo";
}

export interface LayTermMatch {
  phrase: string;
  category: string;
  question: string;
}

/** Common generics: [Indonesian spelling, English/INN spelling]. */
export const GENERICS: [string, string][] = [
  ["parasetamol", "paracetamol"],
  ["ibuprofen", "ibuprofen"],
  ["asam mefenamat", "mefenamic acid"],
  ["natrium diklofenak", "diclofenac sodium"],
  ["naproksen", "naproxen"],
  ["asetosal", "acetylsalicylic acid"],
  ["aspirin", "aspirin"],
  ["amoksisilin", "amoxicillin"],
  ["ampisilin", "ampicillin"],
  ["sefadroksil", "cefadroxil"],
  ["sefiksim", "cefixime"],
  ["siprofloksasin", "ciprofloxacin"],
  ["azitromisin", "azithromycin"],
  ["kotrimoksazol", "cotrimoxazole"],
  ["metformin", "metformin"],
  ["glibenklamid", "glibenclamide"],
  ["glimepirid", "glimepiride"],
  ["amlodipin", "amlodipine"],
  ["kaptopril", "captopril"],
  ["lisinopril", "lisinopril"],
  ["bisoprolol", "bisoprolol"],
  ["kandesartan", "candesartan"],
  ["hidroklorotiazid", "hydrochlorothiazide"],
  ["simvastatin", "simvastatin"],
  ["atorvastatin", "atorvastatin"],
  ["omeprazol", "omeprazole"],
  ["lansoprazol", "lansoprazole"],
  ["ranitidin", "ranitidine"],
  ["setirizin", "cetirizine"],
  ["loratadin", "loratadine"],
  ["klorfeniramin", "chlorpheniramine"],
  ["salbutamol", "salbutamol"],
  ["deksametason", "dexamethasone"],
  ["prednison", "prednisone"],
  ["metilprednisolon", "methylprednisolone"],
  ["alopurinol", "allopurinol"],
  ["kodein", "codeine"],
  ["tramadol", "tramadol"],
];

/** Everyday descriptions that name a category, not a specific drug. */
const LAY_TERMS: [RegExp, string][] = [
  [/\bobat (?:darah tinggi|tensi|hipertensi)\b/, "obat tekanan darah (antihipertensi)"],
  [/\bobat (?:gula|diabetes|kencing manis|dm)\b/, "obat diabetes"],
  [/\bobat kolesterol\b/, "obat kolesterol"],
  [/\bobat (?:maag|mag|lambung|asam lambung)\b/, "obat lambung"],
  [/\bobat (?:panas|demam|penurun panas)\b/, "obat penurun demam"],
  [/\bobat (?:sakit kepala|pusing|nyeri|pereda nyeri)\b/, "obat pereda nyeri"],
  [/\bobat (?:alergi|gatal)\b/, "obat alergi (antihistamin)"],
  [/\bobat (?:batuk|pilek|flu)\b/, "obat batuk/pilek"],
  [/\bobat (?:sesak|asma)\b/, "obat sesak/asma"],
  [/\bantibiotik\b/, "antibiotik"],
];

/** Reduce a word to a spelling-independent key using Indonesian loanword rules. */
export function phoneticKey(word: string): string {
  let w = word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z ]/g, "")
    .trim();
  // Morphology / word order for acids and salts.
  w = w.replace(/^(\w+?)ic acid$/, "asam $1at");
  w = w.replace(/^(\w+) sodium$/, "natrium $1").replace(/^(\w+) potassium$/, "kalium $1");
  w = w
    .replace(/ph/g, "f")
    .replace(/th/g, "t")
    .replace(/ch/g, "k")
    .replace(/qu/g, "kw")
    .replace(/q/g, "k")
    .replace(/x/g, "ks")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/y/g, "i")
    .replace(/([a-z])\1+/g, "$1") // double letters
    .replace(/e\b/g, ""); // final -e (amlodipine -> amlodipin)
  return w.replace(/\s+/g, " ").trim();
}

const KEYED = GENERICS.map(([id, en]) => ({ id, en, key: phoneticKey(id), enKey: phoneticKey(en) }));

/** Edit distance (Levenshtein), small strings only. */
export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/** Recognize one drug name (a word or two-word phrase). */
export function resolveDrugName(text: string): DrugMatch | null {
  const raw = text.trim();
  if (raw.length < 3) return null;
  const lower = raw.toLowerCase();
  const key = phoneticKey(raw);
  for (const g of KEYED) {
    if (lower === g.id) return { canonical: g.id, english: g.en, matched: raw, method: "exact" };
  }
  for (const g of KEYED) {
    if (key === g.key || key === g.enKey) return { canonical: g.id, english: g.en, matched: raw, method: "spelling-rule" };
  }
  // Typos: allow 1 edit for keys of 6+ letters, 2 edits for 9+.
  let best: { g: (typeof KEYED)[number]; d: number } | null = null;
  for (const g of KEYED) {
    const d = editDistance(key, g.key);
    const limit = g.key.length >= 9 ? 2 : g.key.length >= 6 ? 1 : 0;
    if (d <= limit && (!best || d < best.d)) best = { g, d };
  }
  return best ? { canonical: best.g.id, english: best.g.en, matched: raw, method: "typo" } : null;
}

/** Find all drug names and lay terms in a sentence. */
export function findDrugMentions(normalized: string): { drugs: DrugMatch[]; layTerms: LayTermMatch[] } {
  const drugs: DrugMatch[] = [];
  const seen = new Set<string>();
  const words = normalized.replace(/[^a-z\s-]/g, " ").split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    // Try two-word names first ("asam mefenamat", "mefenamic acid").
    const two = i + 1 < words.length ? resolveDrugName(`${words[i]} ${words[i + 1]}`) : null;
    const match = two && two.canonical.includes(" ") ? two : resolveDrugName(words[i]);
    if (match && !seen.has(match.canonical)) {
      seen.add(match.canonical);
      drugs.push(match);
      if (match === two) i++;
    }
  }
  const layTerms: LayTermMatch[] = [];
  for (const [re, category] of LAY_TERMS) {
    const m = normalized.match(re);
    if (m) layTerms.push({ phrase: m[0], category, question: `"${m[0]}" adalah jenis obat, bukan nama obat. Apa nama obat yang tertulis di kemasan?` });
  }
  return { drugs, layTerms };
}
