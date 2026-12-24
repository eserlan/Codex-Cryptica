import { describe, expect, it } from "vitest";
import {
  ADVENTURE_WRITING_RULES,
  CLOCK_NAME_RULE,
  DILEMMA_HOME_RULE,
  DISTINCT_CAST_NAMES_RULE,
  CLOCK_MOVER_RULE,
  CLUE_NO_FALSE_SAFETY_RULE,
  MIDPOINT_NOT_GOAL_RULE,
  MIDPOINT_NOT_YET_RULE,
  OBSERVABLE_TURN_RULE,
  OPENING_PLACE_RULE,
  PRONOUN_RULE,
  SECRET_NOT_CLUE_RULE,
  TACTIC_NO_SPOILER_RULE,
  TURN_PLACE_RULE,
  TAKEN_FIRST_RULE,
  TURN_KEEPS_CLOCK_RULE,
  MYSTERY_ANSWERED_RULE,
  CHOICE_MEANING_RULE,
  EVERY_SIDE_SPEAKS_RULE,
  EVERY_OPTION_WORKS_RULE,
  KEY_STEP_RULE,
  GOAL_LEARNED_RULE,
  COMES_TO_FINALE_RULE,
  VILLAIN_DRIVER_COUNT,
  VILLAIN_MOTIVE_RULE,
  VILLAIN_OPPOSITION_RULE,
  descriptivePlaceProblems,
  drawVillainDrivers,
  isDescriptivePlaceName,
  overusedTerms,
  repeatedPhrases,
  villainDriversLine,
} from "./adventure-writing-rules";
import { NPC_MOTIVATIONS } from "../public-adventure-constants";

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

  it("puts the #6149, #6211 and #6217 prose rules in the writing rules both routes share", () => {
    for (const rule of [
      DILEMMA_HOME_RULE,
      CLOCK_NAME_RULE,
      OBSERVABLE_TURN_RULE,
      PRONOUN_RULE,
      VILLAIN_OPPOSITION_RULE,
      VILLAIN_MOTIVE_RULE,
      CLOCK_MOVER_RULE,
      CLUE_NO_FALSE_SAFETY_RULE,
      MIDPOINT_NOT_GOAL_RULE,
      MIDPOINT_NOT_YET_RULE,
      TACTIC_NO_SPOILER_RULE,
      DISTINCT_CAST_NAMES_RULE,
      SECRET_NOT_CLUE_RULE,
      OPENING_PLACE_RULE,
      TURN_PLACE_RULE,
      TAKEN_FIRST_RULE,
      TURN_KEEPS_CLOCK_RULE,
      MYSTERY_ANSWERED_RULE,
      CHOICE_MEANING_RULE,
      EVERY_SIDE_SPEAKS_RULE,
      EVERY_OPTION_WORKS_RULE,
      KEY_STEP_RULE,
      GOAL_LEARNED_RULE,
      COMES_TO_FINALE_RULE,
    ]) {
      expect(ADVENTURE_WRITING_RULES).toContain(rule);
    }
    expect(VILLAIN_MOTIVE_RULE.endsWith(".")).toBe(false);
    expect(MIDPOINT_NOT_YET_RULE.endsWith(".")).toBe(false);
    expect(TACTIC_NO_SPOILER_RULE.endsWith(".")).toBe(false);
    expect(DISTINCT_CAST_NAMES_RULE.endsWith(".")).toBe(false);
    expect(SECRET_NOT_CLUE_RULE.endsWith(".")).toBe(false);
    // "From that person's side" made the model write "I sold the map".
    expect(SECRET_NOT_CLUE_RULE).toContain("third person");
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

describe("villain motive drivers (#6217)", () => {
  function seededRng(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0x100000000;
    };
  }

  it("draws three distinct drivers from NPC_MOTIVATIONS deterministically", () => {
    const first = drawVillainDrivers(seededRng(5));
    const again = drawVillainDrivers(seededRng(5));
    expect(first).toHaveLength(VILLAIN_DRIVER_COUNT);
    expect(VILLAIN_DRIVER_COUNT).toBe(3);
    expect(new Set(first).size).toBe(3);
    for (const driver of first) {
      expect(NPC_MOTIVATIONS).toContain(driver);
    }
    expect(first).toEqual(again);

    const otherDraws = Array.from({ length: 10 }, (_, i) =>
      drawVillainDrivers(seededRng(i + 20)).join(","),
    );
    expect(new Set(otherDraws).size).toBeGreaterThan(1);
  });

  it("formats candidate drivers with user-seed-wins, non-sympathetic and non-person guardrails", () => {
    expect(villainDriversLine([])).toBe("");
    const line = villainDriversLine(["Greed", "Revenge", "Fear"]);
    expect(
      line.startsWith("Only when a person or faction leads the threat, "),
    ).toBe(true);
    expect(line).toContain("Greed");
    expect(line).toContain("Revenge");
    expect(line).toContain("Fear");
    expect(line).toContain("GIVEN SITUATION");
    expect(line).toMatch(/wins/i);
    expect(line).toMatch(/greedy.*cruel.*monstrous/i);
    expect(line).toMatch(/flood.*beast.*machine/i);
  });

  it("qualifies VILLAIN_OPPOSITION_RULE for person or faction threats (#6260)", () => {
    expect(
      VILLAIN_OPPOSITION_RULE.startsWith(
        "When the threat is led by a person or faction, ",
      ),
    ).toBe(true);
    expect(VILLAIN_OPPOSITION_RULE).toContain(
      "something specific to lose if the party succeeds",
    );
    expect(ADVENTURE_WRITING_RULES).toContain(VILLAIN_OPPOSITION_RULE);
  });
});
