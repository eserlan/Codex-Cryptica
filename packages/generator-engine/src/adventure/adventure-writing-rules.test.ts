import { describe, expect, it } from "vitest";
import {
  ADVENTURE_WRITING_RULES,
  CLOCK_NAME_RULE,
  DILEMMA_HOME_RULE,
  OBSERVABLE_TURN_RULE,
  PRONOUN_RULE,
  VILLAIN_OPPOSITION_RULE,
  descriptivePlaceProblems,
  isDescriptivePlaceName,
  countTerms,
  overusedTerms,
  repeatedPhrases,
} from "./adventure-writing-rules";

describe("overusedTerms", () => {
  it("counts lower-case words across nested text, plurals together", () => {
    const text = {
      a: "A breach opens. Two breaches widen.",
      b: ["Seal the breach.", { c: "The breach's edge; another breach." }],
    };
    expect(overusedTerms(text)).toEqual([{ term: "breach", count: 5 }]);
    expect(overusedTerms(text, 5)).toEqual([]);
  });

  it("ignores names, short words and common connectives", () => {
    const text = Array(6)
      .fill("Neris Bellkeeper and the party wait while the bell rings there.")
      .join(" ");
    expect(overusedTerms(text)).toEqual([{ term: "rings", count: 6 }]);
  });

  it("counts only the given terms", () => {
    expect(
      countTerms("The breach and two breaches; Breach Hall.", ["breach"]),
    ).toBe(2);
  });
});

describe("repeatedPhrases", () => {
  it("lists a phrase stated in three separate fields, once", () => {
    const parts = {
      a: "The cursed bell draws drowned creatures.",
      b: ["Beware: the cursed bell draws drowned creatures at night."],
      c: { d: "Again the cursed bell draws drowned creatures ashore." },
    };
    expect(repeatedPhrases(parts)).toEqual([
      { phrase: "bell draws drowned creatures", fields: 3 },
    ]);
  });

  it("ignores phrases in fewer fields and phrases of common words", () => {
    expect(
      repeatedPhrases({
        a: "The cursed bell draws drowned creatures. The cursed bell draws drowned creatures.",
        b: "The cursed bell draws drowned creatures.",
      }),
    ).toEqual([]);
    expect(
      repeatedPhrases([
        "and then the party",
        "and then the party",
        "and then the party",
      ]),
    ).toEqual([]);
  });
});

describe("place names and one home for the hidden truth", () => {
  it("puts both rules in the writing rules", () => {
    expect(ADVENTURE_WRITING_RULES).toContain("proper name");
    expect(ADVENTURE_WRITING_RULES).toContain("Kettle Gate");
    expect(ADVENTURE_WRITING_RULES).toContain("hidden truth in full once");
  });

  it("puts the #6149 and #6211 prose rules in the writing rules both routes share", () => {
    for (const rule of [
      DILEMMA_HOME_RULE,
      CLOCK_NAME_RULE,
      OBSERVABLE_TURN_RULE,
      PRONOUN_RULE,
      VILLAIN_OPPOSITION_RULE,
    ]) {
      expect(ADVENTURE_WRITING_RULES).toContain(rule);
    }
  });

  it("flags descriptive place names", () => {
    for (const name of [
      "Murdered Priest's Forest Shrine",
      "Cracked Mountain Border Keep",
      "Occupied Market City",
      "Abandoned Mill",
      "The Old Salt Road Toll Gate House",
    ]) {
      expect(isDescriptivePlaceName(name)).toBe(true);
    }
  });

  it("accepts proper names", () => {
    for (const name of [
      "Kettle Gate",
      "Saint Orlen's Shrine",
      "Tower of the Drowned King",
      "Vault",
    ]) {
      expect(isDescriptivePlaceName(name)).toBe(false);
    }
  });

  it("names the offenders in one problem and spares established places", () => {
    const names = [
      "Marsh Gate",
      "Cracked Mountain Border Keep",
      "Occupied Market City",
    ];
    const [problem, ...rest] = descriptivePlaceProblems(names);
    expect(rest).toEqual([]);
    expect(problem).toContain('"Cracked Mountain Border Keep"');
    expect(problem).toContain('"Occupied Market City"');
    expect(problem).not.toContain('"Marsh Gate"');
    expect(
      descriptivePlaceProblems(names, [
        "Occupied Market City",
        "Cracked Mountain Border Keep",
      ]),
    ).toEqual([]);
  });
});
