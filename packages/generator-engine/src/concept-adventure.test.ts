import { describe, expect, it } from "vitest";
import {
  ADVENTURE_EMPHASIS_SITUATIONS,
  rollAdventureConcept,
} from "./concept-adventure";
import { rollConcept } from "./concept-selection";

describe("adventure concept preferences", () => {
  // Fixed draws from the original implementation, independent of the preference tables.
  it.each([
    [
      "investigation / mystery",
      "someone-not-who-they-claim",
      "rival-ambition",
      "vanishing-without-trace",
      "blackmail-pressure",
    ],
    [
      "exploration",
      "rescue-against-deadline",
      "natural-forces",
      "unexplained-manifestation",
      "uncontrolled-contagion-anomaly",
    ],
    [
      "action",
      "rescue-against-deadline",
      "competing-claims",
      "staged-mishap",
      "ideological-sabotage",
    ],
    [
      "intrigue",
      "someone-not-who-they-claim",
      "institution-rules",
      "disputed-succession-tampering",
      "jurisdictional-standoff",
    ],
    [
      "survival",
      "shared-resource-failing",
      "natural-forces",
      "two-communities-one-need",
      "uncontrolled-contagion-anomaly",
    ],
  ])(
    "preserves the first and last eligible draws for %s",
    (emphasis, firstSituation, firstConflict, lastSituation, lastConflict) => {
      const roll = (draw: number) =>
        rollAdventureConcept(
          "Classic Fantasy",
          "Grounded",
          ` ${emphasis.toUpperCase()} `,
          () => draw,
        ).map((choice) => choice.id);

      expect(roll(0)).toEqual([
        firstSituation,
        firstConflict,
        "unusual-trade",
        "a-life",
      ]);
      expect(roll(0.999)).toEqual([
        lastSituation,
        lastConflict,
        "buried-square",
        "forgotten-massacre",
      ]);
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
