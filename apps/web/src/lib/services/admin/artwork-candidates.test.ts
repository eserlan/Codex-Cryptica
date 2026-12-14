import { describe, expect, it } from "vitest";
import { BUNDLED_ARTWORK_VOCABULARY } from "@codex/adventure-artwork-engine/vocabulary";
import {
  candidateAddRequest,
  candidateCanBeAdded,
  candidateSourceOf,
  defaultCandidateFacet,
  quickPromoteCandidateRequest,
  rankSynonymTargets,
  sortCandidateWords,
} from "./artwork-candidates";

const baseV2Doc = {
  ...BUNDLED_ARTWORK_VOCABULARY,
  schemaVersion: 2 as const,
  retired: [] as string[],
  assetTags: [],
};

const draft = {
  document: baseV2Doc,
  issues: [],
  entries: [
    {
      word: "aged",
      facets: ["age" as const],
      synonyms: ["old"],
      origin: "bundled" as const,
      usage: 3,
    },
    {
      word: "guard",
      facets: ["specific-role" as const],
      synonyms: ["watchman"],
      origin: "bundled" as const,
      usage: 5,
    },
    {
      word: "elf",
      facets: ["ancestry" as const],
      synonyms: ["elven"],
      origin: "bundled" as const,
      usage: 4,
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

describe("candidate origin defaults, sorting, quick-promote, and synonym ranking", () => {
  it("picks sensible default facets from source and top slice type", () => {
    expect(candidateSourceOf({})).toBe("unknown");
    expect(
      defaultCandidateFacet({
        source: "role",
        slices: [
          {
            type: "location",
            genre: "fantasy",
            environment: "production",
            runs: 5,
          },
        ],
      }),
    ).toBe("specific-role");
    expect(
      defaultCandidateFacet({
        source: "ancestry",
        slices: [
          { type: "npc", genre: "fantasy", environment: "production", runs: 5 },
        ],
      }),
    ).toBe("ancestry");
    expect(
      defaultCandidateFacet({
        source: "visual-cue",
        slices: [
          {
            type: "monster",
            genre: "horror",
            environment: "production",
            runs: 5,
          },
        ],
      }),
    ).toBe("creature-species");
    expect(
      defaultCandidateFacet({
        source: "unknown",
        slices: [
          {
            type: "location",
            genre: "fantasy",
            environment: "production",
            runs: 5,
          },
        ],
      }),
    ).toBe("setting");
    expect(
      defaultCandidateFacet({
        source: "visual-cue",
        slices: [
          { type: "npc", genre: "fantasy", environment: "production", runs: 5 },
        ],
      }),
    ).toBe("feature");
  });

  it("sorts structured origins ahead of visual cues in runs mode and keeps art-in-genre order in art mode", () => {
    const mk = (
      word: string,
      source: "role" | "ancestry" | "visual-cue" | undefined,
      runs: number,
    ) => ({
      word,
      source,
      runs,
      days: 2,
      firstSeenDay: "2026-12-01",
      lastSeenDay: "2026-12-05",
      decision: null,
      slices: [],
    });
    const list = [
      mk("scarred", "visual-cue", 80),
      mk("legacy", undefined, 50),
      mk("aasimar", "ancestry", 6),
      mk("auditor", "role", 6),
    ];
    expect(
      sortCandidateWords(list, "runs", () => 0).map((i) => i.word),
    ).toEqual(["auditor", "aasimar", "scarred", "legacy"]);
    const artCount = (item: { word: string }) =>
      item.word === "scarred" ? 4 : 1;
    expect(
      sortCandidateWords(list, "art", artCount).map((i) => i.word),
    ).toEqual(["scarred", "legacy", "auditor", "aasimar"]);
  });

  it("builds validated quick-promote requests and rejects invalid or duplicate words", () => {
    expect(
      quickPromoteCandidateRequest(
        {
          word: "auditor",
          source: "role",
          slices: [
            {
              type: "npc",
              genre: "fantasy",
              environment: "production",
              runs: 6,
            },
          ],
        },
        draft,
      ),
    ).toEqual({
      ok: true,
      facet: "specific-role",
      request: {
        word: "auditor",
        input: {
          facets: ["specific-role"],
          synonyms: [],
          fromCandidate: true,
        },
      },
    });

    const badShape = quickPromoteCandidateRequest(
      { word: "it's", source: "visual-cue", slices: [] },
      draft,
    );
    expect(badShape.ok).toBe(false);

    const synClash = quickPromoteCandidateRequest(
      { word: "watchman", source: "role", slices: [] },
      {
        ...draft,
        document: {
          ...baseV2Doc,
          entries: [
            ...baseV2Doc.entries,
            {
              word: "sentinel",
              facets: ["specific-role"],
              synonyms: ["watchman"],
            },
          ],
        },
      },
    );
    expect(synClash.ok).toBe(false);
    if (!synClash.ok) expect(synClash.issues.length).toBeGreaterThan(0);
  });

  it("ranks suggested facet targets first and filters by word or synonym query", () => {
    expect(rankSynonymTargets(draft.entries, "specific-role")).toEqual({
      suggested: [draft.entries[1]],
      others: [draft.entries[0], draft.entries[2]],
    });
    expect(rankSynonymTargets(draft.entries, "specific-role", "watch")).toEqual(
      {
        suggested: [draft.entries[1]],
        others: [],
      },
    );
    expect(rankSynonymTargets(draft.entries, "ancestry", "old")).toEqual({
      suggested: [],
      others: [draft.entries[0]],
    });
  });
});
