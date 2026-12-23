/**
 * Indonesian language layer: one entry point that runs every analysis.
 * Deterministic and dependency-free, so it runs the same in the API, the
 * scripted assistant, the LLM tool `interpret_schedule`, and tests.
 */
import { analyzeRedFlags, type RedFlagAnalysis } from "../safety";
import { interpretDosage, type DosageInterpretation } from "./dosage";
import { findDrugMentions, type DrugMatch, type LayTermMatch } from "./drug-names";
import { normalizeIndonesian, type Correction } from "./normalize";
import { parseTimeExpressions, type TimeParseResult } from "./time-expressions";

export interface Interpretation {
  original: string;
  normalized: string;
  corrections: Correction[];
  time: TimeParseResult;
  dosage: DosageInterpretation;
  drugs: DrugMatch[];
  layTerms: LayTermMatch[];
  redFlags: RedFlagAnalysis;
  /** Final reminder times: explicit times win; otherwise dosage suggestions. */
  schedule: { times: string[]; source: "explicit" | "suggested" | "none"; needsClarification: boolean };
}

export function interpret(text: string): Interpretation {
  const n = normalizeIndonesian(text);
  const time = parseTimeExpressions(n.text);
  const dosage = interpretDosage(text.toLowerCase(), n.text);
  const { drugs, layTerms } = findDrugMentions(n.text);
  const redFlags = analyzeRedFlags(text);

  let schedule: Interpretation["schedule"];
  if (time.times.length) schedule = { times: time.times.map((t) => t.time), source: "explicit", needsClarification: time.ambiguities.length > 0 };
  else if (dosage.suggestedTimes.length && !time.ambiguities.length) schedule = { times: dosage.suggestedTimes, source: "suggested", needsClarification: false };
  else schedule = { times: [], source: "none", needsClarification: time.ambiguities.length > 0 };

  return { original: text, normalized: n.text, corrections: n.corrections, time, dosage, drugs, layTerms, redFlags, schedule };
}

export { normalizeIndonesian } from "./normalize";
export { parseTimeExpressions } from "./time-expressions";
export { interpretDosage } from "./dosage";
export { resolveDrugName, findDrugMentions, phoneticKey } from "./drug-names";
