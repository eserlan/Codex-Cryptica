import { describe, expect, it } from "vitest";
import * as concepts from "./concept-dimensions";
import * as catalogue from "./concept-catalogue";
import * as pool from "./concept-pool";
import * as selection from "./concept-selection";
import * as adventure from "./concept-adventure";
import * as mystery from "./concept-mystery";
import * as heist from "./concept-heist";
import * as council from "./concept-council-vote";
import * as format from "./concept-format";

describe("concept-dimensions public API", () => {
  it("keeps the original runtime exports without exposing internal helpers", () => {
    expect(Object.keys(concepts).sort()).toEqual([
      "ADVENTURE_EMPHASIS_CONFLICTS",
      "ADVENTURE_EMPHASIS_SITUATIONS",
      "CONCEPT_DIMENSIONS",
      "COUNCIL_VOTE_CONFLICTS",
      "COUNCIL_VOTE_SITUATIONS",
      "HEIST_CONFLICTS",
      "HEIST_SITUATIONS",
      "conceptPool",
      "formatConceptBlock",
      "genreFamily",
      "rollAdventureConcept",
      "rollBiasedConcept",
      "rollConcept",
      "rollCouncilVoteConcept",
      "rollHeistConcept",
      "rollMysteryConcept",
    ]);
  });

  it("re-exports the same functions and catalogue objects as the focused modules", () => {
    const implementations = {
      ...catalogue,
      ...pool,
      ...selection,
      ...adventure,
      ...mystery,
      ...heist,
      ...council,
      ...format,
    };
    for (const name of Object.keys(concepts) as (keyof typeof concepts)[]) {
      expect(concepts[name]).toBe(implementations[name]);
    }
  });
});
