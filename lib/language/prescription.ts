/**
 * Reader for a whole prescription or pharmacy label list, so a doctor's
 * prescription pasted into the assistant becomes daily reminders in one step.
 *
 * Indonesian prescriptions follow a fixed written genre:
 *
 *   R/ Amoxicillin 500 mg No. XV        <- "recipe": drug, strength, amount (Roman numeral)
 *      S 3 dd 1 tab p.c.                <- "signa": how to take it (Latin shorthand)
 *   R/ Paracetamol 500 mg No. X
 *      S 3 dd 1 tab p.r.n.
 *
 * and pharmacy labels / patients' own lists use plain Indonesian:
 *
 *   Amlodipin 5 mg 1x1 pagi
 *   Metformin 500mg 2x1 sesudah makan, selama 30 hari
 *
 * The reader splits the text into items, then reuses the rest of the language
 * layer on each one (signa reader, time expressions, drug-name matching).
 * It is deterministic: the AI passes the raw text and never invents the times.
 */
import { interpretDosage, type DosageInterpretation, type GlossaryEntry } from "./dosage";
import { findDrugMentions } from "./drug-names";
import { normalizeIndonesian } from "./normalize";
import { parseTimeExpressions, type TimeAmbiguity } from "./time-expressions";

export type PrescriptionItemStatus = "ready" | "as_needed" | "needs_info";

export interface PrescriptionItem {
  /** The lines of the prescription this item came from. */
  source: string;
  name: string | null;
  /** Indonesian generic name when the drug is in the lexicon. */
  genericName: string | null;
  strength: string | null;
  quantityPerDose: number;
  unit: string;
  /** Reminder times (WIB, HH:mm), sorted. */
  times: string[];
  timesSource: "explicit" | "suggested" | "none";
  mealRelation: DosageInterpretation["mealRelation"];
  /** Plain-Indonesian instruction, e.g. "3 kali sehari, 1 tablet, sesudah makan". */
  instructions: string | null;
  /** Amount dispensed ("No. XV" = 15), used as the starting stock. */
  dispensed: number | null;
  durationDays: number | null;
  externalUse: boolean;
  status: PrescriptionItemStatus;
  /** Why an item cannot be scheduled yet, or what the user should check. */
  problems: string[];
  questions: TimeAmbiguity[];
  glossary: GlossaryEntry[];
}

export interface PrescriptionReading {
  items: PrescriptionItem[];
  /** Lines skipped as header/footer (doctor, date, patient...). */
  ignoredLines: string[];
  /** True when the text looks like a prescription with at least one item. */
  isPrescription: boolean;
}

const MAX_ITEMS = 10;
const COUNTABLE_UNITS = new Set(["tablet", "kaplet", "kapsul", "bungkus", "sachet"]);

// ---------- Roman numerals ("No. XV" = 15 tablets) ----------

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };

export function romanToNumber(raw: string): number | null {
  const s = raw.toLowerCase();
  if (!/^[ivxlc]+$/.test(s)) return null;
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = ROMAN[s[i]];
    const next = ROMAN[s[i + 1]] ?? 0;
    total += v < next ? -v : v;
  }
  return total > 0 && total <= 500 ? total : null;
}

