import { describe, expect, it } from "vitest";
import { candidateAddRequest, candidateCanBeAdded } from "./artwork-candidates";

const draft = {
  entries: [
    {
      word: "aged",
      facets: ["age" as const],
      synonyms: ["old"],
      origin: "bundled" as const,
      usage: 3,
    },
  ],
  words: [
    {
      word: "aged",
      facets: ["age" as const],
      synonyms: ["old"],
      status: "active" as const,
      renamedTo: null,
      keepOldAsSynonym: true,
      origin: "bundled" as const,
      seq: 1,
      revision: 4,
      updatedAt: "x",
      updatedBy: "Mira",
    },
  ],
};

describe("candidateAddRequest", () => {
  it("adds a new word with one facet and marks the candidate", () => {
    expect(
      candidateAddRequest(
        "scarred",
        { kind: "facet", facet: "feature", synonyms: ["scar-faced"] },
        draft,
      ),
    ).toEqual({
      word: "scarred",
      input: {
        facets: ["feature"],
        synonyms: ["scar-faced"],
        fromCandidate: true,
      },
    });
  });

  it("adds a synonym of a base word, keeping its synonyms and revision", () => {
    expect(
      candidateAddRequest("grizzled", { kind: "synonym", base: "aged" }, draft),
    ).toEqual({
      word: "aged",
      input: {
        synonyms: ["old", "grizzled"],
        expectedRevision: 4,
        fromCandidate: "grizzled",
      },
    });
  });

  it("refuses an unknown base, itself as base, and a word that cannot be a vocabulary word", () => {
    expect(
      candidateAddRequest("grizzled", { kind: "synonym", base: "nope" }, draft),
    ).toBeNull();
    expect(
      candidateAddRequest("aged", { kind: "synonym", base: "aged" }, draft),
    ).toBeNull();
    expect(
      candidateAddRequest("it's", { kind: "facet", facet: "feature" }, draft),
    ).toBeNull();
    expect(candidateCanBeAdded("scarred")).toBe(true);
    expect(candidateCanBeAdded("it's")).toBe(false);
  });
});
