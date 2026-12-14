import { describe, expect, it } from "bun:test";
import {
  readyArtworkCatalogue,
  ARTWORK_MATCHER_VERSION,
} from "../src/demand-telemetry";
import { seedArtwork } from "../src/catalogue/seed";
import type { ArtworkAsset } from "../src/catalogue";
import { buildArtworkBacklog } from "../src/curation-backlog";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  computeArtworkVocabularyFingerprint,
} from "../src/vocabulary";

const empty = await readyArtworkCatalogue([]);
if (empty.status !== "ready") throw new Error("fixture");
const oldVersion = "b".repeat(64);
const signature = (n: number) => n.toString(16).padStart(64, "0");
function row(n: number, changes: Record<string, unknown> = {}) {
  return {
    signature: signature(n),
    type: "npc",
    genre: "fantasy",
    knownCues: ["smith"],
    demographicCues: [],
    unmappedCues: [],
    matchedAssetId: null,
    catalogueVersion: empty.catalogueVersion,
    matcherVersion: ARTWORK_MATCHER_VERSION,
    resolutionStatus: "no-match",
    outcome: "catalogue-gap",
    gap: "catalogue-gap",
    candidateQuality: "none",
    selectionSource: "none",
    selectedAssetType: null,
    displayStatus: "not-observed",
    observationCount: 5,
    hitCount: 5,
    lastSeenAt: "2026-11-30T12:00:00.000Z",
    ...changes,
  };
}
function count(n: number) {
  return { observationCount: n, hitCount: n };
}
function portrait(
  id: string,
  primaryCues: string[],
  demographicCues: string[] = [],
): ArtworkAsset {
  const asset = seedArtwork.find((asset) => asset.type === "npc")!;
  return {
    ...asset,
    id,
    primaryCues,
    demographicCues,
    settingCues: [],
    moodCues: [],
    timeCues: [],
    excludes: [],
    genres: ["fantasy"],
  };
}
async function report(
  rows: unknown[],
  assets: ArtworkAsset[] = [],
  options: Parameters<typeof buildArtworkBacklog>[3] = {},
) {
  const catalogue = await readyArtworkCatalogue(assets);
  if (catalogue.status !== "ready") throw new Error("fixture");
  return buildArtworkBacklog(rows, assets, catalogue, options);
}