/** "No. XV", "No 15", "#30", "jumlah 20" -> number of units dispensed. */
function findDispensed(text: string): { value: number; token: string } | null {
  const m = text.match(/(?:\bno\.?|#|\bnumero\b|\bjumlah\b)\s*([ivxlc]+|\d{1,3})\b/i);
  if (!m) return null;
  const value = /^\d+$/.test(m[1]) ? Number(m[1]) : romanToNumber(m[1]);
  return value ? { value, token: m[0].trim() } : null;
}

// ---------- Duration ("selama 5 hari", "seminggu") ----------

function findDuration(normalized: string): number | null {
  // "selama 5 hari", "untuk 2 minggu", "5 hari" (but not "2 hari sekali" = every other day)
  const m = normalized.match(/\b(?:(?:selama|untuk|dalam)\s+)?(\d{1,3})\s*(hari|minggu|bulan)\b(?!\s*sekali)/);
  if (m) {
    const n = Number(m[1]);
    const days = m[2] === "hari" ? n : m[2] === "minggu" ? n * 7 : n * 30;
    if (days >= 1 && days <= 365) return days;
  }
  if (/\bseminggu\b(?!\s*sekali)/.test(normalized)) return 7;
  if (/\bsebulan\b(?!\s*sekali)/.test(normalized)) return 30;
  return null;
}

// ---------- Splitting ----------

/** Header/footer lines of a prescription sheet that are not drug items. */
const HEADER_LINE =
  /^(?:dr\.?\s|dokter\b|drg\.?\s|sip\b|str\b|no\.?\s*sip|tgl\b|tanggal\b|pro\b|pasien\b|nama\b|umur\b|usia\b|alamat\b|bb\b|berat\b|apotek|klinik|rs\b|rumah sakit|puskesmas|telp|telepon|hp\b|resep\b|iter\b|paraf|ttd)/i;
const SIGNA_LINE = /^(?:s|sig|signa)\.?\s+\S/i;
const DOSAGE_HINT =
  /(\d\s*(?:x|×|kali)\s*\d|\d\s*d\.?\s*d\.?\s*\d|\b\d\s*(?:x|kali)\s*(?:sehari|per hari)|\bsehari\b|\bp\.?\s?c\.?|\ba\.?\s?c\.?|\bh\.?\s?s\.?|\bp\.?\s?r\.?\s?n\.?|\b(?:pagi|siang|sore|malam)\b|\bjam\s*\d|\bpukul\s*\d|\bbila perlu\b)/i;
const STRENGTH_RE = /(\d+(?:[.,]\d+)?)\s?(mg|mcg|µg|g|iu|%)(?![a-z])/i;

function splitItems(text: string): { chunks: string[]; ignored: string[] } {
  const cleaned = text
    .replace(/\r\n?/g, "\n")
    // "R/" or "Rx" starts a new item, even mid-line.
    .replace(/(?:^|\s)(?:R\s*\/|Rx\b)\.?\s*/g, "\n@@R ")
    .replace(/;\s*/g, "\n");
  const lines = cleaned.split("\n").map((l) => l.trim()).filter(Boolean);
  const hasRecipeMarkers = lines.some((l) => l.startsWith("@@R "));

  const chunks: string[] = [];
  const ignored: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(/^@@R\s*/, "").replace(/^\d{1,2}[.)]\s+/, "").replace(/^[-•*]\s*/, "").trim();
    if (!line) continue;
    const startsItem = raw.startsWith("@@R ");
    if (!startsItem && HEADER_LINE.test(line) && !SIGNA_LINE.test(line)) {
      ignored.push(line);
      continue;
    }
    const hasDrug = findDrugMentions(normalizeIndonesian(line).text).drugs.length > 0 || STRENGTH_RE.test(line);
    // A signa line, or a dosage-only line, belongs to the item above it.
    const continuation = chunks.length > 0 && !startsItem && (SIGNA_LINE.test(line) || (!hasDrug && DOSAGE_HINT.test(line)) || (hasRecipeMarkers && !hasDrug));
    if (continuation) chunks[chunks.length - 1] += `\n${line}`;
    else if (startsItem || hasDrug || DOSAGE_HINT.test(line)) chunks.push(line);
    else ignored.push(line);
  }
  return { chunks: chunks.slice(0, MAX_ITEMS), ignored };
}

// ---------- One item ----------

