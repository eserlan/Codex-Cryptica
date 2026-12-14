import { describe, expect, it } from "bun:test";
import { CurationReviewsSchema } from "schema";
import type { ArtworkAsset } from "../src/catalogue";
import { parseCatalogue } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  withArtworkVocabulary,
} from "../src/vocabulary";
import { buildArtworkBacklog } from "../src/curation-backlog";
import {
  assetReviewedIdentity,
  legacyUnknownIdentityContext,
  representativeIdentityContext,
  requestedIdentityContext,
} from "../src/curation-identity";
import { replayIdentityDemand } from "../src/curation-identity-demand";
import { identityGapToProposal } from "../src/curation-proposals";
import {
  prepareArtworkDemand,
  prioritiseArtworkDemand,
  rankPreparedDemand,
} from "../src/demand-priority-rows";
import { parseDemandExport } from "../src/demand-replay";
import {
  ARTWORK_MATCHER_VERSION,
  readyArtworkCatalogue,
} from "../src/demand-telemetry";
import type { IdentityDemandExport } from "../src/vocabulary/identity-demand";

const baseNpc = seedArtwork.find((asset) => asset.type === "npc")!;

function makeNpcAsset(
  id: string,
  genres: ArtworkAsset["genres"],
  primaryCues: string[],
  demographicCues: string[] = [],
  reviewedIdentity?: Record<string, unknown>,
): ArtworkAsset {
  const asset: ArtworkAsset = {
    ...baseNpc,
    id,
    genres,
    primaryCues,
    demographicCues,
    settingCues: [],
    moodCues: [],
    timeCues: [],
    excludes: [],
    alt: "Portrait with olive skin and dark wavy hair",
  };
  if (reviewedIdentity) {
    (asset as ArtworkAsset & { reviewedIdentity?: unknown }).reviewedIdentity =
      reviewedIdentity;
  }
  return asset;
}

function makeIdentityExport(
  overrides: Partial<IdentityDemandExport> = {},
): IdentityDemandExport {
  return {
    protocolVersion: 1,
    countUnit: "facet-observations",
    coverageCountUnit: "observations",
    thresholds: { minObservations: 5, minDays: 2 },
    retentionDays: 180,
    coverage: {
      explicit: 10,
      unspecified: 8,
      ambiguous: 0,
      contradictory: 0,
      historicalUnknown: 0,
    },
    items: [],
    coarseItems: [],
    statusSummary: [],
    suppressed: { cells: 0, observations: 0 },
    truncated: false,
    ...overrides,
  };
}

function makeV4Row(
  n: number,
  catalogueVersion: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    signature: n.toString(16).padStart(64, "0"),
    type: "npc",
    genre: "cyberpunk",
    knownCues: ["human", "official"],
    demographicCues: ["adult", "female"],
    unmappedCues: [],
    matchedAssetId: null,
    catalogueVersion,
    matcherVersion: ARTWORK_MATCHER_VERSION,
    resolutionStatus: "no-match",
    outcome: "catalogue-gap",
    gap: "catalogue-gap",
    candidateQuality: "none",
    selectionSource: "none",
    selectedAssetType: null,
    displayStatus: "not-observed",
    observationCount: 8,
    hitCount: 8,
    lastSeenAt: "2026-12-10T12:00:00.000Z",
    origin: "public-generator",
    signalKind: "generated",
    requestedGenre: "cyberpunk",
    matchedGenre: null,
    ...overrides,
  };
}

