import { describe, expect, it } from "bun:test";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import { ARTWORK_MATCHER_VERSION } from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { buildIdentityCoverageReport } from "./artwork-identity-eval";
import { SYNTHETIC_IDENTITY_CATALOGUE } from "./artwork-identity-fixtures";

describe("artwork identity evaluation harness (#5964)", () => {
  it("reports deterministic synthetic fixtures and seed baseline parity offline", async () => {
    const first = await buildIdentityCoverageReport();
    const second = await buildIdentityCoverageReport();
    expect(first).toEqual(second);

    expect(first.matcherVersion).toBe(ARTWORK_MATCHER_VERSION);
    expect(first.scope).toBe("approved-aggregate-and-synthetic");
    expect(first.aggregateCoverage).toBeNull();
    expect(first.catalogueInventory).toEqual({
      totalNpc: seedArtwork.filter(
        (a) =>
          a.type === "npc" && !a.withdrawn && a.review.status === "approved",
      ).length,
      withIntendedIdentity: 0,
      identityReviewStates: {
        approved: 0,
        adjusted: 0,
        unverified: 0,
        unlabelled: seedArtwork.filter(
          (a) =>
            a.type === "npc" && !a.withdrawn && a.review.status === "approved",
        ).length,
      },
    });
    expect(first.baselineParity).toMatchObject({
      fixtures: 40,
      selectionDecisionAccuracy: { numerator: 37, denominator: 40 },
      directAssetReuse: { numerator: 16, denominator: 16 },
      hardConflicts: { numerator: 0, denominator: 23 },
      gapReasonAccuracy: { numerator: 37, denominator: 40 },
    });
    expect(first.syntheticFixtures.total).toBe(7);
    expect(first.syntheticFixtures.passed).toBe(7);
    expect(first.syntheticFixtures.hardConflicts).toBe(0);
    expect(first.syntheticFixtures.piiLeaks).toBe(0);
  });

  it("evaluates an approved aggregate D1 identity export against enriched and unlabelled catalogues", async () => {
    const identityExport = {
      protocolVersion: 1,
      countUnit: "facet-observations",
      coverageCountUnit: "observations",
      thresholds: { minObservations: 5, minDays: 2 },
      retentionDays: 180,
      coverage: {
        explicit: 10,
        unspecified: 5,
        ambiguous: 0,
        contradictory: 0,
        historicalUnknown: 0,
      },
      items: [
        {
          requestedGenre: "contemporary",
          roleCue: "guard",
          facet: "nationality",
          value: "filipino",
          outcomeBucket: "partial",
          observationCount: 8,
          distinctDays: 3,
        },
        {
          requestedGenre: "contemporary",
          roleCue: "scholar",
          facet: "complexion",
          value: "dark-brown",
          outcomeBucket: "missing",
          observationCount: 6,
          distinctDays: 2,
        },
      ],
      coarseItems: [],
      statusSummary: [],
      suppressed: { cells: 1, observations: 2 },
      truncated: false,
    };

    const legacyReport = await buildIdentityCoverageReport({ identityExport });
    expect(legacyReport.aggregateCoverage?.byFacet.nationality).toEqual({
      totalObservations: 8,
      matchedIdentity: 0,
      genericFallback: 8,
      abstentionOrGap: 0,
    });

    const enrichedReport = await buildIdentityCoverageReport({
      catalogue: [...seedArtwork, ...SYNTHETIC_IDENTITY_CATALOGUE],
      identityExport,
    });
    expect(
      enrichedReport.catalogueInventory.identityReviewStates,
    ).toMatchObject({
      approved: 4,
      adjusted: 1,
      unverified: 1,
    });
    expect(enrichedReport.aggregateCoverage?.byFacet.nationality).toEqual({
      totalObservations: 8,
      matchedIdentity: 8,
      genericFallback: 0,
      abstentionOrGap: 0,
    });
    expect(enrichedReport.aggregateCoverage?.byFacet.complexion).toEqual({
      totalObservations: 6,
      matchedIdentity: 6,
      genericFallback: 0,
      abstentionOrGap: 0,
    });
  });

  it("rejects malformed aggregate identity exports safely without fabricating counts", async () => {
    const malformed = await buildIdentityCoverageReport({
      identityExport: { bad: true },
    });
    expect(malformed.aggregateCoverage).toBeNull();
  });
});