function extractName(line: string, normalized: string): { name: string | null; generic: string | null } {
  const { drugs } = findDrugMentions(normalized);
  if (drugs[0]) {
    const written = drugs[0].matched;
    return { name: capitalizeWords(written), generic: drugs[0].canonical };
  }
  // Unknown drug: the words before the strength, amount or dosage.
  const head = line
    .split(/\n/)[0]
    .split(/\s(?=\d|no\.?\s|#)|,/i)[0]
    .replace(/[^A-Za-z\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => !/^(tab|tablet|kaps|kapsul|caps|sirup|syr|obat|minum)$/i.test(w))
    .slice(0, 3)
    .join(" ");
  return { name: head.length >= 3 ? capitalizeWords(head) : null, generic: null };
}

function readItem(source: string): PrescriptionItem {
  const dispensed = findDispensed(source);
  // Remove the dispensed amount so "No. 15" is never read as a time.
  const body = dispensed ? source.replace(dispensed.token, " ") : source;
  const normalized = normalizeIndonesian(body).text;
  // On a prescription the signa line(s) under "R/" say how to take the drug;
  // the R/ line itself holds name, strength and bottle size ("syr 60 ml"),
  // which must not be read as the dose.
  const rest = body.split("\n").slice(1);
  const signa = rest.join(" ").trim();
  const fromSigna = signa ? interpretDosage(signa.toLowerCase(), normalizeIndonesian(signa).text) : null;
  const dosage = fromSigna?.frequencyPerDay || fromSigna?.asNeeded ? fromSigna : interpretDosage(body.toLowerCase(), normalized);
  const time = parseTimeExpressions(signa ? normalizeIndonesian(signa).text : normalized);
  const { name, generic } = extractName(body, normalized);
  const strength = body.match(STRENGTH_RE);
  const durationDays = findDuration(normalized);

  const problems: string[] = [];
  let times: string[] = [];
  let timesSource: PrescriptionItem["timesSource"] = "none";
  if (time.times.length) {
    times = time.times.map((t) => t.time);
    timesSource = "explicit";
  } else if (dosage.suggestedTimes.length && !time.ambiguities.length) {
    times = dosage.suggestedTimes;
    timesSource = "suggested";
  }
  times = Array.from(new Set(times)).sort();

  let status: PrescriptionItemStatus = "ready";
  if (dosage.asNeeded) {
    status = "as_needed";
    times = [];
    timesSource = "none";
    problems.push("Diminum bila perlu, jadi tidak dijadwalkan sebagai pengingat rutin.");
  } else {
    if (!name) problems.push("Nama obat tidak terbaca.");
    if (time.ambiguities.length) problems.push(...time.ambiguities.map((a) => a.question));
    else if (!times.length) problems.push("Berapa kali sehari dan jam berapa obat ini diminum? Aturan pakainya tidak terbaca.");
    if (problems.length) status = "needs_info";
  }
  if (status === "ready" && dosage.quantity === null) problems.push("Jumlah per minum tidak tertulis; dianggap 1.");
  if (status === "ready" && timesSource === "suggested") {
    problems.push(`Jam ${times.join(", ")} WIB adalah saran berdasarkan aturan pakai; ubah bila perlu.`);
  }
  if (dosage.externalUse) problems.push("Pemakaian luar: jangan diminum.");
  if (/\bhabiskan\b/.test(normalized)) problems.push("Harus dihabiskan sesuai petunjuk dokter.");

  const glossary = [...dosage.glossary];
  if (dispensed && /[ivxlc]/i.test(dispensed.token.replace(/^no\.?\s*/i, ""))) {
    glossary.push({ token: dispensed.token, meaning: `jumlah ${dispensed.value} (angka Romawi)`, origin: "numero" });
  }

  return {
    source: source.trim(),
    name,
    genericName: generic,
    strength: strength ? `${strength[1].replace(",", ".")} ${strength[2].toLowerCase()}` : null,
    quantityPerDose: dosage.quantity ?? 1,
    unit: dosage.unit ?? "tablet",
    times,
    timesSource,
    mealRelation: dosage.mealRelation,
    instructions: dosage.plain,
    // Only countable units become stock: "No. I" of a syrup is one bottle, not 1 ml.
    dispensed: dispensed && COUNTABLE_UNITS.has(dosage.unit ?? "tablet") ? dispensed.value : null,
    durationDays,
    externalUse: dosage.externalUse,
    status,
    problems,
    questions: time.ambiguities,
    glossary,
  };
}

/** Read a pasted prescription or medication list into schedulable items. */
export function parsePrescription(text: string): PrescriptionReading {
  const { chunks, ignored } = splitItems(text.slice(0, 2000));
  const items = chunks.map(readItem).filter((i) => i.name || i.instructions);
  return { items, ignoredLines: ignored, isPrescription: items.length > 0 };
}

/**
 * Quick check used by the scripted assistant: does a message look like a
 * pasted prescription (R/ markers, or two or more lines with dosage rules)?
 */
export function looksLikePrescription(text: string): boolean {
  if (/(?:^|\s)R\s*\/|\bresep\b.*\n/i.test(text)) return true;
  const lines = text.split(/\n|;/).filter((l) => DOSAGE_HINT.test(l) && (STRENGTH_RE.test(l) || findDrugMentions(normalizeIndonesian(l).text).drugs.length));
  return lines.length >= 2;
}

function capitalizeWords(s: string): string {
  return s.replace(/\b([a-z])/g, (c) => c.toUpperCase());
}
