/**
 * Reader for Indonesian prescription and label shorthand ("signa").
 *
 * Indonesian prescriptions mix Indonesian with Latin pharmacy abbreviations:
 *   "S 3 dd 1 tab p.c."  = signa ter de die 1 tablet post coenam
 *                        = 3 kali sehari 1 tablet sesudah makan
 *   "3x1 sesudah makan", "sehari 2 kali 1/2 tablet", "1 cth 3x sehari"
 *
 * The reader turns these into structured fields plus a plain-Indonesian
 * sentence, and lists every abbreviation it recognized (a glossary for the UI).
 */
import { conventionalTimes } from "./time-expressions";

export type MealRelation = "before" | "after" | "with";

export interface GlossaryEntry {
  token: string; // as written
  meaning: string; // Indonesian meaning
  origin?: string; // e.g. Latin source
}

export interface DosageInterpretation {
  frequencyPerDay: number | null;
  quantity: number | null;
  unit: string | null;
  mealRelation: MealRelation | null;
  asNeeded: boolean;
  timing: ("pagi" | "malam" | "sebelum tidur")[];
  externalUse: boolean;
  suggestedTimes: string[];
  plain: string | null; // plain-Indonesian instruction
  glossary: GlossaryEntry[];
  notes: string[];
}

const UNITS: [RegExp, string, GlossaryEntry?][] = [
  [/^(?:tab|tabl|tablet|tb)$/, "tablet", { token: "tab", meaning: "tablet", origin: "tabuletta" }],
  [/^(?:kaplet|kapl)$/, "kaplet"],
  [/^(?:kaps|kapsul|caps|cap|kap)$/, "kapsul", { token: "caps", meaning: "kapsul", origin: "capsula" }],
  [/^(?:cth|sdt|sendok teh)$/, "sendok teh (5 ml)", { token: "cth", meaning: "sendok teh, ±5 ml", origin: "cochlear theae" }],
  [/^(?:c|sdm|sendok makan)$/, "sendok makan (15 ml)", { token: "C", meaning: "sendok makan, ±15 ml", origin: "cochlear" }],
  [/^(?:gtt|tetes)$/, "tetes", { token: "gtt", meaning: "tetes", origin: "guttae" }],
  [/^(?:bks|bungkus|pulv|puyer)$/, "bungkus", { token: "pulv", meaning: "bungkus (puyer)", origin: "pulvis" }],
  [/^(?:ml|cc)$/, "ml"],
  [/^(?:sachet|sach)$/, "sachet"],
  [/^(?:semprot|puff|hisapan)$/, "semprotan"],
];

