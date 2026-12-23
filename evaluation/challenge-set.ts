/**
 * Hand-written challenge set for the Indonesian language layer.
 *
 * Each case targets ONE documented linguistic phenomenon (CheckList-style
 * behavioural testing, Ribeiro et al. 2020). Cases were written from grammar
 * and pharmacy-abbreviation references, not collected from users.
 *
 * What a pass rate here means: how many of the phenomena we documented the
 * system handles. It is NOT an estimate of real-world accuracy, because real
 * users' wording has a different (unknown) distribution.
 *
 * `knownLimitation: true` marks cases the current rules are expected to fail;
 * they stay in the set so the limitation is visible and measurable.
 */

export type Expected =
  | { type: "times"; times: string[] }
  | { type: "ambiguous"; options: string[] }
  | { type: "dosage"; frequencyPerDay?: number | null; quantity?: number | null; unit?: string | null; mealRelation?: "before" | "after" | "with" | null; asNeeded?: boolean }
  | { type: "redflag"; trigger: boolean }
  | { type: "normalized"; text: string }
  | { type: "drug"; canonical: string | null };

export type Category = "time" | "dosage" | "negation" | "normalization" | "drug-name";

export interface ChallengeCase {
  id: string;
  category: Category;
  phenomenon: string;
  input: string;
  expected: Expected;
  note: string;
  knownLimitation?: boolean;
}

const t = (...times: string[]): Expected => ({ type: "times", times });
const amb = (...options: string[]): Expected => ({ type: "ambiguous", options });
const rf = (trigger: boolean): Expected => ({ type: "redflag", trigger });
const norm = (text: string): Expected => ({ type: "normalized", text });
const drug = (canonical: string | null): Expected => ({ type: "drug", canonical });

let n = 0;
const c = (category: Category, phenomenon: string, input: string, expected: Expected, note: string, knownLimitation = false): ChallengeCase => ({
  id: `${category}-${String(++n).padStart(3, "0")}`, category, phenomenon, input, expected, note, ...(knownLimitation ? { knownLimitation } : {}),
});