describe("artwork curation backlog", () => {
  it("pages proposals after filters are applied instead of hiding overflow categories", async () => {
    const cues = [
      "forest",
      "mountain",
      "hills",
      "plains",
      "desert",
      "swamp",
      "river",
      "coast",
      "ocean",
      "island",
      "tundra",
      "cave",
      "ruins",
      "village",
      "town",
      "city",
      "harbour",
      "road",
      "castle",
      "temple",
      "tavern",
      "market",
      "farm",
      "space-station",
      "starship",
      "laboratory",
      "industrial",
      "urban",
      "rural",
      "wilderness",
      "interior",
      "exterior",
    ];
    const genres = [
      "neutral",
      "fantasy",
      "contemporary",
      "science-fiction",
      "horror",
    ] as const;
    const rows = cues.flatMap((cue, cueIndex) =>
      genres.map((genre, genreIndex) =>
        row(cueIndex * genres.length + genreIndex + 1, {
          type: "location",
          genre,
          knownCues: [cue],
        }),
      ),
    );
    const first = await report(rows, [], { limit: 100 });
    expect(first.totalProposals).toBeGreaterThan(100);
    expect(first.proposals).toHaveLength(100);
    const overflowPage = await report(rows, [], { limit: 100, offset: 100 });
    expect(overflowPage.proposals.length).toBeGreaterThan(0);
    expect(
      overflowPage.proposals.some((proposal) =>
        first.proposals.some(
          (firstProposal) => firstProposal.key === proposal.key,
        ),
      ),
    ).toBe(false);
    const overflow = await report(rows, [], {
      type: "location",
      genre: "science-fiction",
      limit: 100,
    });
    expect(overflow.proposals.length).toBeGreaterThan(0);
    expect(
      overflow.proposals.every(
        (proposal) => proposal.genre === "science-fiction",
      ),
    ).toBe(true);
  });

  it("aggregates optional context and compatible variants once, ranks by coverable observations and keeps incompatible variations separate", async () => {
    const rows = [
      row(1, { knownCues: ["smith", "town"], ...count(7) }),
      row(2, {
        knownCues: ["smith", "human", "tavern"],
        demographicCues: ["female"],
        ...count(8),
      }),
      row(3, {
        knownCues: ["smith", "human", "market"],
        demographicCues: ["male"],
        ...count(4),
      }),
      row(4, { knownCues: ["official"], ...count(11) }),
      row(5, { type: "monster", knownCues: ["wolf"], ...count(3) }),
      row(6, {
        type: "location",
        knownCues: ["castle", "mountain", "night"],
        ...count(6),
      }),
    ];
    const result = await report([...rows, rows[0]]);
    expect(
      result.proposals.map((p) => [
        p.archetype,
        p.action,
        p.coverableObservations,
      ]),
    ).toEqual([
      ["smith", "generate", 15],
      ["official", "generate", 11],
      ["castle", "generate", 6],
      ["wolf", "defer", 3],
    ]);
    expect(result.proposals[0]).toMatchObject({
      unmetObservations: 19,
      coverableObservations: 15,
      remainingObservations: 4,
      requiredPrimary: ["human", "smith"],
      requiredDemographic: ["female"],
      distinctSignatures: 2,
      lastSeenAt: "2026-11-30T12:00:00.000Z",
    });
    expect(result.proposals[0]?.brief?.prompt).toStartWith(
      "fantasy, illustration of",
    );
    const secondPage = await report(rows, [], { limit: 1, offset: 1 });
    expect(secondPage.totalProposals).toBe(result.totalProposals);
    expect(secondPage.proposals).toEqual([result.proposals[1]]);
    expect(result.summary).toMatchObject({
      acceptedSignatures: 6,
      unmetObservations: 39,
      eligibleObservations: 39,
      unmetShare: 1,
    });
    expect(await report(rows.toReversed())).toEqual(result);
  });

  it("does not generate from historical false misses, delivery events, private overrides, unknown cues or an ordinary location fallback", async () => {
    const rows = [
      row(1, {
        catalogueVersion: null,
        matcherVersion: null,
        resolutionStatus: "legacy",
        outcome: "unclassified",
        gap: null,
        candidateQuality: null,
        selectionSource: null,
        displayStatus: null,
      }),
      row(2, {
        type: "npc",
        knownCues: ["human"],
        outcome: "vocabulary-gap",
        gap: "vocabulary-gap",
        ...count(9),
      }),
      row(3, {
        type: "scene",
        knownCues: ["temple"],
        outcome: "detection-failure",
        gap: "detection-failure",
      }),
      row(4, {
        matchedAssetId: "vault-custom",
        resolutionStatus: "private",
        outcome: "private",
        gap: "not-evaluable",
        selectionSource: "private",
      }),
      row(5, {
        matchedAssetId: "vault-custom",
        resolutionStatus: "private",
        outcome: "private",
        gap: "not-evaluable",
        selectionSource: "private",
        displayStatus: "loaded",
      }),
      row(6, {
        knownCues: ["human", "diplomat"],
        unmappedCues: ["blue-headscarf", "private name"],
      }),
      row(7, { type: "scene", knownCues: ["ritual"], ...count(6) }),
      row(8, {
        type: "npc",
        knownCues: ["official"],
        lastSeenAt: "private timestamp",
      }),
    ];
    const result = await report(rows);
    expect(result.proposals.map((p) => p.archetype)).toEqual(["ritual"]);
    expect(result.summary).toMatchObject({
      rejectedRows: 2,
      unmetObservations: 6,
      eligibleObservations: 6,
      unmetShare: 1,
    });
    expect(result.reviews.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        "historical-review",
        "review-vocabulary",
        "investigate-detection",
      ]),
    );
    expect(JSON.stringify(result)).not.toMatch(
      /blue-headscarf|private name|private timestamp|diplomat/,
    );
  });

  it("retires an addressed request after catalogue change and never upgrades legacy hits to current coverage", async () => {
    const missing = row(1, {
      knownCues: ["human", "smith"],
      demographicCues: ["female"],
    });
    const assets = [portrait("smith-female", ["human", "smith"], ["female"])];
    const result = await report(
      [missing, row(2, { catalogueVersion: oldVersion, matcherVersion: 1 })],
      assets,
    );
    expect(result.proposals).toEqual([]);
    expect(result.summary).toMatchObject({
      unmetObservations: 0,
      eligibleObservations: 5,
      unmetShare: 0,
      dispositions: { resolved: 5, "historical-candidate": 5 },
    });
  });

  it("routes same-catalogue suitable candidates to resolver review; missing metadata to review before generation; incompatible demographic to variation", async () => {
    const asset = portrait("smith-male", ["human", "smith"], ["male"]);
    const catalogue = await readyArtworkCatalogue([asset]);
    if (catalogue.status !== "ready") throw new Error("fixture");
    const version = { catalogueVersion: catalogue.catalogueVersion };
    const result = await report(
      [
        row(1, {
          ...version,
          knownCues: ["smith", "human"],
          demographicCues: ["male"],
        }),
        row(2, {
          ...version,
          knownCues: ["smith", "human"],
          demographicCues: ["female"],
          ...count(8),
        }),
        row(3, {
          ...version,
          knownCues: ["smith", "human"],
          demographicCues: ["aged"],
        }),
      ],
      [asset],
    );
    expect(result.proposals[0]).toMatchObject({
      action: "vary",
      archetype: "smith",
      requiredDemographic: ["female"],
    });
    expect(result.reviews.map((r) => r.action)).toEqual(
      expect.arrayContaining(["improve-resolver", "review-metadata"]),
    );
  });

  it("keeps review decisions stable, filters by type/genre/action and does not silently sum conflicting signature counts", async () => {
    const rows = [
      row(1, { ...count(6) }),
      row(2, { type: "monster", knownCues: ["wolf"], ...count(9) }),
      row(3, { type: "scene", knownCues: ["ritual"], ...count(8) }),
      row(3, { type: "scene", knownCues: ["ritual"], ...count(9) }),
    ];
    const first = await report(rows);
    expect(first.summary.rejectedRows).toBe(1);
    const key = first.proposals.find((p) => p.archetype === "smith")!.key;
    const result = await report(rows, [], {
      type: "npc",
      genre: "fantasy",
      reason: "generate",
      reviews: { [key]: "approved" },
      limit: 1,
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({ key, review: "approved" });
    expect(result.summary.acceptedSignatures).toBe(2);
  });

  it("handles empty and unsupported samples without inventing a percentage", async () => {
    const result = await report([]);
    expect(result.summary).toMatchObject({
      acceptedSignatures: 0,
      eligibleObservations: 0,
      unmetShare: null,
    });
    expect(result.proposals).toEqual([]);
    expect(
      await report([
        row(1, { knownCues: ["wolf"], type: "monster", genre: "invented" }),
      ]),
    ).toMatchObject({ summary: { rejectedRows: 1 }, proposals: [] });
  });
});

