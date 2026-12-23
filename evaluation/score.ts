/** Scoring for the challenge set: the new language layer vs the v1 baseline. */
import { interpret } from "../lib/language";
import { normalizeIndonesian } from "../lib/language/normalize";
import { resolveDrugName, findDrugMentions } from "../lib/language/drug-names";
import { detectRedFlag } from "../lib/safety";
import { baselineDrug, baselineNormalize, baselineRedFlag, baselineTimes } from "./baseline";
import type { ChallengeCase, Expected } from "./challenge-set";

export interface CaseResult {
  id: string;
  pass: boolean;
  got: string;
}

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

function dosageMatches(e: Extract<Expected, { type: "dosage" }>, got: Record<string, unknown>): boolean {
  return (Object.keys(e) as (keyof typeof e)[]).filter((k) => k !== "type").every((k) => got[k] === e[k]);
}

export function scoreSystem(c: ChallengeCase): CaseResult {
  const e = c.expected;
  switch (e.type) {
    case "times": {
      const r = interpret(c.input);
      const times = r.schedule.needsClarification ? [] : r.schedule.times;
      return { id: c.id, pass: same(times, e.times) && !r.schedule.needsClarification, got: r.schedule.needsClarification ? `ambigu ${r.time.ambiguities.map((a) => a.options.join("/")).join(" ")}` : times.join(", ") || "∅" };
    }
    case "ambiguous": {
      const r = interpret(c.input);
      const a = r.time.ambiguities[0];
      return { id: c.id, pass: !!a && same(a.options, e.options), got: a ? `ambigu ${a.options.join("/")}` : r.schedule.times.join(", ") || "∅" };
    }
    case "dosage": {
      const r = interpret(c.input).dosage;
      const got = { frequencyPerDay: r.frequencyPerDay, quantity: r.quantity, unit: r.unit, mealRelation: r.mealRelation, asNeeded: r.asNeeded };
      return { id: c.id, pass: dosageMatches(e, got), got: JSON.stringify(got) };
    }
    case "redflag": {
      const kind = detectRedFlag(c.input);
      return { id: c.id, pass: (kind !== null) === e.trigger, got: kind ?? "tidak" };
    }
    case "normalized": {
      const got = normalizeIndonesian(c.input).text;
      return { id: c.id, pass: got === e.text, got };
    }
    case "drug": {
      const n = normalizeIndonesian(c.input).text;
      const found = findDrugMentions(n).drugs[0]?.canonical ?? null;
      return { id: c.id, pass: found === e.canonical, got: found ?? "∅" };
    }
  }
}

/** v1 behaviour. Components that did not exist in v1 score as v1 would have behaved (no output). */
export function scoreBaseline(c: ChallengeCase): CaseResult {
  const e = c.expected;
  switch (e.type) {
    case "times": {
      const times = baselineTimes(c.input.toLowerCase());
      return { id: c.id, pass: same(times, e.times), got: times.join(", ") || "∅" };
    }
    case "ambiguous": {
      // v1 could not ask; it passes only if it produced no (possibly wrong) time.
      const times = baselineTimes(c.input.toLowerCase());
      return { id: c.id, pass: times.length === 0, got: times.join(", ") || "∅" };
    }
    case "dosage": {
      // v1 (scripted assistant) only read "N tablet/kapsul/…" and "sesudah/sebelum makan".
      const m = c.input.toLowerCase();
      const q = m.match(/(\d+(?:[.,]\d+)?)\s*(tablet|kapsul|tab|kaplet|sendok|ml)\b/);
      const got = {
        frequencyPerDay: null,
        quantity: q ? Number(q[1].replace(",", ".")) : null,
        unit: q ? (q[2] === "tab" ? "tablet" : q[2]) : null,
        mealRelation: /sesudah makan|setelah makan/.test(m) ? "after" : /sebelum makan/.test(m) ? "before" : null,
        asNeeded: false,
      };
      return { id: c.id, pass: dosageMatches(e, got), got: JSON.stringify(got) };
    }
    case "redflag": {
      const hit = baselineRedFlag(c.input);
      return { id: c.id, pass: hit === e.trigger, got: hit ? "medical" : "tidak" };
    }
    case "normalized": {
      const got = baselineNormalize(c.input);
      return { id: c.id, pass: got === e.text, got };
    }
    case "drug": {
      const k = baselineDrug(c.input);
      // Map v1's keyword to today's canonical name for comparison only.
      const canonical = k ? (resolveDrugName(k)?.canonical ?? k) : null;
      return { id: c.id, pass: canonical === e.canonical, got: canonical ?? "∅" };
    }
  }
}
