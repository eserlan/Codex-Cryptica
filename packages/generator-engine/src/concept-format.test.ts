import { describe, expect, it } from "vitest";
import type { ConceptChoice } from "./concept-catalogue";
import { formatConceptBlock } from "./concept-format";

describe("concept prompt formatting", () => {
  it("keeps the prompt wording, dimension names, guidance and input order", () => {
    const choices: readonly ConceptChoice[] = [
      {
        dimension: "stakeKind",
        id: "stake",
        label: "unused label",
        guidance: "a supply is at risk",
      },
      {
        dimension: "situation",
        id: "situation",
        label: "unused label",
        guidance: "a resource is failing",
      },
      {
        dimension: "distinctiveElement",
        id: "detail",
        label: "unused label",
        guidance: "an unusual trade",
      },
      {
        dimension: "conflictSource",
        id: "conflict",
        label: "unused label",
        guidance: "rival claims",
      },
    ];
    expect(formatConceptBlock(choices)).toBe(
      "Concept constraints for this case. Build the story around these choices, expressed in this genre's own terms. The campaign context still overrides them where it conflicts.\n" +
        "- What is at stake: a supply is at risk\n" +
        "- Situation: a resource is failing\n" +
        "- Distinctive element: an unusual trade\n" +
        "- Source of conflict: rival claims",
    );
    expect(choices.map((choice) => choice.id)).toEqual([
      "stake",
      "situation",
      "detail",
      "conflict",
    ]);
  });

  it("returns an empty block when no choices are available", () => {
    expect(formatConceptBlock([])).toBe("");
  });
});