it("considers a suitable lower-scoring public candidate before requesting another image", async () => {
  // Location score can favour secondary context over missing a mandatory place facet.
  const location = seedArtwork.find((asset) => asset.type === "location")!;
  const fallback: ArtworkAsset = {
    ...location,
    id: "castle-busy",
    primaryCues: ["castle"],
    settingCues: ["city", "interior", "rural", "road"],
    moodCues: ["busy", "quiet", "hopeful"],
    timeCues: ["night", "dusk", "winter"],
    excludes: [],
    genres: ["fantasy"],
  };
  const suitable: ArtworkAsset = {
    ...location,
    id: "castle-mountain",
    primaryCues: ["castle", "mountain"],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    excludes: [],
    genres: ["fantasy"],
  };
  const catalogue = await readyArtworkCatalogue([fallback, suitable]);
  if (catalogue.status !== "ready") throw new Error("fixture");
  // Framing, mood and time add score without changing the required castle/mountain cues.
  const result = await report(
    [
      row(1, {
        type: "location",
        knownCues: [
          "castle",
          "mountain",
          "city",
          "interior",
          "rural",
          "busy",
          "quiet",
          "hopeful",
          "night",
          "dusk",
          "winter",
        ],
        catalogueVersion: catalogue.catalogueVersion,
      }),
    ],
    [fallback, suitable],
  );
  expect(result.proposals).toEqual([]);
  expect(result.reviews[0]).toMatchObject({ action: "improve-resolver" });
  expect(result.evidence[0]?.alternativeCandidateId).toBe("castle-mountain");
});

