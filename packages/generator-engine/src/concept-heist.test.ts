import { describe, expect, it } from "vitest";
import { HEIST_SITUATIONS, rollHeistConcept } from "./concept-heist";
import { rollConcept } from "./concept-selection";

describe("heist concept preferences", () => {
  // Fixed draws from the original implementation, independent of the preference tables.
  it.each([
    [
      "theft",
      "expert-error-covered",
      "competing-claims",
      "false-accusation-deflection",
      "blackmail-pressure",
    ],
    [
      "rescue",
      "someone-not-who-they-claim",
      "institution-rules",
      "blame-on-wrong-people",
      "jurisdictional-standoff",
    ],
    [
      "sabotage",
      "shared-resource-failing",
      "competing-claims",
      "staged-mishap",
      "ideological-sabotage",
    ],
    [
      "extraction",
      "someone-not-who-they-claim",
      "institution-rules",
      "secret-pact-fracturing",
      "jurisdictional-standoff",
    ],
    [
      "information",
      "routine-task-reveals",
      "institution-rules",
      "disputed-succession-tampering",
      "blackmail-pressure",
    ],
    [
      "plant evidence",
      "blame-on-wrong-people",
      "institution-rules",
      "false-accusation-deflection",
      "jurisdictional-standoff",
    ],
    [
      "assassination",
      "someone-not-who-they-claim",
      "rival-ambition",
      "staged-mishap",
      "ideological-sabotage",
    ],
  ])(
    "preserves the first and last eligible draws for %s",
    (type, firstSituation, firstConflict, lastSituation, lastConflict) => {
      const roll = (draw: number) =>
        rollHeistConcept(
          "Modern Conspiracy",
          "Tense",
          ` ${type.toUpperCase()} `,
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

  it.each([undefined, "", "  ", "custom objective"])(
    "uses general selection for an absent or unknown type: %s",
    (type) => {
      const avoidIds = new Set(["someone-not-who-they-claim"]);
      expect(
        rollHeistConcept("Pirate", "Tense", type, () => 0, avoidIds),
      ).toEqual(rollConcept("Pirate", "Tense", () => 0, avoidIds));
    },
  );

  it("ignores preferences that do not belong to the situation dimension", () => {
    const choices = rollHeistConcept(
      "Classic Fantasy",
      "Tense",
      "Sabotage",
      () => 0.999,
    );
    expect(choices[0].id).toBe("staged-mishap");
    expect(choices[1].id).toBe("ideological-sabotage");
  });

  it("avoids preferred situations before falling back to fresh general ones", () => {
    const avoidIds = new Set(HEIST_SITUATIONS.rescue);
    const choices = rollHeistConcept(
      "Classic Fantasy",
      "Tense",
      "Rescue",
      () => 0,
      avoidIds,
    );
    expect(choices[0].id).toBe("shared-resource-failing");
    expect(avoidIds.has(choices[0].id)).toBe(false);
  });
});
