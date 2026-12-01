import { describe, expect, it } from "vitest";
import {
  HEIST_CONFLICTS,
  HEIST_SITUATIONS,
  rollHeistConcept,
} from "./concept-heist";
import { conceptPool } from "./concept-pool";
import { rollConcept } from "./concept-selection";

describe("heist concept preferences", () => {
  it.each(Object.keys(HEIST_SITUATIONS))(
    "normalises and applies the %s type within eligible pools",
    (type) => {
      const choices = rollHeistConcept(
        "Modern Conspiracy",
        "Tense",
        ` ${type.toUpperCase()} `,
        () => 0,
      );
      const situations = conceptPool(
        "situation",
        "Modern Conspiracy",
        "Tense",
      ).filter((item) => HEIST_SITUATIONS[type].includes(item.id));
      const conflicts = conceptPool(
        "conflictSource",
        "Modern Conspiracy",
        "Tense",
      ).filter((item) => HEIST_CONFLICTS[type].includes(item.id));
      expect(choices[0].id).toBe(situations[0].id);
      expect(choices[1].id).toBe(conflicts[0].id);
      expect(choices.slice(2)).toEqual(
        rollConcept("Modern Conspiracy", "Tense", () => 0).slice(2),
      );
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
