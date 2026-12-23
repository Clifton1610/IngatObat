import { describe, expect, it } from "vitest";
import { CHALLENGE_SET } from "../evaluation/challenge-set";
import { scoreSystem } from "../evaluation/score";

describe("linguistic challenge set (regression)", () => {
  it("has unique ids and a note for every case", () => {
    expect(new Set(CHALLENGE_SET.map((c) => c.id)).size).toBe(CHALLENGE_SET.length);
    expect(CHALLENGE_SET.every((c) => c.note.length > 0)).toBe(true);
  });

  for (const c of CHALLENGE_SET.filter((x) => !x.knownLimitation)) {
    it(`${c.id} ${c.phenomenon}: ${c.input}`, () => {
      const r = scoreSystem(c);
      expect(r.pass, `got ${r.got}`).toBe(true);
    });
  }
});