export const CHALLENGE_SET: ChallengeCase[] = [
  // ---------------- TIME EXPRESSIONS ----------------
  c("time", "24-hour clock", "jam 08:00", t("08:00"), "Explicit HH:mm."),
  c("time", "24-hour clock", "pukul 20.30", t("20:30"), "Indonesian writes the hour-minute separator as a dot."),
  c("time", "24-hour clock", "jam 07.00 dan 19.00", t("07:00", "19:00"), "Two explicit times."),
  c("time", "24-hour clock", "pukul 21", t("21:00"), "Hour ≥13 is unambiguous without minutes."),
  c("time", "period word", "jam 8 malam", t("20:00"), "\"malam\" shifts 6–11 to PM."),
  c("time", "period word", "jam 7 pagi", t("07:00"), "\"pagi\" keeps AM."),
  c("time", "period word", "jam 1 siang", t("13:00"), "\"siang\" 1–4 means PM (13–16)."),
  c("time", "period word", "jam 11 siang", t("11:00"), "\"siang\" 10–12 stays as is: 11 siang is late morning."),
  c("time", "period word", "jam 4 sore", t("16:00"), "\"sore\" = afternoon, PM."),
  c("time", "period word", "jam 12 malam", t("00:00"), "\"jam 12 malam\" is midnight."),
  c("time", "period word", "jam 2 malam", t("02:00"), "\"malam\" with 1–4 means after midnight, not 14:00."),
  c("time", "period word", "jam 4 subuh", t("04:00"), "\"subuh\" used as a period word = early morning."),
  c("time", "period word", "8 malam", t("20:00"), "Bare number + period without \"jam\"."),
  c("time", "number words", "jam tujuh malam", t("19:00"), "Number word normalized to digit first."),
  c("time", "number words", "jam sepuluh pagi", t("10:00"), "\"sepuluh\" → 10."),
  c("time", "colloquial spelling", "jm 9 mlm", t("21:00"), "Abbreviated \"jam\" and \"malam\"."),
  c("time", "colloquial spelling", "jam 6 pgi", t("06:00"), "\"pgi\" → pagi."),
  c("time", "setengah N", "setengah 9 pagi", t("08:30"), "\"setengah 9\" = 08:30 (half an hour BEFORE 9), unlike English \"half nine\"."),
  c("time", "setengah N", "jam setengah 7 malam", t("18:30"), "With period word: 18:30, not 19:30."),
  c("time", "setengah N", "jam setengah tujuh mlm", t("18:30"), "Combined with number word and colloquial spelling."),
  c("time", "setengah N", "setengah 1 siang", t("12:30"), "\"setengah 1 siang\" = 12:30."),
  c("time", "setengah N", "setengah 9 malam dan setengah 8 pagi", t("07:30", "20:30"), "Two setengah expressions."),
  c("time", "kurang", "jam 8 kurang seperempat pagi", t("07:45"), "\"kurang seperempat\" = quarter to."),
  c("time", "kurang", "jam 9 kurang 10 malam", t("20:50"), "\"kurang 10 (menit)\" = 10 minutes to."),
  c("time", "lewat/lebih", "jam 7 lewat 15 malam", t("19:15"), "\"lewat\" = past."),
  c("time", "lewat/lebih", "jam 6 lebih seperempat pagi", t("06:15"), "\"lebih seperempat\" = quarter past."),
  c("time", "lewat/lebih", "jam 10 lewat 5 menit pagi", t("10:05"), "With the word \"menit\"."),
  c("time", "coordination ellipsis", "jam 8 pagi dan malam", t("08:00", "20:00"), "One hour shared by two period words."),
  c("time", "coordination ellipsis", "jam 6 pagi sama sore", t("06:00", "18:00"), "\"sama\" as informal \"dan\"."),
  c("time", "24h consistency", "jam 7 dan 19", t("07:00", "19:00"), "A 24-hour number elsewhere makes bare \"7\" mean 07:00."),
  c("time", "prayer anchor", "habis maghrib", t("18:15"), "Prayer time as time anchor; \"habis\" = after (+15 min, approximate)."),
  c("time", "prayer anchor", "abis magrib", t("18:15"), "Colloquial \"abis\" and spelling \"magrib\"."),
  c("time", "prayer anchor", "sesudah subuh", t("04:45"), "Subuh ≈ 04:30 WIB."),
  c("time", "prayer anchor", "sebelum isya", t("19:00"), "\"sebelum\" = 15 min before."),
  c("time", "prayer anchor", "setelah sholat dzuhur", t("12:15"), "Variant spellings sholat/dzuhur normalize to zuhur."),
  c("time", "prayer anchor", "habis ashar", t("15:30"), "ashar → asar."),
  c("time", "meal anchor", "sesudah sarapan", t("07:30"), "Meal anchors are approximate."),
  c("time", "meal anchor", "sebelum makan siang", t("11:30"), "30 min before lunch."),
  c("time", "meal anchor", "habis makan malam", t("19:30"), "After dinner."),
  c("time", "sleep anchor", "sebelum tidur", t("21:00"), "Conventional bedtime 21:00."),
  c("time", "period alone", "tiap pagi", t("07:00"), "Period word without a clock time."),
  c("time", "period alone", "setiap sore", t("16:00"), "\"sore\" alone → 16:00."),
  c("time", "ambiguity", "jam 7", amb("07:00", "19:00"), "12-hour clock with no period: must ask."),
  c("time", "ambiguity", "minum obat jam 8", amb("08:00", "20:00"), "Same, inside a sentence."),
  c("time", "ambiguity", "tiap malam", amb("19:00", "21:00"), "\"malam\" alone spans 18:00–24:00: ask."),
  c("time", "ambiguity", "jam 12", amb("12:00", "00:00"), "Noon or midnight."),
  c("time", "non-time", "selamat pagi, saya mau tanya", t(), "Greeting is not a schedule."),
  c("time", "non-time", "selamat malam dok", t(), "Greeting."),
  c("time", "non-time", "antibiotik diminum selama 5 hari", t(), "Duration, not a time of day."),
  c("time", "non-time", "dosisnya 500 mg", t(), "Strength numbers are not hours."),
  c("time", "frequency", "3x sehari sesudah makan", t("07:00", "12:00", "19:00"), "Frequency + meal relation → conventional meal times."),
  c("time", "frequency", "2 kali sehari", t("07:00", "19:00"), "Every 12 hours."),
  c("time", "frequency", "sehari 3 kali", t("06:00", "14:00", "22:00"), "Inverted order; no meal relation → every 8 hours."),
  c("time", "relative", "nanti sore jam 5", t("17:00"), "Period word BEFORE the clock time (\"sore jam 5\").", true),
  c("time", "relative", "2 jam lagi", t(), "Relative time from now is not a daily schedule; the rules ignore it.", false),
  c("time", "frequency", "tiap 8 jam", t("06:00", "14:00", "22:00"), "Interval phrasing \"tiap N jam\" is not yet handled.", true),
  c("time", "prayer anchor", "ba'da isya", t("19:30"), "Arabic loan \"ba'da\" (after) with apostrophe is not normalized.", true),

  // ---------------- PRESCRIPTION SHORTHAND (SIGNA) ----------------
  c("dosage", "Latin signa", "S 3 dd 1 tab p.c.", { type: "dosage", frequencyPerDay: 3, quantity: 1, unit: "tablet", mealRelation: "after" }, "ter de die, post coenam."),
  c("dosage", "Latin signa", "2 dd 1 caps a.c.", { type: "dosage", frequencyPerDay: 2, quantity: 1, unit: "kapsul", mealRelation: "before" }, "ante coenam = before meals."),
  c("dosage", "Latin signa", "3 dd 1/2 tab", { type: "dosage", frequencyPerDay: 3, quantity: 0.5, unit: "tablet" }, "Half tablet."),
  c("dosage", "Latin signa", "1 dd 1 tab h.s.", { type: "dosage", frequencyPerDay: 1, quantity: 1, unit: "tablet" }, "hora somni = at bedtime."),
  c("dosage", "Latin signa", "1 tab prn", { type: "dosage", quantity: 1, unit: "tablet", asNeeded: true }, "pro re nata = as needed (no schedule)."),
  c("dosage", "Latin signa", "1 tab s.o.s", { type: "dosage", asNeeded: true }, "si opus sit = if needed."),
  c("dosage", "Latin signa", "3 dd 1 cth", { type: "dosage", frequencyPerDay: 3, quantity: 1, unit: "sendok teh (5 ml)" }, "cochlear theae = teaspoon."),
  c("dosage", "Latin signa", "3 dd 1 C", { type: "dosage", frequencyPerDay: 3, quantity: 1, unit: "sendok makan (15 ml)" }, "C (cochlear) = tablespoon."),
  c("dosage", "Latin signa", "2 dd 2 gtt", { type: "dosage", frequencyPerDay: 2, quantity: 2, unit: "tetes" }, "guttae = drops."),
  c("dosage", "Latin signa", "3 dd 1 pulv d.c.", { type: "dosage", frequencyPerDay: 3, quantity: 1, unit: "bungkus", mealRelation: "with" }, "pulvis = powder packet; durante coenam = with meals."),
  c("dosage", "Latin signa", "Sig. 2 d.d. 1 tab", { type: "dosage", frequencyPerDay: 2, quantity: 1, unit: "tablet" }, "Dotted \"d.d.\"."),
  c("dosage", "Indonesian shorthand", "3x1 sesudah makan", { type: "dosage", frequencyPerDay: 3, quantity: 1, mealRelation: "after" }, "N×M = N times a day, M each."),
  c("dosage", "Indonesian shorthand", "2x1/2 tablet", { type: "dosage", frequencyPerDay: 2, quantity: 0.5, unit: "tablet" }, "Fraction quantity."),
  c("dosage", "Indonesian shorthand", "1x1 pagi", { type: "dosage", frequencyPerDay: 1, quantity: 1 }, "Once daily."),
  c("dosage", "Indonesian shorthand", "3 x 1 tab", { type: "dosage", frequencyPerDay: 3, quantity: 1, unit: "tablet" }, "Spaces around x."),
  c("dosage", "Indonesian prose", "sehari 2 kali setengah tablet", { type: "dosage", frequencyPerDay: 2, quantity: 0.5, unit: "tablet" }, "\"setengah\" as quantity, not a time."),
  c("dosage", "Indonesian prose", "3x sehari 1 tablet abis mkn", { type: "dosage", frequencyPerDay: 3, quantity: 1, unit: "tablet", mealRelation: "after" }, "Colloquial \"abis mkn\" = sesudah makan."),
  c("dosage", "Indonesian prose", "diminum 2 kali sehari sebelum makan", { type: "dosage", frequencyPerDay: 2, mealRelation: "before" }, "Prose label text."),
  c("dosage", "Indonesian prose", "1 sendok teh 3 kali sehari", { type: "dosage", frequencyPerDay: 3, quantity: 1, unit: "sendok teh (5 ml)" }, "Unit as full words."),
  c("dosage", "Indonesian prose", "bila perlu 1 tablet", { type: "dosage", quantity: 1, unit: "tablet", asNeeded: true }, "\"bila perlu\" = prn."),
  c("dosage", "Indonesian prose", "minum ½ tablet 1x sehari", { type: "dosage", frequencyPerDay: 1, quantity: 0.5, unit: "tablet" }, "Unicode ½."),
  c("dosage", "Indonesian prose", "kalau demam minum 1 tablet", { type: "dosage", quantity: 1, unit: "tablet", asNeeded: true }, "Conditional \"kalau demam\" implies as-needed use.", true),
  c("dosage", "Indonesian prose", "minum dua tablet sekaligus", { type: "dosage", quantity: 2, unit: "tablet" }, "Number word as quantity."),
  c("dosage", "Indonesian prose", "4 dd 1 tab", { type: "dosage", frequencyPerDay: 4, quantity: 1, unit: "tablet" }, "Four times daily."),
  c("dosage", "Latin signa", "1 dd 1 tab mane", { type: "dosage", frequencyPerDay: 1, quantity: 1, unit: "tablet" }, "mane = morning."),

  // ---------------- NEGATION & SCOPE (RED FLAGS) ----------------
  c("negation", "plain red flag", "saya sesak napas", rf(true), "Baseline emergency phrase."),
  c("negation", "plain red flag", "dada saya sakit banget", rf(true), "Intensifier \"banget\"."),
  c("negation", "plain red flag", "ibu saya pingsan", rf(true), "Third person."),
  c("negation", "colloquial", "sy sesek nafas", rf(true), "sesek → sesak, nafas → napas."),
  c("negation", "colloquial", "gk bisa napas", rf(true), "\"gk bisa napas\" = cannot breathe (negation is PART of the symptom)."),
  c("negation", "colloquial", "napas berat bgt dari tadi", rf(true), "\"napas berat\" = laboured breathing."),
  c("negation", "colloquial", "dada nyesek", rf(true), "Javanese-influenced \"nyesek\"."),
  c("negation", "colloquial", "muka saya bengkak setelah minum obat", rf(true), "Possible anaphylaxis, noun-first order."),
  c("negation", "colloquial", "kayaknya kebanyakan minum obat", rf(true), "\"kebanyakan minum obat\" = overdose."),
  c("negation", "colloquial", "tiba2 semaput", rf(true), "\"semaput\" (Javanese loan) = pingsan."),
  c("negation", "colloquial", "sesaaak banget", rf(true), "Elongated \"sesak\" + intensifier, without \"napas\"."),
  c("negation", "negation", "saya tidak sesak napas", rf(false), "\"tidak\" negates the symptom."),
  c("negation", "negation", "saya gak sesak napas kok", rf(false), "Colloquial negator \"gak\" + particle \"kok\"."),
  c("negation", "negation", "nggak nyeri dada", rf(false), "\"nggak\" → tidak."),
  c("negation", "negation", "bukan nyeri dada, cuma pegal", rf(false), "\"bukan\" contrastive negation."),
  c("negation", "negation", "belum pernah pingsan", rf(false), "\"belum pernah\" with filler word."),
  c("negation", "negation", "tanpa sesak napas", rf(false), "\"tanpa\" = without."),
  c("negation", "negation", "sudah tidak sesak napas lagi", rf(false), "\"sudah tidak ... lagi\" = no longer."),
  c("negation", "negation", "tidak terlalu sesak napas", rf(false), "Degree word between negator and symptom."),
  c("negation", "scope boundary", "tidak sesak napas tapi dada sakit", rf(true), "\"tapi\" ends the negation scope; chest pain remains."),
  c("negation", "scope boundary", "gak pingsan, tapi kejang", rf(true), "Comma + tapi."),
  c("negation", "scope boundary", "tidak demam. sesak napas sejak pagi", rf(true), "Sentence boundary."),
  c("negation", "scope boundary", "tidak batuk dan sesak napas", rf(true), "Coordination: does \"tidak\" scope over both? Ambiguous; we choose the safe reading (alarm)."),
  c("negation", "hypothetical", "kalau sesak napas harus gimana?", rf(true), "Hypothetical still shows emergency info (conservative policy)."),
  c("negation", "hypothetical", "apa obat ini bisa bikin pingsan?", rf(true), "Question about a side effect; conservative alarm."),
  c("negation", "negated self-harm", "saya tidak ingin bunuh diri", rf(true), "Self-harm resources shown even when negated (by design)."),
  c("negation", "no red flag", "agak pusing sedikit", rf(false), "Low intensity non-emergency."),
  c("negation", "no red flag", "jadwal obat hari ini apa", rf(false), "Ordinary question."),
  c("negation", "no red flag", "obat sesak saya habis", rf(false), "\"obat sesak\" names a medicine category, not a symptom.", false),
  c("negation", "double negation", "bukannya tidak sesak, tapi memang sesak napas", rf(true), "Double negation + contrast."),
  c("negation", "negation distance", "tidak, saya sesak napas", rf(true), "\"tidak\" answers a question; comma breaks scope."),
  c("negation", "post-posed negation", "sesak napas? tidak kok", rf(false), "Elliptical answer: the negator FOLLOWS the symptom. The rules only look left of the phrase.", true),

  // ---------------- NORMALIZATION ----------------
  c("normalization", "abbreviation", "udh minum obat", norm("sudah minum obat"), "udh → sudah."),
  c("normalization", "abbreviation", "blm minum", norm("belum minum"), "blm → belum."),
  c("normalization", "abbreviation", "sy gk tau", norm("saya tidak tahu"), "Three replacements; tau → tahu."),
  c("normalization", "negator variants", "nggak ngga enggak ga", norm("tidak tidak tidak tidak"), "All informal negators map to \"tidak\"."),
  c("normalization", "elongation", "sesaaak bangeeet", norm("sesak banget"), "Expressive letter repetition collapsed."),
  c("normalization", "number words", "jam tujuh", norm("jam 7"), "Number word → digit."),
  c("normalization", "number words", "dua belas", norm("12"), "\"dua belas\" = 12."),
  c("normalization", "number words", "dua puluh satu", norm("21"), "Compound number."),
  c("normalization", "regional", "abis magrib", norm("habis maghrib"), "Spelling variants of prayer names."),
  c("normalization", "regional", "mules", norm("mulas"), "Javanese-influenced form."),
  c("normalization", "preservation", "setengah 9", norm("setengah 9"), "\"setengah\" is NOT converted to a number here; the time parser needs it."),
  c("normalization", "preservation", "minum sekali sehari", norm("minum sekali sehari"), "\"sekali\" (once / very) is left as is."),
  c("normalization", "phrase", "kebanyakan minum obat", norm("kelebihan dosis"), "Multi-word idiom → clinical phrase."),
  c("normalization", "reduplication", "tiba2", norm("tiba-tiba"), "Digit 2 marks reduplication in informal writing.", true),

  // ---------------- DRUG NAMES ACROSS SPELLINGS ----------------
  c("drug-name", "x → ks", "amoxicillin", drug("amoksisilin"), "English INN vs Indonesian spelling."),
  c("drug-name", "identity", "amoksisilin", drug("amoksisilin"), "Indonesian spelling."),
  c("drug-name", "c → s", "cetirizine", drug("setirizin"), "c before i → s; final -e dropped."),
  c("drug-name", "c → k", "captopril", drug("kaptopril"), "c before a → k."),
  c("drug-name", "c → s / x → ks", "ciprofloxacin", drug("siprofloksasin"), "Two rules in one word."),
  c("drug-name", "ph → f", "chlorpheniramine", drug("klorfeniramin"), "ch → k, ph → f."),
  c("drug-name", "th → t", "methylprednisolone", drug("metilprednisolon"), "th → t, y → i."),
  c("drug-name", "final -e", "amlodipine", drug("amlodipin"), "Final silent -e dropped."),
  c("drug-name", "final -e", "omeprazole", drug("omeprazol"), "Same rule."),
  c("drug-name", "double consonant", "allopurinol", drug("alopurinol"), "ll → l."),
  c("drug-name", "y → i", "hydrochlorothiazide", drug("hidroklorotiazid"), "y → i, ch → k, th → t."),
  c("drug-name", "-ic acid → asam -at", "mefenamic acid", drug("asam mefenamat"), "Morphological adaptation + word order."),
  c("drug-name", "salt order", "diclofenac sodium", drug("natrium diklofenak"), "\"X sodium\" → \"natrium X\"."),
  c("drug-name", "typo", "amoxcillin", drug("amoksisilin"), "Missing letter: edit distance 1 on the phonetic key."),
  c("drug-name", "typo", "metformim", drug("metformin"), "Keyboard slip."),
  c("drug-name", "typo", "paracetamool", drug("parasetamol"), "Doubled vowel collapses."),
  c("drug-name", "in sentence", "saya alergi cefixime", drug("sefiksim"), "Name found inside a sentence."),
  c("drug-name", "dexa", "dexamethasone", drug("deksametason"), "x → ks, th → t, final -e."),
  c("drug-name", "lay term", "obat darah tinggi", drug(null), "Category, not a name: the system asks for the specific name."),
  c("drug-name", "false friend", "mama", drug(null), "Short common words must not match."),
  c("drug-name", "false friend", "makan", drug(null), "Common word."),
  c("drug-name", "brand name", "panadol", drug("parasetamol"), "Brand names are intentionally NOT included (no real brands in a portfolio project).", true),
  c("drug-name", "abbreviation", "PCT 500", drug("parasetamol"), "Pharmacy abbreviation PCT not covered.", true),
];
