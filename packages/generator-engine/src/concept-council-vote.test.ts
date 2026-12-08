import { describe, expect, it } from "vitest";
import { CONCEPT_DIMENSIONS } from "./concept-catalogue";
import {
  COUNCIL_VOTE_CONFLICTS,
  COUNCIL_VOTE_SITUATIONS,
  rollCouncilVoteConcept,
} from "./concept-council-vote";
import { rollConcept } from "./concept-selection";

describe("council vote concept preferences", () => {
  it("uses political preferences while leaving the other dimensions unconstrained", () => {
    const choices = rollCouncilVoteConcept(
      "Classic Fantasy",
      "Grounded",
      () => 0,
    );
    expect(choices.map((choice) => choice.id)).toEqual([
      "shared-resource-failing",
      "institution-rules",
      "unusual-trade",
      "a-life",
    ]);
    expect(COUNCIL_VOTE_SITUATIONS).toContain(choices[0].id);
    expect(COUNCIL_VOTE_CONFLICTS).toContain(choices[1].id);
    expect(choices.slice(2)).toEqual(
      rollConcept("Classic Fantasy", "Grounded", () => 0).slice(2),
    );
  });

  it("falls back to fresh general entries when every political preference is avoided", () => {
    const avoidIds = new Set([
      ...COUNCIL_VOTE_SITUATIONS,
      ...COUNCIL_VOTE_CONFLICTS,
    ]);
    const choices = rollCouncilVoteConcept(
      "Classic Fantasy",
      "Grounded",
      () => 0,
      avoidIds,
    );
    expect(choices[0].id).toBe("someone-not-who-they-claim");
    expect(choices[1].id).toBe("personal-rivalry");
    expect(choices.every((choice) => !avoidIds.has(choice.id))).toBe(true);
  });

  it("uses full eligible pools when every concept is avoided", () => {
    const avoidIds = new Set(
      Object.values(CONCEPT_DIMENSIONS)
        .flat()
        .map((item) => item.id),
    );
    expect(
      rollCouncilVoteConcept("Custom Genre", "Hopeful", () => 0.999, avoidIds),
    ).toEqual(rollConcept("Custom Genre", "Hopeful", () => 0.999));
  });
});
