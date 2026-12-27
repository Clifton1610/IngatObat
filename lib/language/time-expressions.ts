/**
 * Indonesian time-expression parser for medication schedules (WIB).
 *
 * Phenomena handled (see docs/linguistic-design.md):
 * - 12-hour clock + day-period words: "jam 8 malam" -> 20:00, "jam 1 siang" -> 13:00
 * - "setengah N" = half an hour BEFORE N: "setengah 9" -> 08:30 (not 09:30)
 * - "N lewat/lebih M", "N lebih seperempat", "N kurang seperempat/M (menit)"
 * - 24-hour notation with ":" or "." ("08.30", "20:00")
 * - prayer-time and meal/sleep anchors: "habis maghrib", "sebelum tidur",
 *   "sesudah makan siang" (approximate, the user is asked to confirm)
 * - day periods on their own: "tiap pagi" (07:00); "malam" alone is ambiguous
 * - frequency: "3x sehari", "2 kali sehari", "sehari 3 kali"
 * - greetings are not times: "selamat pagi"
 *
 * Input should be normalized first (normalizeIndonesian), so "jam tujuh mlm"
 * arrives as "jam 7 malam".
 */

export type TimeKind = "clock" | "anchor" | "period" | "frequency";

export interface ResolvedTime {
  time: string; // "HH:mm" WIB
  source: string; // the words this came from
  kind: TimeKind;
  approximate: boolean;
  explanation: string; // Indonesian, shown to the user
}

export interface TimeAmbiguity {
  source: string;
  options: string[];
  question: string; // Indonesian clarification question
  /** True for a 12-hour clock time without a period word ("jam 7"). */
  bareClock?: boolean;
}

export interface TimeParseResult {
  times: ResolvedTime[];
  ambiguities: TimeAmbiguity[];
  frequencyPerDay: number | null;
}

type Period = "pagi" | "siang" | "sore" | "petang" | "malam" | "dini hari" | "subuh";

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (h: number, m: number) => `${pad(((h % 24) + 24) % 24)}:${pad(m)}`;
const addMinutes = (hhmm: string, delta: number) => {
  const [h, m] = hhmm.split(":").map(Number);
  const total = (((h * 60 + m + delta) % 1440) + 1440) % 1440;
  return fmt(Math.floor(total / 60), total % 60);
};

const PERIOD_RE = "(pagi|siang|sore|petang|malam|dini hari|subuh)";

/**
 * Apply a day-period word to a 12-hour clock hour.
 * Returns null when the combination is ambiguous or contradictory.
 */
export function applyPeriod(hour: number, period: Period | null): number[] {
  if (period === null) {
    if (hour === 0) return [0];
    if (hour >= 13) return [hour];
    return hour === 12 ? [12, 0] : [hour, hour + 12]; // ambiguous 12-hour time
  }
  switch (period) {
    case "pagi":
      return hour >= 1 && hour <= 11 ? [hour] : hour === 12 ? [0, 12] : [hour];
    case "siang":
      return hour >= 10 && hour <= 12 ? [hour] : hour >= 1 && hour <= 4 ? [hour + 12] : [hour];
    case "sore":
    case "petang":
      return hour >= 1 && hour <= 7 ? [hour + 12] : [hour];
    case "malam":
      if (hour >= 6 && hour <= 11) return [hour + 12];
      if (hour === 12) return [0];
      if (hour >= 1 && hour <= 4) return [hour]; // "jam 1 malam" = 01:00
      return [hour];
    case "dini hari":
    case "subuh":
      return [hour];
  }
}

const PERIOD_LABEL: Record<string, string> = {
  pagi: "pagi", siang: "siang", sore: "sore", petang: "sore", malam: "malam", "dini hari": "dini hari", subuh: "subuh",
};

/** Approximate anchors (WIB, Jakarta). Prayer times shift through the year and by city. */
const PRAYER_ANCHORS: Record<string, string> = {
  subuh: "04:30",
  zuhur: "12:00",
  asar: "15:15",
  maghrib: "18:00",
  isya: "19:15",
};
const MEAL_ANCHORS: [RegExp, string, string][] = [
  [/makan pagi|sarapan/, "07:00", "sarapan"],
  [/makan siang/, "12:00", "makan siang"],
  [/makan malam/, "19:00", "makan malam"],
];