describe("curation-identity & identity-demand replay (#5961)", () => {
  it("produces distinct requested-identity, representative-diversity, and legacy-unknown proposals without dimension conflation", async () => {
    const assets: ArtworkAsset[] = [];
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") throw new Error("catalogue");

    const v4Rows = [
      makeV4Row(1, catalogue.catalogueVersion, {
        genre: "cyberpunk",
        requestedGenre: "cyberpunk",
        knownCues: ["human", "official"],
        demographicCues: ["adult", "female"],
        observationCount: 10,
        hitCount: 10,
      }),
    ];

    const identityDemand = makeIdentityExport({
      coverage: {
        explicit: 7,
        unspecified: 8,
        ambiguous: 0,
        contradictory: 0,
        historicalUnknown: 4,
      },
      items: [
        {
          requestedGenre: "cyberpunk",
          roleCue: "official",
          facet: "nationality",
          value: "filipino",
          outcomeBucket: "missing",
          observationCount: 7,
          distinctDays: 3,
        },
      ],
      coarseItems: [
        {
          facet: "complexion",
          value: "medium-brown",
          observationCount: 6,
          distinctDays: 2,
        },
        {
          facet: "nationality",
          value: "japanese",
          observationCount: 5,
          distinctDays: 2,
        },
      ],
    });

    const report = buildArtworkBacklog(v4Rows, assets, catalogue, {
      identityDemand,
    });

    const requested = report.proposals.find(
      (p) => p.identityContext?.variantMode === "requested-identity",
    );
    const representative = report.proposals.find(
      (p) => p.identityContext?.variantMode === "representative-diversity",
    );
    expect(requested).toBeDefined();
    expect(representative).toBeDefined();

    // Requested Filipino official proposal
    expect(requested).toMatchObject({
      key: "npc:cyberpunk:official:official:any:id-nationality-filipino",
      type: "npc",
      genre: "cyberpunk",
      archetype: "official",
      action: "generate",
      countUnit: "facet-observations",
      coverableObservations: 7,
      requiredPrimary: ["official"],
      requiredDemographic: [],
      existingArchetypeAssetIds: [],
      existingIdentityAssetIds: [],
    });
    expect(requested!.identityContext).toEqual(
      requestedIdentityContext("nationality", "filipino", {
        representativeVariantSuggested: true,
      }),
    );
    expect(requested!.identityContext!.nonDeterministicContext).toBe(true);
    expect(requested!.identityContext!.facets.culturalHeritage).toEqual({
      requirement: "unknown",
      values: [],
      status: "unspecified",
    });

    // Generic corporate proposal gets representative-diversity with NO invented nationality/heritage
    expect(representative!.identityContext?.variantMode).toBe(
      "representative-diversity",
    );
    expect(representative!.identityContext?.facets.nationality).toEqual({
      requirement: "unknown",
      values: [],
      status: "unspecified",
    });
    expect(representative!.identityContext?.facets.culturalHeritage).toEqual({
      requirement: "unknown",
      values: [],
      status: "unspecified",
    });
    // Coarse visual appearance hint is optional only (never nationality)
    expect(representative!.identityContext?.facets.complexion).toEqual({
      requirement: "optional",
      value: "medium-brown",
      status: "explicit",
    });
    expect(
      representative!.identityContext?.representativeAppearanceHints,
    ).toEqual([{ facet: "complexion", value: "medium-brown" }]);

    // Every emitted proposal key matches CurationReviewsSchema
    const reviewPayload = Object.fromEntries(
      report.proposals.map((p) => [p.key, "approved" as const]),
    );
    expect(() => CurationReviewsSchema.parse(reviewPayload)).not.toThrow();

    // Legacy / historicalUnknown remains legacy-unknown with every facet unknown
    const legacyBacklog = buildArtworkBacklog(v4Rows, assets, catalogue);
    expect(legacyBacklog.proposals[0]?.identityContext).toEqual(
      legacyUnknownIdentityContext("historical-unknown"),
    );
    const historicalOnlyBacklog = buildArtworkBacklog(
      v4Rows,
      assets,
      catalogue,
      {
        identityDemand: makeIdentityExport({
          coverage: {
            explicit: 0,
            unspecified: 0,
            ambiguous: 0,
            contradictory: 0,
            historicalUnknown: 12,
          },
        }),
      },
    );
    expect(historicalOnlyBacklog.proposals[0]?.identityContext).toEqual(
      legacyUnknownIdentityContext("historical-unknown"),
    );
  });

  it("merges outcomeBuckets without summing distinctDays, avoids double counting multi-value facets, and keeps suppressed cells hidden", async () => {
    const assets: ArtworkAsset[] = [];
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") throw new Error("catalogue");

    const v4Rows = [
      makeV4Row(1, catalogue.catalogueVersion, {
        observationCount: 12,
        hitCount: 12,
      }),
    ];

    const identityDemand = makeIdentityExport({
      coverage: {
        explicit: 9,
        unspecified: 3,
        ambiguous: 0,
        contradictory: 0,
        historicalUnknown: 0,
      },
      items: [
        // Mixed heritage emits two facet-observations for the same genre/role across two buckets
        {
          requestedGenre: "cyberpunk",
          roleCue: "official",
          facet: "culturalHeritage",
          value: "filipino",
          outcomeBucket: "missing",
          observationCount: 5,
          distinctDays: 2,
        },
        {
          requestedGenre: "cyberpunk",
          roleCue: "official",
          facet: "culturalHeritage",
          value: "filipino",
          outcomeBucket: "partial",
          observationCount: 4,
          distinctDays: 3,
        },
        {
          requestedGenre: "cyberpunk",
          roleCue: "official",
          facet: "culturalHeritage",
          value: "spanish",
          outcomeBucket: "missing",
          observationCount: 6,
          distinctDays: 2,
        },
      ],
      suppressed: { cells: 4, observations: 9 },
    });

    const backlog = buildArtworkBacklog(v4Rows, assets, catalogue, {
      identityDemand,
    });

    // v4 summary stays strictly in `observations` (no facet-observation inflation)
    expect(backlog.countUnit).toBe("observations");
    expect(backlog.summary.eligibleObservations).toBe(12);
    expect(backlog.summary.unmetObservations).toBe(12);

    // Merged Filipino heritage gap sums observationCount (5+4=9) and takes Math.max(distinctDays) = 3 (never 5!)
    const filipinoGap = backlog.identityGaps?.find(
      (g) => g.facet === "culturalHeritage" && g.value === "filipino",
    );
    expect(filipinoGap).toMatchObject({
      observations: 9,
      evaluableObservations: 9,
      distinctDaysAtLeast: 3,
      mergedBuckets: 2,
      byOutcome: {
        missing: 5,
        partial: 4,
        fallback: 0,
        exact: 0,
        excluded: 0,
      },
      countUnit: "facet-observations",
      origin: "public-generator",
    });

    // Suppressed counts are aggregate-only
    expect(backlog.identitySummary?.suppressed).toEqual({
      cells: 4,
      observations: 9,
    });
    expect(JSON.stringify(backlog.identitySummary)).not.toContain(
      "suppressedValue",
    );
  });

  it("distinguishes missing art (generate), generic role coverage without identity (vary), and reviewed identity coverage (suppressed)", async () => {
    const genericSciFiOfficial = makeNpcAsset(
      "npc-scifi-official-01",
      ["science-fiction"], // reviewed fallback genre for cyberpunk NPC
      ["human", "official"],
      ["adult", "female"],
    );
    const filipinoOfficial = makeNpcAsset(
      "npc-cyberpunk-official-02",
      ["cyberpunk"],
      ["human", "official"],
      ["adult", "female"],
      { nationality: ["filipino"] },
    );

    const identityDemand = makeIdentityExport({
      items: [
        {
          requestedGenre: "cyberpunk",
          roleCue: "official",
          facet: "nationality",
          value: "filipino",
          outcomeBucket: "exact", // v4 matched generic portrait
          observationCount: 8,
          distinctDays: 3,
        },
        {
          requestedGenre: "pirate",
          roleCue: "merchant",
          facet: "nationality",
          value: "ghanaian",
          outcomeBucket: "missing",
          observationCount: 6,
          distinctDays: 2,
        },
      ],
    });

    // 1. With generic official only -> Filipino official is "vary", Ghanaian pirate merchant is "generate"
    const genericCat = await readyArtworkCatalogue([genericSciFiOfficial]);
    if (genericCat.status !== "ready") throw new Error("cat");
    const backlogGenericOnly = buildArtworkBacklog(
      [],
      [genericSciFiOfficial],
      genericCat,
      { identityDemand },
    );
    const varyProposal = backlogGenericOnly.proposals.find(
      (p) =>
        p.key === "npc:cyberpunk:official:official:any:id-nationality-filipino",
    );
    const generateProposal = backlogGenericOnly.proposals.find(
      (p) =>
        p.key === "npc:pirate:merchant:merchant:any:id-nationality-ghanaian",
    );
    expect(varyProposal).toMatchObject({
      action: "vary",
      existingArchetypeAssetIds: ["npc-scifi-official-01"],
      existingIdentityAssetIds: [],
    });
    expect(generateProposal).toMatchObject({
      action: "generate",
      existingArchetypeAssetIds: [],
      existingIdentityAssetIds: [],
    });

    // 2. With reviewed Filipino official asset -> Filipino gap becomes identity-covered & suppressed from proposals
    const coveredCat = await readyArtworkCatalogue([
      genericSciFiOfficial,
      filipinoOfficial,
    ]);
    if (coveredCat.status !== "ready") throw new Error("cat");
    const backlogCovered = buildArtworkBacklog(
      [],
      [genericSciFiOfficial, filipinoOfficial],
      coveredCat,
      { identityDemand },
    );
    expect(
      backlogCovered.proposals.some(
        (p) =>
          p.key ===
          "npc:cyberpunk:official:official:any:id-nationality-filipino",
      ),
    ).toBe(false);
    const coveredGap = backlogCovered.identityGaps?.find(
      (g) => g.value === "filipino",
    );
    expect(coveredGap?.disposition).toBe("identity-covered");
    expect(coveredGap?.existingIdentityAssetIds).toEqual([
      "npc-cyberpunk-official-02",
    ]);

    // 3. assetReviewedIdentity never scrapes alt/prompt prose
    expect(assetReviewedIdentity(genericSciFiOfficial)).toBeNull();
  });

  it("routes ambiguous/contradictory statusSummary to review-identity-signal and rejects unrecognised/private cues safely", async () => {
    const assets: ArtworkAsset[] = [];
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") throw new Error("catalogue");

    const dirtyExport = makeIdentityExport({
      items: [
        // Private prose / invalid injection in value or roleCue
        {
          requestedGenre: "cyberpunk",
          roleCue: "corporate",
          facet: "nationality",
          value: "apolonia-cruz-manila" as never,
          outcomeBucket: "missing",
          observationCount: 9,
          distinctDays: 3,
        },
        // Fantasy ancestry smuggled into culturalHeritage
        {
          requestedGenre: "fantasy",
          roleCue: "smith",
          facet: "culturalHeritage",
          value: "elf",
          outcomeBucket: "missing",
          observationCount: 8,
          distinctDays: 2,
        },
        // Roleless item
        {
          requestedGenre: "fantasy",
          roleCue: "",
          facet: "nationality",
          value: "filipino",
          outcomeBucket: "missing",
          observationCount: 6,
          distinctDays: 2,
        },
      ],
      statusSummary: [
        {
          facet: "nationality",
          resolution: "ambiguous",
          observationCount: 7,
          distinctDays: 3,
        },
        {
          facet: "hairColour",
          resolution: "contradictory",
          observationCount: 5,
          distinctDays: 2,
        },
      ],
    });

    const report = buildArtworkBacklog([], assets, catalogue, {
      identityDemand: dirtyExport,
    });
    expect(report.proposals).toEqual([]);
    expect(report.identitySummary?.unknownVocabularyRows).toBe(2);
    expect(report.identitySummary?.unknownVocabularyObservations).toBe(17);
    expect(report.identitySummary?.rolelessItems).toHaveLength(1);
    expect(report.reviews.map((r) => r.action)).toEqual([
      "review-identity-signal",
      "review-identity-signal",
      "review-vocabulary",
    ]);
    // Raw unrecognised terms never appear anywhere in serialized output
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("apolonia");
    expect(serialized).not.toContain("manila");

    // Malformed top-level identityDemand does not poison v4 proposals or priority ranking
    const v4Rows = [makeV4Row(1, catalogue.catalogueVersion)];
    const baselinePriority = prioritiseArtworkDemand(v4Rows, assets, catalogue);
    const malformedPriority = prioritiseArtworkDemand(
      v4Rows,
      assets,
      catalogue,
      {
        identityDemand: { protocolVersion: 99, broken: true },
      },
    );
    expect(malformedPriority.top).toEqual(baselinePriority.top);
    expect(malformedPriority.totals).toEqual(baselinePriority.totals);
    expect(malformedPriority.identityReport?.rejected).toBe(true);
  });

  it("caps identity variants per (genre, roleCue) at 32, preserves filtering, and ranks unmet/partial before generic-only covered", async () => {
    const genericOfficial = makeNpcAsset(
      "npc-cyberpunk-official-01",
      ["cyberpunk"],
      ["human", "official"],
    );
    const catalogue = await readyArtworkCatalogue([genericOfficial]);
    if (catalogue.status !== "ready") throw new Error("cat");

    const nationalities = [
      "american",
      "argentine",
      "australian",
      "brazilian",
      "british",
      "canadian",
      "chinese",
      "colombian",
      "egyptian",
      "ethiopian",
      "filipino",
      "french",
      "german",
      "ghanaian",
      "greek",
      "indian",
      "indonesian",
      "irish",
      "italian",
      "japanese",
      "kenyan",
      "korean",
      "mexican",
      "moroccan",
      "nigerian",
      "pakistani",
      "polish",
      "portuguese",
      "russian",
      "south-african",
      "spanish",
      "turkish",
      "ukrainian",
      "vietnamese",
    ];
    const items = nationalities.map((value, idx) => ({
      requestedGenre: "cyberpunk" as const,
      roleCue: "official",
      facet: "nationality" as const,
      value,
      // Give the last two an unmet missing bucket so they rank ahead of exact-only
      outcomeBucket: idx >= 32 ? ("missing" as const) : ("exact" as const),
      observationCount: 10,
      distinctDays: 2,
    }));

    const backlog = buildArtworkBacklog([], [genericOfficial], catalogue, {
      limit: 50,
      identityDemand: makeIdentityExport({ items }),
    });
    expect(backlog.proposals).toHaveLength(32);
    expect(backlog.proposals[0]?.variantSearchLimited).toBe(true);
    expect(backlog.proposals[0]?.identityDemand?.byOutcome.missing).toBe(10);

    const pirateFiltered = buildArtworkBacklog(
      [],
      [genericOfficial],
      catalogue,
      {
        genre: "pirate",
        identityDemand: makeIdentityExport({ items }),
      },
    );
    expect(pirateFiltered.proposals).toEqual([]);
    expect(pirateFiltered.identityGaps).toEqual([]);
  });

  it("keeps parseDemandExport, prepareArtworkDemand, rankPreparedDemand, and representativeIdentityContext invariants intact", async () => {
    const parsed = parseDemandExport({
      items: [{ a: 1 }],
      identityDemand: makeIdentityExport(),
    });
    expect(parsed.items).toEqual([{ a: 1 }]);
    expect(parsed.identityDemand).toBeDefined();

    const rep = representativeIdentityContext({
      hints: [
        { facet: "complexion", value: "dark-brown" },
        { facet: "complexion", value: "pale" }, // ignored duplicate visual facet
      ],
    });
    expect(rep.facets.nationality.requirement).toBe("unknown");
    expect(rep.facets.culturalHeritage.requirement).toBe("unknown");
    expect(rep.facets.complexion).toEqual({
      requirement: "optional",
      value: "dark-brown",
      status: "explicit",
    });
    expect(rep.representativeAppearanceHints).toEqual([
      { facet: "complexion", value: "dark-brown" },
    ]);

    const assets: ArtworkAsset[] = [];
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") throw new Error("cat");
    const v4Rows = [makeV4Row(1, catalogue.catalogueVersion)];
    const identityDemand = makeIdentityExport({
      items: [
        {
          requestedGenre: "cyberpunk",
          roleCue: "official",
          facet: "nationality",
          value: "filipino",
          outcomeBucket: "missing",
          observationCount: 8,
          distinctDays: 2,
        },
      ],
    });
    const prepared = prepareArtworkDemand(
      v4Rows,
      assets,
      catalogue,
      undefined,
      identityDemand,
    );
    const ranked = rankPreparedDemand(prepared);
    const direct = prioritiseArtworkDemand(v4Rows, assets, catalogue, {
      identityDemand,
    });
    expect(ranked).toEqual(direct);
    expect(ranked.totals.observations.generated).toBe(8);
    expect(ranked.identityReport?.gaps).toHaveLength(1);

    const gapProposal = identityGapToProposal(ranked.identityReport!.gaps[0]!);
    expect(gapProposal?.identityContext?.variantMode).toBe(
      "requested-identity",
    );
    expect(replayIdentityDemand(undefined, assets)).toBeNull();
  });

  it("supports active dynamic vocabulary role cues and scales cleanly over 450+ identity cells", async () => {
    const assets = parseCatalogue(seedArtwork);
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") throw new Error("cat");

    const corporateExport = makeIdentityExport({
      items: [
        {
          requestedGenre: "cyberpunk",
          roleCue: "corporate",
          facet: "nationality",
          value: "filipino",
          outcomeBucket: "missing",
          observationCount: 9,
          distinctDays: 3,
        },
      ],
    });
    const bundledBacklog = buildArtworkBacklog([], assets, catalogue, {
      identityDemand: corporateExport,
    });
    expect(bundledBacklog.proposals).toEqual([]);
    expect(bundledBacklog.identitySummary?.unknownVocabularyRows).toBe(1);
    expect(JSON.stringify(bundledBacklog)).not.toContain("corporate");

    const doc = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
    doc.entries.push({
      word: "corporate",
      facets: ["specific-role"],
      synonyms: [],
    });
    const dynamicVocab = compileArtworkVocabulary(doc);
    const dynamicBacklog = withArtworkVocabulary(dynamicVocab, () =>
      buildArtworkBacklog([], assets, catalogue, {
        identityDemand: corporateExport,
      }),
    );
    expect(dynamicBacklog.identitySummary?.unknownVocabularyRows).toBe(0);
    expect(dynamicBacklog.proposals[0]?.key).toBe(
      "npc:cyberpunk:corporate:corporate:any:id-nationality-filipino",
    );

    // Worst-case scale check: 450 items + 200 coarseItems against full seedArtwork
    const scaleItems = Array.from({ length: 450 }, (_, idx) => ({
      requestedGenre: (
        ["cyberpunk", "fantasy", "pirate", "horror", "western"] as const
      )[idx % 5]!,
      roleCue: (
        ["official", "merchant", "guard", "scholar", "traveller"] as const
      )[Math.floor(idx / 90) % 5]!,
      facet: "nationality" as const,
      value: [
        "filipino",
        "japanese",
        "ghanaian",
        "mexican",
        "irish",
        "korean",
        "nigerian",
        "brazilian",
        "indian",
        "egyptian",
        "polish",
        "greek",
        "turkish",
        "colombian",
        "vietnamese",
        "french",
        "german",
        "italian",
        "spanish",
        "portuguese",
      ][idx % 20]!,
      outcomeBucket: idx % 2 === 0 ? ("missing" as const) : ("exact" as const),
      observationCount: 6 + (idx % 10),
      distinctDays: 2,
    }));
    const scaleCoarse = Array.from({ length: 200 }, (_, idx) => ({
      facet: "complexion" as const,
      value: ["medium-brown", "dark-brown", "olive", "light-brown", "pale"][
        idx % 5
      ]!,
      observationCount: 5 + idx,
      distinctDays: 2,
    }));
    const scaleReport = buildArtworkBacklog([], assets, catalogue, {
      limit: 100,
      identityDemand: makeIdentityExport({
        items: scaleItems,
        coarseItems: scaleCoarse,
      }),
    });
    expect(scaleReport.identityGaps?.length).toBeGreaterThan(0);
    expect(() =>
      CurationReviewsSchema.parse(
        Object.fromEntries(
          scaleReport.proposals.map((p) => [p.key, "approved" as const]),
        ),
      ),
    ).not.toThrow();
  });
});
