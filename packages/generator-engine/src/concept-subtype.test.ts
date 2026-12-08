import { describe, expect, it, vi } from "vitest";
import { rollConcept } from "./concept-selection";
import { rollSubtypeConcept } from "./concept-subtype";

const preferences = {
  situations: { objective: ["staged-mishap"] },
  conflicts: { objective: ["blackmail-pressure"] },
};

describe("subtype concept selection", () => {
  it("normalises the subtype before looking up situation and conflict preferences", () => {
    const rng = vi.fn(() => 0);
    const choices = rollSubtypeConcept(
      "Pirate",
      "Tense",
      " ObJeCtIvE ",
      preferences,
      { rng },
    );
    expect(choices.map((choice) => choice.id)).toEqual([
      "staged-mishap",
      "blackmail-pressure",
      "unusual-trade",
      "a-life",
    ]);
    expect(rng).toHaveBeenCalledTimes(4);
  });

  it.each([undefined, "", "  ", "unknown"])(
    "falls back to a general concept for missing or unknown subtypes: %s",
    (subtype) => {
      const avoidIds = new Set(["someone-not-who-they-claim"]);
      expect(
        rollSubtypeConcept("Pirate", "Tense", subtype, preferences, {
          rng: () => 0,
          avoidIds,
        }),
      ).toEqual(rollConcept("Pirate", "Tense", () => 0, avoidIds));
    },
  );

  it("forwards avoided ids even when a subtype has matching preferences", () => {
    const avoidIds = new Set(["staged-mishap", "blackmail-pressure"]);
    const choices = rollSubtypeConcept(
      "Pirate",
      "Tense",
      "objective",
      preferences,
      { rng: () => 0, avoidIds },
    );
    expect(choices[0].id).toBe("someone-not-who-they-claim");
    expect(choices[1].id).toBe("personal-rivalry");
  });

  it.each([undefined, "objective"])(
    "keeps the default random source when options are omitted for subtype %s",
    (subtype) => {
      const random = vi.spyOn(Math, "random").mockReturnValue(0);
      try {
        const choices = rollSubtypeConcept(
          "Pirate",
          "Tense",
          subtype,
          preferences,
          {},
        );
        expect(choices[0].id).toBe(
          subtype ? "staged-mishap" : "someone-not-who-they-claim",
        );
        expect(random).toHaveBeenCalledTimes(4);
      } finally {
        random.mockRestore();
      }
    },
  );
});
