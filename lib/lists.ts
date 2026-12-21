/** Helpers for string lists stored as JSON strings (SQLite-friendly). */

export function parseList(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function stringifyList(values: string[]): string {
  return JSON.stringify(values);
}

/** Trim, drop empties, de-duplicate case-insensitively, keep first spelling. */
export function cleanList(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = raw.trim().replace(/\s+/g, " ");
    const key = v.toLowerCase();
    if (v && !seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

/** Sort and de-duplicate "HH:mm" times. */
export function normalizeTimes(times: string[]): string[] {
  return Array.from(new Set(times)).sort();
}