const AFTER_WORDS = "habis|sesudah|setelah|selesai|bakda";
const BEFORE_WORDS = "sebelum|menjelang";

interface Span {
  start: number;
  end: number;
}

export function parseTimeExpressions(normalized: string): TimeParseResult {
  const text = ` ${normalized} `;
  const taken: Span[] = [];
  const times: ResolvedTime[] = [];
  const ambiguities: TimeAmbiguity[] = [];
  let frequencyPerDay: number | null = null;

  const free = (s: number, e: number) => !taken.some((t) => s < t.end && e > t.start);
  const take = (s: number, e: number) => taken.push({ start: s, end: e });

  // Set when the writer uses unambiguous 24-hour notation ("19", "08.00").
  let uses24h = false;
  const emit = (hours: number[], minute: number, source: string, period: string | null, base: string) => {
    if (hours.length === 1 && !period && (hours[0] >= 13 || /\b0\d[:.]/.test(source))) uses24h = true;
    if (hours.length === 1) {
      times.push({
        time: fmt(hours[0], minute),
        source,
        kind: "clock",
        approximate: false,
        explanation: base + (period ? ` + "${PERIOD_LABEL[period]}"` : ""),
      });
    } else {
      const options = hours.map((h) => fmt(h, minute));
      ambiguities.push({
        source,
        options,
        bareClock: period === null,
        question: `"${source}" maksudnya ${options[0]} atau ${options[1]}? Tambahkan "pagi", "siang", "sore", atau "malam".`,
      });
    }
  };

  const scan = (re: RegExp, fn: (m: RegExpExecArray) => void) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const start = m.index;
      const end = start + m[0].length;
      if (!free(start, end)) continue;
      fn(m);
      take(start, end);
    }
  };

  const P = `(?:\\s+${PERIOD_RE})?`;

  // 0. Coordination ellipsis: "jam 8 pagi dan malam" -> 08:00 and 20:00
  //    (the hour is shared by both period words).
  scan(new RegExp(`\\b(?:jam|pukul)\\s+(\\d{1,2})(?:[.:](\\d{2}))?\\s+(pagi|siang|sore)\\s+(?:dan|sama|&)\\s+(siang|sore|malam)\\b`, "g"), (m) => {
    const h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    if (h < 1 || h > 12 || min > 59) return;
    emit(applyPeriod(h, m[3] as Period), min, m[0].trim(), m[3], `jam ${h} (dipakai untuk kedua kata waktu)`);
    emit(applyPeriod(h, m[4] as Period), min, m[0].trim(), m[4], `jam ${h} (dipakai untuk kedua kata waktu)`);
  });

  // 1. "N kurang seperempat" / "N kurang M (menit)" -> (N-1):(60-M)
  scan(new RegExp(`\\b(?:jam|pukul)\\s+(\\d{1,2})\\s+kurang\\s+(seperempat|\\d{1,2})(?:\\s+menit)?${P}`, "g"), (m) => {
    const n = Number(m[1]);
    const minus = m[2] === "seperempat" ? 15 : Number(m[2]);
    if (n > 24 || minus <= 0 || minus >= 60) return;
    const period = (m[3] as Period) ?? null;
    const prev = n - 1;
    const hours = prev === 0 ? (period ? applyPeriod(12, period) : [0, 12]) : applyPeriod(prev, period);
    emit(hours, 60 - minus, m[0].trim(), period, `jam ${n} kurang ${minus} menit`);
  });

  // 2. "N lewat/lebih M (menit)" / "N lebih seperempat" -> N:M
  scan(new RegExp(`\\b(?:jam|pukul)\\s+(\\d{1,2})\\s+(?:lewat|lebih)\\s+(seperempat|\\d{1,2})(?:\\s+menit)?${P}`, "g"), (m) => {
    const n = Number(m[1]);
    const plus = m[2] === "seperempat" ? 15 : Number(m[2]);
    if (n > 23 || plus >= 60) return;
    const period = (m[3] as Period) ?? null;
    emit(applyPeriod(n, period), plus, m[0].trim(), period, `jam ${n} lewat ${plus} menit`);
  });

  // 3. "setengah N" = (N-1):30. Indonesian (like Dutch "half negen") counts toward the next hour.
  scan(new RegExp(`\\b(?:(?:jam|pukul)\\s+)?setengah\\s+(\\d{1,2})(?!\\s*(?:tablet|kapsul|sendok|ml|bungkus|jam\\b))${P}`, "g"), (m) => {
    const n = Number(m[1]);
    if (n < 1 || n > 24) return;
    const prev = n - 1;
    const period = (m[2] as Period) ?? null;
    const hours = prev === 0 ? (period ? applyPeriod(12, period) : [0, 12]) : applyPeriod(prev, period);
    emit(hours, 30, m[0].trim(), period, `"setengah ${n}" = setengah jam sebelum pukul ${n}`);
  });

  // 4. Explicit minutes: "jam 8.30 malam", "08:00", "20.00"
  scan(new RegExp(`(?:\\b(?:jam|pukul)\\s+)?\\b(\\d{1,2})[:.](\\d{2})\\b${P}`, "g"), (m) => {
    const raw = m[1];
    const h = Number(raw);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return;
    const period = (m[3] as Period) ?? null;
    // Zero-padded hours ("08.30") and hours >= 13 are read as 24-hour time.
    const hours = raw.length === 2 && raw.startsWith("0") ? [h] : applyPeriod(h, period);
    emit(hours, min, m[0].trim(), period, `pukul ${raw}:${m[2]}`);
  });

  // 5. "jam N (period)" or "N malam" (a bare number needs a period word)
  scan(new RegExp(`\\b(?:jam|pukul)\\s+(\\d{1,2})(?![\\d:./]|\\s*(?:x|kali|tablet|kapsul|mg|ml)\\b)${P}`, "g"), (m) => {
    const h = Number(m[1]);
    if (h > 24) return;
    const period = (m[2] as Period) ?? null;
    emit(applyPeriod(h === 24 ? 0 : h, period), 0, m[0].trim(), period, `jam ${h}`);
  });
  // 5b. "jam 7 dan 19": a later bare 24-hour number in a list of clock times.
  if (/\b(?:jam|pukul)\b/.test(text)) {
    scan(/(?:\bdan|\bsama|,)\s*(1[3-9]|2[0-3])\b(?![:.\d])/g, (m) => {
      emit([Number(m[1])], 0, m[0].replace(/^(dan|sama|,)\s*/, "").trim(), null, `pukul ${m[1]}`);
    });
  }
  // "8 malam" (bare number + period); not "selama 3 malam" (a duration).
  scan(new RegExp(`(?<!selama\\s)\\b(\\d{1,2})\\s+${PERIOD_RE}\\b`, "g"), (m) => {
    const h = Number(m[1]);
    if (h < 1 || h > 12) return;
    const period = m[2] as Period;
    emit(applyPeriod(h, period), 0, m[0].trim(), period, `${h}`);
  });

  // 6. Frequency: "3x sehari", "3 kali sehari", "sehari 3 kali", "3x1" (prescription style)
  scan(/\b(\d)\s*(?:x|kali)\s*(?:sehari|per hari|dalam sehari|tiap hari|setiap hari|1 hari)\b/g, (m) => {
    frequencyPerDay = Number(m[1]);
  });
  scan(/\bsehari\s*(\d)\s*(?:x|kali)\b/g, (m) => {
    frequencyPerDay = Number(m[1]);
  });

  // 7. Anchors: prayer times, meals, sleep (approximate)
  scan(new RegExp(`\\b(?:(${AFTER_WORDS}|${BEFORE_WORDS}|waktu|saat|pas)\\s+)?(?:salat\\s+|sholat\\s+|shalat\\s+)?(subuh|zuhur|asar|maghrib|isya)\\b`, "g"), (m) => {
    const rel = m[1] ?? "";
    const base = PRAYER_ANCHORS[m[2]];
    const offset = new RegExp(`^(${AFTER_WORDS})$`).test(rel) ? 15 : new RegExp(`^(${BEFORE_WORDS})$`).test(rel) ? -15 : 0;
    times.push({
      time: addMinutes(base, offset),
      source: m[0].trim(),
      kind: "anchor",
      approximate: true,
      explanation: `perkiraan waktu ${m[2]} di Jakarta (±${base} WIB)${offset > 0 ? " + 15 menit" : offset < 0 ? " − 15 menit" : ""}; waktu salat bergeser sepanjang tahun`,
    });
  });
  for (const [re, base, label] of MEAL_ANCHORS) {
    scan(new RegExp(`\\b(?:(${AFTER_WORDS}|${BEFORE_WORDS}|waktu|saat|pas)\\s+)?(?:${re.source})\\b`, "g"), (m) => {
      const rel = m[1] ?? "";
      const offset = new RegExp(`^(${AFTER_WORDS})$`).test(rel) ? 30 : new RegExp(`^(${BEFORE_WORDS})$`).test(rel) ? -30 : 0;
      times.push({
        time: addMinutes(base, offset),
        source: m[0].trim(),
        kind: "anchor",
        approximate: true,
        explanation: `perkiraan jam ${label} (${base})${offset > 0 ? " + 30 menit" : offset < 0 ? " − 30 menit" : ""}`,
      });
    });
  }
  scan(/\bsebelum tidur\b/g, (m) => {
    times.push({ time: "21:00", source: m[0], kind: "anchor", approximate: true, explanation: "perkiraan sebelum tidur (21:00)" });
  });
  scan(/\b(?:bangun tidur|setelah bangun)\b/g, (m) => {
    times.push({ time: "05:30", source: m[0], kind: "anchor", approximate: true, explanation: "perkiraan setelah bangun tidur (05:30)" });
  });

  // 8. Day periods on their own. Greetings ("selamat pagi") and durations
  //    ("selama 3 malam") are not schedules.
  scan(/\bselamat\s+(pagi|siang|sore|malam)\b/g, () => {});
  scan(/\bselama\s+\d+\s+(?:hari|malam|minggu|bulan)\b/g, () => {});
  scan(/\b(?:(?:tiap|setiap|di|pada|waktu|saat|pas)\s+)?(pagi|siang|sore|malam)(?:\s+hari)?\b/g, (m) => {
    const p = m[1];
    if (p === "malam") {
      ambiguities.push({
        source: m[0].trim(),
        options: ["19:00", "21:00"],
        question: `"${m[0].trim()}" maksudnya jam berapa? Misalnya 19:00 (sesudah makan malam) atau 21:00 (sebelum tidur).`,
      });
      return;
    }
    const base = p === "pagi" ? "07:00" : p === "siang" ? "12:00" : "16:00";
    times.push({ time: base, source: m[0].trim(), kind: "period", approximate: true, explanation: `"${p}" tanpa jam: perkiraan ${base}` });
  });

  // Clock-style consistency: if the writer uses 24-hour times elsewhere in the
  // message ("jam 7 dan 19"), a bare "7" is read as 07:00, not ambiguous.
  for (const a of [...ambiguities]) {
    if (!uses24h || !a.bareClock) continue;
    ambiguities.splice(ambiguities.indexOf(a), 1);
    times.push({
      time: a.options[0],
      source: a.source,
      kind: "clock",
      approximate: false,
      explanation: "dibaca sebagai format 24 jam karena pesan juga memakai jam 24-an",
    });
  }

  // De-duplicate identical times, keeping the most precise source.
  const byTime = new Map<string, ResolvedTime>();
  for (const t of times) {
    const prev = byTime.get(t.time);
    if (!prev || (prev.approximate && !t.approximate)) byTime.set(t.time, t);
  }
  return {
    times: Array.from(byTime.values()).sort((a, b) => a.time.localeCompare(b.time)),
    ambiguities,
    frequencyPerDay,
  };
}

/** Conventional reminder times for "N kali sehari" when no explicit times are given. */
export function conventionalTimes(frequency: number, meal: "before" | "after" | "with" | null): string[] {
  const mealBased: Record<number, string[]> = {
    1: ["07:00"],
    2: ["07:00", "19:00"],
    3: ["07:00", "12:00", "19:00"],
    4: ["07:00", "12:00", "17:00", "21:00"],
  };
  const interval: Record<number, string[]> = {
    1: ["07:00"],
    2: ["07:00", "19:00"], // every 12 hours
    3: ["06:00", "14:00", "22:00"], // every 8 hours
    4: ["06:00", "12:00", "18:00", "00:00"], // every 6 hours
  };
  if (frequency < 1 || frequency > 4) return [];
  if (meal === "before") return mealBased[frequency].map((t) => addMinutes(t, -30));
  if (meal) return mealBased[frequency];
  return interval[frequency];
}