it("recognises only an explicit scene event as a true scene gap when the picture was a location", async () => {
  const location = seedArtwork.find(
    (asset) => asset.type === "location" && asset.genres.includes("fantasy"),
  )!;
  const catalogue = await readyArtworkCatalogue([location]);
  if (catalogue.status !== "ready") throw new Error("fixture");
  const fallback = {
    type: "scene",
    matchedAssetId: location.id,
    resolutionStatus: "catalogue-match",
    outcome: "fallback",
    selectionSource: "catalogue",
    selectedAssetType: "location",
    catalogueVersion: catalogue.catalogueVersion,
  };
  const result = await report(
    [
      row(1, { ...fallback, knownCues: ["temple"], gap: "detection-failure" }),
      row(2, {
        ...fallback,
        knownCues: ["ritual", "temple"],
        gap: "catalogue-gap",
      }),
      row(3, {
        type: "atmosphere",
        knownCues: ["day"],
        catalogueVersion: catalogue.catalogueVersion,
      }),
    ],
    [location],
  );
  expect(result.proposals.map((p) => p.archetype)).toEqual(["ritual"]);
  expect(
    result.reviews.filter((r) => r.action === "investigate-detection"),
  ).toHaveLength(2);
});

it("does not let input bounds or arithmetic overflow silently skew rankings", async () => {
  await expect(
    report([row(1, count(Number.MAX_SAFE_INTEGER)), row(2, count(2))]),
  ).rejects.toThrow("safe integer");
  await expect(
    report(Array.from({ length: 10_001 }, (_, index) => row(index + 1))),
  ).rejects.toThrow("row limit");
  await expect(report([], [], { limit: 101 })).rejects.toThrow(
    "Invalid backlog limits",
  );
});

it("limits search for high-cardinality proposals and flags it in the brief", async () => {
  const ancestries = [
    "human",
    "elf",
    "dwarf",
    "halfling",
    "half-elf",
    "half-orc",
    "orc",
    "tiefling",
    "dragonborn",
    "gnome",
    "goblin",
  ];
  const ages = ["young", "adult", "aged"];
  const rows = ancestries.flatMap((ancestry, index) =>
    ages.flatMap((age, j) =>
      ["female", "male"].map((gender, k) =>
        row(index * 6 + j * 2 + k + 1, {
          knownCues: ["smith", ancestry],
          demographicCues: [age, gender],
        }),
      ),
    ),
  );
  const result = await report(rows);
  expect(result.proposals).toHaveLength(1);
  expect(result.proposals[0]).toMatchObject({
    variantSearchLimited: true,
    unmetObservations: 330,
    coverableObservations: 5,
    remainingObservations: 325,
  });
});

it("combines a generic destination or weather anchor with a more specific compatible brief without pretending conflicting variants are covered", async () => {
  const result = await report([
    row(1, { type: "location", knownCues: ["castle"], ...count(5) }),
    row(2, {
      type: "location",
      knownCues: ["castle", "mountain"],
      ...count(6),
    }),
    row(3, { type: "atmosphere", knownCues: ["fog"], ...count(5) }),
    row(4, { type: "atmosphere", knownCues: ["fog", "night"], ...count(8) }),
    row(5, { type: "atmosphere", knownCues: ["fog", "dawn"], ...count(7) }),
  ]);
  expect(
    result.proposals.map((p) => [
      p.archetype,
      p.coverableObservations,
      p.remainingObservations,
    ]),
  ).toEqual([
    ["fog", 13, 7],
    ["castle", 11, 0],
  ]);
});

