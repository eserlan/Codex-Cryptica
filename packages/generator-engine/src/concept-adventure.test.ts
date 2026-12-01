import { describe, expect, it } from "vitest";
import {
  ADVENTURE_EMPHASIS_CONFLICTS,
  ADVENTURE_EMPHASIS_SITUATIONS,
  rollAdventureConcept,
} from "./concept-adventure";
import { conceptPool } from "./concept-pool";
import { rollConcept } from "./concept-selection";

describe("adventure concept preferences", () => {
  it.each(Object.keys(ADVENTURE_EMPHASIS_SITUATIONS))(
    "normalises and applies the %s emphasis within eligible pools",
    (emphasis) => {
      const choices = rollAdventureConcept(
        "Classic Fantasy",
        "Grounded",
        ` ${emphasis.toUpperCase()} `,
        () => 0,
      );
      const situations = conceptPool(
        "situation",
        "Classic Fantasy",
        "Grounded",
      ).filter((item) =>
        ADVENTURE_EMPHASIS_SITUATIONS[emphasis].includes(item.id),
      );
      const conflicts = conceptPool(
        "conflictSource",
        "Classic Fantasy",
        "Grounded",
      ).filter((item) =>
        ADVENTURE_EMPHASIS_CONFLICTS[emphasis].includes(item.id),
      );
      expect(choices[0].id).toBe(situations[0].id);
      expect(choices[1].id).toBe(conflicts[0].id);
      expect(choices.slice(2)).toEqual(
        rollConcept("Classic Fantasy", "Grounded", () => 0).slice(2),
      );
    },
  );

  it.each([undefined, "", "  ", "custom emphasis"])(
    "uses general selection for an absent or unknown emphasis: %s",
    (emphasis) => {
      const avoidIds = new Set(["someone-not-who-they-claim"]);
      expect(
        rollAdventureConcept("Pirate", "Tense", emphasis, () => 0, avoidIds),
      ).toEqual(rollConcept("Pirate", "Tense", () => 0, avoidIds));
    },
  );

  it("uses a fresh general situation when all preferred situations are avoided", () => {
    const avoidIds = new Set(ADVENTURE_EMPHASIS_SITUATIONS.intrigue);
    const choices = rollAdventureConcept(
      "Classic Fantasy",
      "Grounded",
      "Intrigue",
      () => 0,
      avoidIds,
    );
    expect(choices[0].id).toBe("shared-resource-failing");
    expect(avoidIds.has(choices[0].id)).toBe(false);
  });
});
