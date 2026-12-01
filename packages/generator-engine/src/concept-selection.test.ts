import { describe, expect, it, vi } from "vitest";
import { CONCEPT_DIMENSIONS } from "./concept-catalogue";
import { conceptPool } from "./concept-pool";
import { rollBiasedConcept, rollConcept } from "./concept-selection";

describe("concept selection", () => {
  it("uses one random draw per dimension in the original order", () => {
    const values = [0, 0.5, 0.999, 0.25];
    let call = 0;
    const choices = rollConcept(
      "Classic Fantasy",
      "Grounded",
      () => values[call++],
    );
    expect(choices.map((choice) => choice.id)).toEqual([
      "someone-not-who-they-claim",
      "secret-kept-too-long",
      "buried-square",
      "a-territory",
    ]);
    expect(call).toBe(4);
    expect(Object.keys(choices[2])).toEqual([
      "dimension",
      "id",
      "label",
      "guidance",
    ]);
  });

  it("keeps eligible catalogue order when preferences list ids in another order", () => {
    const choices = rollBiasedConcept("Classic Fantasy", "Grounded", {
      preferredSituations: ["staged-mishap", "old-promise-called-in"],
      preferredConflicts: ["blackmail-pressure"],
      rng: () => 0,
    });
    expect(choices[0].id).toBe("old-promise-called-in");
    expect(choices[1].id).toBe("blackmail-pressure");
    expect(choices.slice(2)).toEqual(
      rollConcept("Classic Fantasy", "Grounded", () => 0).slice(2),
    );
  });

  it("skips an avoided preference while another preferred entry remains", () => {
    const avoidIds = new Set(["old-promise-called-in"]);
    const choices = rollBiasedConcept("Classic Fantasy", "Grounded", {
      preferredSituations: ["old-promise-called-in", "staged-mishap"],
      avoidIds,
      rng: () => 0,
    });
    expect(choices[0].id).toBe("staged-mishap");
    expect([...avoidIds]).toEqual(["old-promise-called-in"]);
  });

  it("falls back to fresh general entries when every preference is avoided", () => {
    const choices = rollBiasedConcept("Classic Fantasy", "Grounded", {
      preferredSituations: ["staged-mishap"],
      preferredConflicts: ["blackmail-pressure"],
      avoidIds: new Set([
        "staged-mishap",
        "blackmail-pressure",
        "someone-not-who-they-claim",
        "personal-rivalry",
      ]),
      rng: () => 0,
    });
    expect(choices[0].id).toBe("shared-resource-failing");
    expect(choices[1].id).toBe("institution-rules");
  });

  it("falls back to the full eligible pool when all entries are avoided", () => {
    const avoidIds = new Set(
      Object.values(CONCEPT_DIMENSIONS)
        .flat()
        .map((item) => item.id),
    );
    const choices = rollBiasedConcept("Classic Fantasy", "Grounded", {
      preferredSituations: ["staged-mishap"],
      preferredConflicts: ["blackmail-pressure"],
      avoidIds,
      rng: () => 0,
    });
    expect(choices).toEqual(
      rollConcept("Classic Fantasy", "Grounded", () => 0),
    );
    expect(
      rollConcept("Classic Fantasy", "Grounded", () => 0, avoidIds),
    ).toEqual(choices);
  });

  it("never selects missing, genre-ineligible or dark-blocked preferences", () => {
    const choices = rollBiasedConcept("Classic Fantasy", "Hopeful", {
      preferredSituations: ["missing-id", "settlement-splitting"],
      preferredConflicts: ["machine-misbehaves-space"],
      rng: () => 0.999,
    });
    expect(choices).toEqual(
      rollConcept("Classic Fantasy", "Hopeful", () => 0.999),
    );
    for (const choice of choices) {
      expect(
        conceptPool(choice.dimension, "Classic Fantasy", "Hopeful").some(
          (item) => item.id === choice.id,
        ),
      ).toBe(true);
    }
  });

  it("uses general selection when preference lists are empty", () => {
    expect(
      rollBiasedConcept("Pirate", "Tense", {
        preferredSituations: [],
        preferredConflicts: [],
        rng: () => 0.5,
      }),
    ).toEqual(rollConcept("Pirate", "Tense", () => 0.5));
  });

  it("uses the default random source when no random source is supplied", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      expect(rollConcept("Pirate", "Tense")).toEqual(
        rollConcept("Pirate", "Tense", () => 0.5),
      );
      expect(random).toHaveBeenCalledTimes(4);
      random.mockClear();
      expect(rollBiasedConcept("Pirate", "Tense")).toEqual(
        rollConcept("Pirate", "Tense", () => 0.5),
      );
      expect(random).toHaveBeenCalledTimes(4);
    } finally {
      random.mockRestore();
    }
  });
});
