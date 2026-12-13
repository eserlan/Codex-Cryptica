import { describe, expect, it } from "bun:test";
import { seedArtwork } from "../src/catalogue/seed";
import type { ArtworkAsset } from "../src/catalogue";
import {
  ARTWORK_MATCHER_VERSION,
  readyArtworkCatalogue,
} from "../src/demand-telemetry";
import {
  prepareArtworkDemand,
  prioritiseArtworkDemand,
  rankPreparedDemand,
} from "../src/demand-priority-rows";

const base = (type: ArtworkAsset["type"]) =>
  seedArtwork.find((asset) => asset.type === type)!;
function asset(
  id: string,
  type: ArtworkAsset["type"],
  genres: ArtworkAsset["genres"],
  primaryCues: string[],
  demographicCues: string[] = [],
): ArtworkAsset {
  return {
    ...base(type),
    id,
    type,
    genres,
    primaryCues,
    demographicCues: type === "npc" ? demographicCues : [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    excludes: [],
  };
}
const sfInnkeeper = asset(
  "npc-sf-innkeeper-01",
  "npc",
  ["science-fiction"],
  ["innkeeper"],
);
const tavern = asset(
  "loc-fantasy-tavern-01",
  "location",
  ["fantasy"],
  ["tavern"],
);
const dwarfSmith = asset(
  "npc-fantasy-smith-01",
  "npc",
  ["fantasy"],
  ["dwarf", "smith"],
);

let n = 0;
const signature = () => (++n).toString(16).padStart(64, "0");
async function rows(assets: ArtworkAsset[]) {
  const catalogue = await readyArtworkCatalogue(assets);
  if (catalogue.status !== "ready") throw new Error("fixture");
  const miss = (changes: Record<string, unknown>) => ({
    signature: signature(),
    type: "npc",
    genre: "fantasy",
    knownCues: ["dwarf", "smith"],
    demographicCues: [],
    unmappedCues: [],
    matchedAssetId: null,
    catalogueVersion: catalogue.catalogueVersion,
    matcherVersion: ARTWORK_MATCHER_VERSION,
    resolutionStatus: "no-match",
    outcome: "catalogue-gap",
    gap: "catalogue-gap",
    candidateQuality: "none",
    selectionSource: "none",
    selectedAssetType: null,
    displayStatus: "not-observed",
    observationCount: 40,
    lastSeenAt: "2026-12-10T12:00:00.000Z",
    origin: "public-generator",
    signalKind: "generated",
    requestedGenre: "fantasy",
    matchedGenre: null,
    ...changes,
  });
  const match = (id: string, changes: Record<string, unknown>) =>
    miss({
      matchedAssetId: id,
      resolutionStatus: "catalogue-match",
      outcome: "exact",
      gap: "none",
      candidateQuality: "exact",
      selectionSource: "catalogue",
      ...changes,
    });
  return {
    catalogue,
    items: [
      miss({}),
      match(sfInnkeeper.id, {
        genre: "science-fiction",
        knownCues: ["innkeeper"],
        demographicCues: [],
        selectedAssetType: "npc",
        requestedGenre: "cyberpunk",
        matchedGenre: "science-fiction",
        observationCount: 60,
      }),
      match(tavern.id, {
        type: "location",
        knownCues: ["tavern"],
        demographicCues: [],
        selectedAssetType: "location",
        matchedGenre: "fantasy",
        observationCount: 300,
      }),
      // Two Adventure encounters of the same missing subject as the generator rows.
      miss({
        origin: "adventure",
        signalKind: "encountered",
        observationCount: 2,
      }),
      // Excluded or diagnostic rows: none of these may score.
      miss({
        selectionSource: "private",
        resolutionStatus: "private",
        matchedAssetId: "vault-custom",
        outcome: "private",
        gap: "not-evaluable",
        candidateQuality: "exact",
        origin: "adventure",
        signalKind: "encountered",
        observationCount: 7,
      }),
      miss({
        outcome: "vocabulary-gap",
        gap: "vocabulary-gap",
        knownCues: [],
        demographicCues: [],
        observationCount: 5,
      }),
      match(sfInnkeeper.id, {
        genre: "science-fiction",
        knownCues: ["innkeeper"],
        demographicCues: [],
        selectedAssetType: "npc",
        displayStatus: "loaded",
        origin: "adventure",
        signalKind: "encountered",
        requestedGenre: null,
        matchedGenre: "science-fiction",
        observationCount: 9,
      }),
      miss({
        requestedGenre: "western",
        genre: "contemporary",
        observationCount: 25,
      }),
      miss({
        origin: null,
        signalKind: null,
        requestedGenre: null,
        catalogueVersion: null,
        matcherVersion: null,
        resolutionStatus: "legacy",
        outcome: "unclassified",
        gap: null,
        candidateQuality: null,
        selectionSource: null,
        displayStatus: null,
        observationCount: 11,
      }),
      miss({
        origin: "adventure",
        signalKind: "generated",
        observationCount: 3,
      }),
      // Legacy delivery event with no attribution: delivery, not historical.
      match(sfInnkeeper.id, {
        genre: "science-fiction",
        knownCues: ["innkeeper"],
        demographicCues: [],
        selectedAssetType: "npc",
        displayStatus: "failed",
        origin: null,
        signalKind: null,
        requestedGenre: null,
        matchedGenre: null,
        observationCount: 6,
      }),
      // A signal kind without an origin stays invalid, even for delivery.
      match(sfInnkeeper.id, {
        genre: "science-fiction",
        knownCues: ["innkeeper"],
        demographicCues: [],
        selectedAssetType: "npc",
        displayStatus: "loaded",
        origin: null,
        signalKind: "encountered",
        requestedGenre: null,
        matchedGenre: null,
        observationCount: 1,
      }),
    ],
  };
}

describe("prioritiseArtworkDemand", () => {
  it("re-evaluates export rows and scores only eligible observations", async () => {
    const assets = [sfInnkeeper, tavern];
    const { catalogue, items } = await rows(assets);
    const report = prioritiseArtworkDemand(items, assets, catalogue);
    expect(report.top.map((o) => [o.key, o.score])).toEqual([
      ["npc:fantasy:dwarf+smith", 46],
      ["npc:cyberpunk:innkeeper", 30],
    ]);
    expect(report.top[0]!.observations).toEqual({
      generated: 40,
      encountered: 2,
      total: 42,
    });
    expect(report.covered.map((o) => o.key)).toEqual([
      "location:fantasy:tavern",
    ]);
    expect(report.diagnostics.observations).toEqual({
      "historical-unknown": 11,
      delivery: 15,
      "private-or-override": 7,
      "vocabulary-or-detection": 5,
      "unsupported-genre": 25,
      "non-evaluable": 0,
      invalid: 4,
    });
    // Genres the supplied catalogue has no art for; fantasy and science fiction do.
    expect(report.genresWithoutArt).toContain("western");
    expect(report.genresWithoutArt).not.toContain("fantasy");
    expect(report.genresWithoutArt).not.toContain("science-fiction");
    expect(report.genresWithoutArt).not.toContain("neutral");
    expect(report.coverage).toContainEqual({
      requestedGenre: "cyberpunk",
      type: "npc",
      missing: 0,
      fallback: 0,
      partial: 60,
      exact: 0,
      excluded: 0,
    });
  });

  it("ignores a client-supplied score or quality in the export", async () => {
    const assets = [sfInnkeeper, tavern];
    const { catalogue, items } = await rows(assets);
    const tampered = items.map((item) => ({
      ...item,
      effectiveQuality: "missing",
      score: 999,
    }));
    const report = prioritiseArtworkDemand(tampered, assets, catalogue);
    expect(report.totals.score.total).toBe(76);
  });

  it("drops a candidate once the current catalogue covers it exactly, keeping its counts", async () => {
    const assets = [sfInnkeeper, tavern, dwarfSmith];
    const { catalogue, items } = await rows(assets);
    const report = prioritiseArtworkDemand(items, assets, catalogue);
    expect(report.opportunities.map((o) => o.key)).toEqual([
      "npc:cyberpunk:innkeeper",
    ]);
    const covered = report.covered.find(
      (o) => o.key === "npc:fantasy:dwarf+smith",
    );
    expect(covered).toMatchObject({
      candidateId: dwarfSmith.id,
      observations: { generated: 40, encountered: 2, total: 42 },
    });
    expect(report.coverage).toContainEqual(
      expect.objectContaining({
        requestedGenre: "fantasy",
        type: "npc",
        exact: 42,
      }),
    );
  });

  it("filters by origin, type, requested genre and quality without touching diagnostics", async () => {
    const assets = [sfInnkeeper, tavern];
    const { catalogue, items } = await rows(assets);
    const adventure = prioritiseArtworkDemand(items, assets, catalogue, {
      filters: { origin: "adventure" },
    });
    expect(adventure.top).toMatchObject([
      { key: "npc:fantasy:dwarf+smith", score: 6 },
    ]);
    expect(adventure.diagnostics.observations.delivery).toBe(15);
    const partial = prioritiseArtworkDemand(items, assets, catalogue, {
      filters: { quality: "partial", requestedGenre: "cyberpunk", type: "npc" },
    });
    expect(partial.top.map((o) => o.key)).toEqual(["npc:cyberpunk:innkeeper"]);
  });

  it("refuses conflicting attribution for one signature instead of merging it", async () => {
    const assets = [sfInnkeeper];
    const { catalogue, items } = await rows(assets);
    const first = items[0]!;
    const report = prioritiseArtworkDemand(
      [first, { ...first, origin: "adventure", signalKind: "encountered" }],
      assets,
      catalogue,
    );
    expect(report.opportunities).toEqual([]);
    expect(report.diagnostics.observations.invalid).toBe(40);
  });

  it("re-ranks prepared rows with new weights exactly like a full run", async () => {
    const assets = [sfInnkeeper, tavern];
    const { catalogue, items } = await rows(assets);
    const prepared = prepareArtworkDemand(items, assets, catalogue);
    const options = { weights: { encountered: 7 } };
    expect(rankPreparedDemand(prepared, options)).toEqual(
      prioritiseArtworkDemand(items, assets, catalogue, options),
    );
  });

  it("records a neutral fallback candidate's own genre, not the request's", async () => {
    const rain = asset(
      "atmo-neutral-rain-01",
      "atmosphere",
      ["neutral"],
      ["rain"],
    );
    const catalogue = await readyArtworkCatalogue([rain]);
    if (catalogue.status !== "ready") throw new Error("fixture");
    const report = prioritiseArtworkDemand(
      [
        {
          signature: "f".repeat(64),
          type: "atmosphere",
          genre: "fantasy",
          knownCues: ["rain"],
          demographicCues: [],
          unmappedCues: [],
          matchedAssetId: rain.id,
          catalogueVersion: catalogue.catalogueVersion,
          matcherVersion: ARTWORK_MATCHER_VERSION,
          resolutionStatus: "catalogue-match",
          outcome: "fallback",
          gap: "catalogue-gap",
          candidateQuality: "fallback",
          selectionSource: "catalogue",
          selectedAssetType: "atmosphere",
          displayStatus: "not-observed",
          observationCount: 4,
          lastSeenAt: "2026-12-10T12:00:00.000Z",
          origin: "adventure",
          signalKind: "encountered",
          requestedGenre: "fantasy",
          matchedGenre: "neutral",
        },
      ],
      [rain],
      catalogue,
    );
    expect(report.top).toMatchObject([
      { key: "atmosphere:fantasy:rain", matchedGenres: ["neutral"], score: 9 },
    ]);
  });

  it("summarizes matcher versions and filters observations by matcherVersion without altering diagnostics", async () => {
    const assets = [sfInnkeeper, tavern];
    const { catalogue, items } = await rows(assets);
    const vCurrent = items[0]!; // 40 generated, current matcher
    const vOlder = {
      ...(items[3] as Record<string, unknown>),
      matcherVersion: ARTWORK_MATCHER_VERSION - 1,
      observationCount: 5,
    };
    const vOlderTwo = {
      ...(items[1] as Record<string, unknown>),
      matcherVersion: ARTWORK_MATCHER_VERSION - 2,
      observationCount: 12,
    };
    const deliveryOlder = items[6]!; // delivery diagnostic
    const prepared = prepareArtworkDemand(
      [vCurrent, vOlder, vOlderTwo, deliveryOlder],
      assets,
      catalogue,
    );
    expect(prepared.matcherVersions).toEqual([
      ARTWORK_MATCHER_VERSION - 2,
      ARTWORK_MATCHER_VERSION - 1,
      ARTWORK_MATCHER_VERSION,
    ]);
    expect(prepared.matcherBreakdown).toEqual({
      currentVersion: ARTWORK_MATCHER_VERSION,
      currentRows: 1,
      currentObservations: 40,
      olderRows: 2,
      olderObservations: 17,
      olderVersions: [ARTWORK_MATCHER_VERSION - 2, ARTWORK_MATCHER_VERSION - 1],
    });

    const filteredCurrent = rankPreparedDemand(prepared, {
      filters: { matcherVersion: ARTWORK_MATCHER_VERSION },
    });
    expect(filteredCurrent.totals.observations).toEqual({
      generated: 40,
      encountered: 0,
      total: 40,
    });
    expect(filteredCurrent.matcherBreakdown).toEqual(prepared.matcherBreakdown);
    expect(filteredCurrent.diagnostics.observations.delivery).toBe(9);

    const filteredOlder = rankPreparedDemand(prepared, {
      filters: { matcherVersion: ARTWORK_MATCHER_VERSION - 1 },
    });
    expect(filteredOlder.totals.observations).toEqual({
      generated: 0,
      encountered: 5,
      total: 5,
    });
  });
});
