import { describe, expect, it } from "vitest";
import { rollMysteryConcept } from "./concept-mystery";
import { rollConcept } from "./concept-selection";

describe("mystery concept preferences", () => {
  it.each([
    ["Theft", "shared-resource-failing", "personal-rivalry"],
    ["Murder", "expert-error-covered", "personal-rivalry"],
    ["Disappearance", "someone-not-who-they-claim", "personal-rivalry"],
    ["Conspiracy", "someone-not-who-they-claim", "institution-rules"],
    ["Strange phenomenon", "shared-resource-failing", "natural-forces"],
    ["Other", "two-communities-one-need", "institution-rules"],
  ])(
    "preserves the first eligible choices for %s",
    (type, situation, conflict) => {
      const choices = rollMysteryConcept(
        "Classic Fantasy",
        "Grounded",
        ` ${type.toUpperCase()} `,
        () => 0,
      );
      expect(choices.map((choice) => choice.id)).toEqual([
        situation,
        conflict,
        "unusual-trade",
        "a-life",
      ]);
    },
  );

  it.each([undefined, "", "  ", "custom mystery"])(
    "uses general selection for an absent or unknown type: %s",
    (type) => {
      const avoidIds = new Set(["someone-not-who-they-claim"]);
      expect(
        rollMysteryConcept("Pirate", "Tense", type, () => 0, avoidIds),
      ).toEqual(rollConcept("Pirate", "Tense", () => 0, avoidIds));
    },
  );

  it("falls back to a fresh general situation when all murder situations are avoided", () => {
    const avoidIds = new Set([
      "staged-mishap",
      "expert-error-covered",
      "blame-on-wrong-people",
      "false-accusation-deflection",
    ]);
    const choices = rollMysteryConcept(
      "Classic Fantasy",
      "Grounded",
      "Murder",
      () => 0,
      avoidIds,
    );
    expect(choices[0].id).toBe("someone-not-who-they-claim");
    expect(avoidIds.has(choices[0].id)).toBe(false);
  });
});