it("reports stale matcher and legacy unclassified exclusions in summary.matcherExclusion", async () => {
  const staleReview = row(1, {
    matcherVersion: ARTWORK_MATCHER_VERSION - 1,
    ...count(7),
  });
  const staleCandidate = row(2, {
    matcherVersion: ARTWORK_MATCHER_VERSION - 2,
    knownCues: ["smith"],
    ...count(4),
  });
  const legacyRow = row(3, {
    catalogueVersion: null,
    matcherVersion: null,
    resolutionStatus: "legacy",
    outcome: "unclassified",
    gap: null,
    candidateQuality: null,
    selectionSource: null,
    displayStatus: null,
    ...count(11),
  });
  const currentRow = row(4, {
    knownCues: ["official"],
    ...count(6),
  });

  const withExclusions = await report(
    [staleReview, staleCandidate, legacyRow, currentRow],
    [portrait("smith-01", ["smith"])],
  );
  expect(withExclusions.summary.matcherExclusion).toEqual({
    staleMatcherRows: 2,
    staleMatcherObservations: 11,
    staleMatcherVersions: [
      ARTWORK_MATCHER_VERSION - 2,
      ARTWORK_MATCHER_VERSION - 1,
    ],
    legacyRows: 1,
    legacyObservations: 11,
  });

  const currentOnly = await report([currentRow]);
  expect(currentOnly.summary.matcherExclusion).toEqual({
    staleMatcherRows: 0,
    staleMatcherObservations: 0,
    staleMatcherVersions: [],
    legacyRows: 0,
    legacyObservations: 0,
  });
});

it("verifies historical full-catalogue matches across removed/withdrawn assets and rejects redacted IDs cleanly", async () => {
  const historicalSmith = portrait("npc-fantasy-smith-hist", [
    "human",
    "smith",
  ]);
  const v1Base = {
    ...structuredClone(BUNDLED_ARTWORK_VOCABULARY),
    schemaVersion: 2 as const,
    label: "admin-r1",
    retired: [] as string[],
    assetTags: [] as never[],
    catalogue: [historicalSmith],
    fingerprint: "",
  };
  v1Base.fingerprint = await computeArtworkVocabularyFingerprint(v1Base);
  const v1 = compileArtworkVocabulary(v1Base);

  const v2Base = {
    ...v1Base,
    label: "admin-r2",
    catalogue: [{ ...historicalSmith, withdrawn: true }],
    fingerprint: "",
  };
  v2Base.fingerprint = await computeArtworkVocabularyFingerprint(v2Base);
  const v2 = compileArtworkVocabulary(v2Base);

  const currentCatalogue = await readyArtworkCatalogue(
    v2Base.catalogue,
    v2.fingerprint,
    v2Base.catalogue,
    v2.fingerprint,
  );
  if (currentCatalogue.status !== "ready") throw new Error("fixture");

  const validHistorical = row(1, {
    vocabularyVersion: v1.fingerprint,
    catalogueVersion: v1.fingerprint,
    knownCues: ["human", "smith"],
    matchedAssetId: historicalSmith.id,
    resolutionStatus: "catalogue-match",
    outcome: "exact",
    gap: "none",
    candidateQuality: "exact",
    selectionSource: "catalogue",
    selectedAssetType: "npc",
  });
  const redactedRow = row(2, {
    vocabularyVersion: v1.fingerprint,
    catalogueVersion: v1.fingerprint,
    knownCues: ["human", "smith"],
    matchedAssetId: null,
    resolutionStatus: "catalogue-match",
    outcome: "exact",
    gap: "none",
    candidateQuality: "exact",
    selectionSource: "catalogue",
    selectedAssetType: "npc",
  });

  const backlog = buildArtworkBacklog(
    [validHistorical, redactedRow],
    v2Base.catalogue,
    currentCatalogue,
    {
      vocabularies: new Map([
        [v1.fingerprint, v1],
        [v2.fingerprint, v2],
      ]),
    },
  );
  const bySig = new Map(
    backlog.evidence.map((e) => [e.historical.signature, e]),
  );
  expect(bySig.get(signature(1))?.historical.matchedAssetId).toBe(
    historicalSmith.id,
  );
  // Historical evidence from R1 is valid (not invalid-evidence) even though R2 withdrew it.
  expect(bySig.get(signature(1))?.disposition).toBe("resolver-review");
  // Redacted ID stays null and does not validate as catalogue evidence.
  expect(bySig.get(signature(2))?.historical.matchedAssetId).toBeNull();
  expect(bySig.get(signature(2))?.disposition).toBe("historical-review");
});