function parseQuantity(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  if (t === "1/2" || t === "setengah" || t === "½") return 0.5;
  if (t === "1/4" || t === "seperempat") return 0.25;
  if (/^\d+\/\d+$/.test(t)) {
    const [a, b] = t.split("/").map(Number);
    return b ? a / b : null;
  }
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

function normalizeUnit(raw: string): { unit: string; gloss?: GlossaryEntry } | null {
  const t = raw.trim().replace(/\.$/, "");
  for (const [re, unit, gloss] of UNITS) {
    if (re.test(t)) return { unit, gloss: gloss && t !== unit ? { ...gloss, token: raw.trim() } : undefined };
  }
  return null;
}

/** Latin and Indonesian timing/meal abbreviations, matched on the lowercased text. */
const ABBREVIATIONS: { re: RegExp; apply: (d: DosageInterpretation) => void; gloss: Omit<GlossaryEntry, "token"> }[] = [
  { re: /\ba\.?\s?c\.?(?=[\s,;]|$)/, apply: (d) => (d.mealRelation = "before"), gloss: { meaning: "sebelum makan", origin: "ante coenam" } },
  { re: /\bp\.?\s?c\.?(?=[\s,;]|$)/, apply: (d) => (d.mealRelation = "after"), gloss: { meaning: "sesudah makan", origin: "post coenam" } },
  { re: /\bd\.?\s?c\.?(?=[\s,;]|$)/, apply: (d) => (d.mealRelation = "with"), gloss: { meaning: "saat makan", origin: "durante coenam" } },
  { re: /\bh\.?\s?s\.?(?=[\s,;]|$)/, apply: (d) => d.timing.push("sebelum tidur"), gloss: { meaning: "sebelum tidur", origin: "hora somni" } },
  { re: /\bo\.?\s?m\.?(?=[\s,;]|$)|\bmane\b/, apply: (d) => d.timing.push("pagi"), gloss: { meaning: "pagi hari", origin: "(omni) mane" } },
  { re: /\bo\.?\s?n\.?(?=[\s,;]|$)|\bnocte\b/, apply: (d) => d.timing.push("malam"), gloss: { meaning: "malam hari", origin: "(omni) nocte" } },
  { re: /\bp\.?\s?r\.?\s?n\.?(?=[\s,;]|$)|\bs\.?\s?o\.?\s?s\.?(?=[\s,;]|$)/, apply: (d) => (d.asNeeded = true), gloss: { meaning: "bila perlu (tidak terjadwal)", origin: "pro re nata / si opus sit" } },
  { re: /\bu\.?\s?e\.?(?=[\s,;]|$)/, apply: (d) => (d.externalUse = true), gloss: { meaning: "pemakaian luar (jangan diminum)", origin: "usus externus" } },
];

/** Indonesian phrases with the same meaning (applied to normalized text). */
const PHRASES: { re: RegExp; apply: (d: DosageInterpretation) => void; label: string }[] = [
  { re: /\b(?:sebelum|sblm)\s+makan\b/, apply: (d) => (d.mealRelation = "before"), label: "sebelum makan" },
  { re: /\b(?:sesudah|setelah|habis|selesai)\s+makan\b/, apply: (d) => (d.mealRelation = "after"), label: "sesudah makan" },
  { re: /\b(?:saat|sambil|bersama|bareng)\s+makan\b/, apply: (d) => (d.mealRelation = "with"), label: "saat makan" },
  { re: /\bsebelum tidur\b/, apply: (d) => d.timing.push("sebelum tidur"), label: "sebelum tidur" },
  { re: /(?<!selamat\s)(?<!makan\s)\bpagi\b/, apply: (d) => d.timing.push("pagi"), label: "pagi" },
  { re: /(?<!selamat\s)(?<!makan\s)\bmalam\b/, apply: (d) => d.timing.push("malam"), label: "malam" },
  { re: /\b(?:bila|jika|kalau)\s+perlu\b/, apply: (d) => (d.asNeeded = true), label: "bila perlu" },
  { re: /\b(?:obat luar|pemakaian luar|dioleskan)\b/, apply: (d) => (d.externalUse = true), label: "pemakaian luar" },
];

const QTY = "(\\d+\\/\\d+|\\d+(?:[.,]\\d+)?|setengah|seperempat)";
const UNIT = "(tab|tabl|tablet|tb|kaplet|kaps|kapsul|caps|cap|cth|sdt|sdm|c|gtt|tetes|bks|bungkus|pulv|puyer|ml|cc|sachet|semprot|puff|hisapan|sendok teh|sendok makan)\\.?";

/**
 * Interpret dosage text. Pass both the lowercased original (for Latin
 * abbreviations with dots) and the normalized text (for Indonesian phrases).
 */
export function interpretDosage(lowerOriginal: string, normalized: string): DosageInterpretation {
  const d: DosageInterpretation = {
    frequencyPerDay: null,
    quantity: null,
    unit: null,
    mealRelation: null,
    asNeeded: false,
    timing: [],
    externalUse: false,
    suggestedTimes: [],
    plain: null,
    glossary: [],
    notes: [],
  };
  const raw = ` ${lowerOriginal.replace(/½/g, "1/2")} `;
  const text = ` ${normalized} `;

  // 1. "3 dd 1" / "3 d.d. 1/2" (Latin "de die" = per day)
  const dd = raw.match(/\b(\d)\s*d\.?\s*d\.?\s*(\d+(?:\/\d+)?|1\/2)\b/);
  if (dd) {
    d.frequencyPerDay = Number(dd[1]);
    d.quantity = parseQuantity(dd[2]);
    d.glossary.push({ token: dd[0].trim(), meaning: `${dd[1]} kali sehari, ${dd[2]} tiap kali minum`, origin: "de die = per hari" });
  }
  // "S." / "Sig." prefix = signa (write on label)
  const signa = raw.match(/(?:^|\s)(s|sig|signa)\.?\s+(?=\d)/);
  if (signa) d.glossary.push({ token: signa[1].toUpperCase() + ".", meaning: "aturan pakai", origin: "signa" });

  // 2. "3x1", "3 x 1/2" (Indonesian shorthand: frequency x quantity)
  if (!d.frequencyPerDay) {
    const xq = text.match(new RegExp(`\\b(\\d)\\s*(?:x|×)\\s*${QTY}(?!\\s*(?:hari|sehari|jam))\\b`));
    if (xq) {
      d.frequencyPerDay = Number(xq[1]);
      d.quantity = parseQuantity(xq[2]);
      d.glossary.push({ token: xq[0].trim(), meaning: `${xq[1]} kali sehari, ${xq[2]} tiap kali minum` });
    }
  }
  // 3. "3x sehari", "3 kali sehari", "sehari 3 kali"
  if (!d.frequencyPerDay) {
    const f = text.match(/\b(\d)\s*(?:x|kali)\s*(?:sehari|per hari|dalam sehari|tiap hari|setiap hari)\b/) ?? text.match(/\bsehari\s*(\d)\s*(?:x|kali)\b/);
    if (f) d.frequencyPerDay = Number(f[1]);
  }
  // 4. quantity + unit: "1 tablet", "1/2 tab", "2 cth", "setengah tablet"
  const qu = raw.match(new RegExp(`\\b${QTY}\\s*${UNIT}(?=[\\s,;.]|$)`)) ?? text.match(new RegExp(`\\b${QTY}\\s*${UNIT}(?=[\\s,;.]|$)`));
  if (qu) {
    const q = parseQuantity(qu[1]);
    if (q !== null && d.quantity === null) d.quantity = q;
    const u = normalizeUnit(qu[2]);
    if (u) {
      d.unit = u.unit;
      if (u.gloss) d.glossary.push(u.gloss);
    }
  } else {
    const unitOnly = raw.match(new RegExp(`\\b${UNIT}(?=[\\s,;.]|$)`));
    const u = unitOnly ? normalizeUnit(unitOnly[1]) : null;
    if (u && unitOnly![1] !== "c") {
      d.unit = u.unit;
      if (u.gloss) d.glossary.push(u.gloss);
    }
  }

  // 5. Latin abbreviations, then Indonesian phrases
  for (const a of ABBREVIATIONS) {
    const m = raw.match(a.re);
    if (m) {
      a.apply(d);
      d.glossary.push({ token: m[0].trim(), ...a.gloss });
    }
  }
  for (const p of PHRASES) if (p.re.test(text)) p.apply(d);
  d.timing = Array.from(new Set(d.timing));

  // 6. Suggested reminder times
  if (d.asNeeded) {
    d.notes.push("Obat \"bila perlu\" tidak dijadwalkan: diminum hanya saat dibutuhkan sesuai petunjuk dokter.");
  } else if (d.frequencyPerDay) {
    if (d.frequencyPerDay === 1 && d.timing.includes("sebelum tidur")) d.suggestedTimes = ["21:00"];
    else if (d.frequencyPerDay === 1 && d.timing.includes("malam")) d.suggestedTimes = ["19:00"];
    else d.suggestedTimes = conventionalTimes(d.frequencyPerDay, d.mealRelation);
    if (d.suggestedTimes.length) {
      d.notes.push(
        d.mealRelation
          ? "Jam disarankan mengikuti jam makan umum; sesuaikan dengan kebiasaan Anda."
          : `Jam disarankan dengan jarak yang sama (tiap ${24 / d.frequencyPerDay} jam); sesuaikan bila perlu.`,
      );
    }
  } else if (d.timing.length) {
    d.suggestedTimes = d.timing.map((t) => (t === "pagi" ? "07:00" : t === "malam" ? "19:00" : "21:00"));
  }
  if (d.externalUse) d.notes.push("Pemakaian luar: jangan diminum.");

  // 7. Plain-Indonesian sentence
  const parts: string[] = [];
  if (d.frequencyPerDay) parts.push(`${d.frequencyPerDay} kali sehari`);
  if (d.quantity !== null) parts.push(`${formatQty(d.quantity)} ${d.unit ?? "dosis"}`);
  else if (d.unit) parts.push(d.unit);
  if (d.mealRelation) parts.push({ before: "sebelum makan", after: "sesudah makan", with: "saat makan" }[d.mealRelation]);
  for (const t of d.timing) if (!(t === "sebelum tidur" && parts.includes(t))) parts.push(t === "pagi" ? "pagi hari" : t === "malam" ? "malam hari" : t);
  if (d.asNeeded) parts.push("bila perlu");
  if (d.externalUse) parts.push("untuk pemakaian luar");
  d.plain = parts.length ? capitalize(parts.join(", ")) : null;
  return d;
}

function formatQty(q: number): string {
  if (q === 0.5) return "½";
  if (q === 0.25) return "¼";
  return String(q).replace(".", ",");
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
