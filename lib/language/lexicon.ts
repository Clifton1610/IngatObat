/**
 * Hand-built lexicon of colloquial / abbreviated Indonesian ("bahasa chat")
 * mapped to standard forms (KBBI spelling where one exists).
 *
 * Scope: words that matter for medication and symptom messages. This is a
 * small curated list, not a general-purpose slang dictionary.
 */
export const COLLOQUIAL_LEXICON: Record<string, string> = {
  // Aspect / negation (crucial for meaning)
  udh: "sudah",
  tau: "tahu", udah: "sudah", dah: "sudah", sdh: "sudah", uda: "sudah",
  blm: "belum", blum: "belum", lom: "belum",
  gk: "tidak", gak: "tidak", ga: "tidak", nggak: "tidak", ngga: "tidak", enggak: "tidak", engga: "tidak",
  ndak: "tidak", tdk: "tidak", tak: "tidak",
  bkn: "bukan",
  // Time and sequence
  td: "tadi", tdi: "tadi",
  abis: "habis", abs: "habis",
  ntar: "nanti", nnt: "nanti", ntr: "nanti",
  skrg: "sekarang", skrng: "sekarang",
  bsk: "besok", besuk: "besok",
  sblm: "sebelum", sebelom: "sebelum",
  ssdh: "sesudah", stlh: "setelah", stelah: "setelah",
  mlm: "malam", malem: "malam",
  pgi: "pagi", pg: "pagi",
  sre: "sore",
  jm: "jam", mnt: "menit",
  // Prayer-time spelling variants -> one form each
  magrib: "maghrib", mahrib: "maghrib", mgrb: "maghrib",
  isyak: "isya", isa: "isya",
  dzuhur: "zuhur", duhur: "zuhur", lohor: "zuhur", dhuhur: "zuhur",
  ashar: "asar", azar: "asar",
  shubuh: "subuh", subu: "subuh",
  // Pronouns and function words
  sy: "saya", aku: "saya", gue: "saya", gw: "saya", gua: "saya",
  yg: "yang", dg: "dengan", dgn: "dengan", sm: "sama", ama: "sama",
  jg: "juga", aja: "saja", aj: "saja", krn: "karena", karna: "karena",
  tp: "tapi", tpi: "tapi", klo: "kalau", kalo: "kalau", kl: "kalau",
  lg: "lagi", bs: "bisa", bgt: "banget", bngt: "banget",
  // Content words
  mkn: "makan", maem: "makan", mam: "makan", mamam: "makan",
  obt: "obat", mnm: "minum", minom: "minum",
  nafas: "napas", nafasnya: "napasnya",
  sesek: "sesak", sesek2: "sesak",
  semaput: "pingsan",
  mules: "mulas",
  pusing2: "pusing",
};

/** Two-word colloquial phrases normalized before single words. */
export const COLLOQUIAL_PHRASES: [RegExp, string][] = [
  [/\bnggak\s+sadar\b/g, "tidak sadar"],
  [/\bkebanyakan\s+minum\s+obat\b/g, "kelebihan dosis"],
  [/\bminum\s+obat\s+kebanyakan\b/g, "kelebihan dosis"],
];

/** Indonesian number words -> digits (used in time and dosage expressions). */
export const NUMBER_WORDS: Record<string, number> = {
  nol: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9,
  sepuluh: 10, sebelas: 11,
};
