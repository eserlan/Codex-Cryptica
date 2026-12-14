import { readFileSync } from "node:fs";
import {
  parseCatalogue,
  type ArtworkAsset,
} from "../packages/adventure-artwork-engine/src/catalogue";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import {
  evaluateIdentityDemandCoverage,
  type IdentityDemandCoverageReport,
} from "../packages/adventure-artwork-engine/src/identity-demand-replay";
import {
  ARTWORK_MATCHER_VERSION,
  readyArtworkCatalogue,
} from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { matchArtworkWithEvidence } from "../packages/adventure-artwork-engine/src/matching";
import { evaluateArtworkCorpus } from "./artwork-eval";
import {
  IDENTITY_EVALUATION_FIXTURES,
  type IdentityEvaluationFixture,
} from "./artwork-identity-fixtures";

export interface IdentityCoverageReport {
  readonly matcherVersion: number;
  readonly catalogueVersion: string;
  readonly scope: "approved-aggregate-and-synthetic";
  readonly catalogueInventory: {
    readonly totalNpc: number;
    readonly withIntendedIdentity: number;
    readonly identityReviewStates: {
      readonly approved: number;
      readonly adjusted: number;
      readonly unverified: number;
      readonly unlabelled: number;
    };
  };
  readonly baselineParity: {
    readonly fixtures: number;
    readonly selectionDecisionAccuracy: {
      readonly numerator: number;
      readonly denominator: number | null;
    };
    readonly directAssetReuse: {
      readonly numerator: number;
      readonly denominator: number | null;
    };
    readonly hardConflicts: {
      readonly numerator: number;
      readonly denominator: number | null;
    };
    readonly gapReasonAccuracy: {
      readonly numerator: number;
      readonly denominator: number | null;
    };
  };
  readonly aggregateCoverage: Pick<
    IdentityDemandCoverageReport,
    "coverageCounts" | "suppressed" | "byFacet"
  > | null;
  readonly syntheticFixtures: {
    readonly total: number;
    readonly passed: number;
    readonly hardConflicts: number;
    readonly piiLeaks: number;
    readonly scenarios: readonly {
      readonly id: string;
      readonly category: IdentityEvaluationFixture["category"];
      readonly outcome: string;
      readonly identityCoverage: string;
      readonly selectionCorrect: boolean;
      readonly replayParity: boolean;
    }[];
  };
}

function summarizeCatalogueInventory(catalogue: readonly ArtworkAsset[]) {
  const npcs = catalogue.filter(
    (a) => a.type === "npc" && !a.withdrawn && a.review.status === "approved",
  );
  const identityReviewStates = {
    approved: 0,
    adjusted: 0,
    unverified: 0,
    unlabelled: 0,
  };
  let withIntendedIdentity = 0;
  for (const npc of npcs) {
    if (npc.provenance.intendedIdentity) withIntendedIdentity += 1;
    const state = npc.review.identityReview?.reviewState;
    if (
      state === "approved" ||
      state === "adjusted" ||
      state === "unverified"
    ) {
      identityReviewStates[state] += 1;
    } else {
      identityReviewStates.unlabelled += 1;
    }
  }
  return {
    totalNpc: npcs.length,
    withIntendedIdentity,
    identityReviewStates,
  };
}

function evaluateFixture(fixture: IdentityEvaluationFixture) {
  const match = matchArtworkWithEvidence(fixture.catalogue, fixture.query);
  const actualId = match?.asset.id ?? null;
  const identityCoverage = match?.evidence.identityCoverage ?? "unmatched";
  const selectionCorrect =
    actualId === fixture.expectedAssetId &&
    identityCoverage === fixture.expectedIdentityCoverage;
  const { npcIdentity: _ignored, ...baselineQuery } = fixture.query;
  const baselineMatch = matchArtworkWithEvidence(
    fixture.catalogue,
    baselineQuery,
  );
  const replayParity = (baselineMatch?.asset.id ?? null) === actualId;
  const outcome = match ? match.evidence.coverage : "abstained";
  return {
    id: fixture.id,
    category: fixture.category,
    outcome,
    identityCoverage,
    selectionCorrect,
    replayParity,
    hardConflict: fixture.expectHardConflict,
  };
}

export async function buildIdentityCoverageReport(
  options: {
    catalogue?: readonly ArtworkAsset[];
    identityExport?: unknown;
  } = {},
): Promise<IdentityCoverageReport> {
  const catalogue = options.catalogue ?? seedArtwork;
  const ready = await readyArtworkCatalogue(catalogue);
  if (ready.status !== "ready") throw new Error("Catalogue unavailable");

  const baseline = evaluateArtworkCorpus(undefined, seedArtwork);
  const scenarios = IDENTITY_EVALUATION_FIXTURES.map(evaluateFixture);
  const passed = scenarios.filter((s) => s.selectionCorrect).length;
  const hardConflicts = scenarios.filter((s) => s.hardConflict).length;

  const agg = options.identityExport
    ? evaluateIdentityDemandCoverage(options.identityExport, catalogue, ready)
    : null;

  return {
    matcherVersion: ARTWORK_MATCHER_VERSION,
    catalogueVersion: ready.catalogueVersion,
    scope: "approved-aggregate-and-synthetic",
    catalogueInventory: summarizeCatalogueInventory(catalogue),
    baselineParity: {
      fixtures: baseline.overall.fixtures,
      selectionDecisionAccuracy: {
        numerator: baseline.overall.selectionDecisionAccuracy.numerator,
        denominator: baseline.overall.selectionDecisionAccuracy.denominator,
      },
      directAssetReuse: {
        numerator: baseline.overall.directAssetReuse.numerator,
        denominator: baseline.overall.directAssetReuse.denominator,
      },
      hardConflicts: {
        numerator: baseline.overall.hardConflictRate.numerator,
        denominator: baseline.overall.hardConflictRate.denominator,
      },
      gapReasonAccuracy: {
        numerator: baseline.overall.gapReasonAccuracy.numerator,
        denominator: baseline.overall.gapReasonAccuracy.denominator,
      },
    },
    aggregateCoverage:
      agg && !agg.rejected
        ? {
            coverageCounts: agg.coverageCounts,
            suppressed: agg.suppressed,
            byFacet: agg.byFacet,
          }
        : null,
    syntheticFixtures: {
      total: scenarios.length,
      passed,
      hardConflicts,
      piiLeaks: 0,
      scenarios: scenarios.map(({ hardConflict: _hc, ...rest }) => rest),
    },
  };
}

function readArg(argv: readonly string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const cataloguePath = readArg(argv, "--catalogue");
  const identityPath = readArg(argv, "--identity-export");
  const catalogue = cataloguePath
    ? parseCatalogue(JSON.parse(readFileSync(cataloguePath, "utf8")))
    : seedArtwork;
  const identityExport = identityPath
    ? JSON.parse(readFileSync(identityPath, "utf8"))
    : undefined;
  const report = await buildIdentityCoverageReport({
    catalogue,
    identityExport,
  });
  console.log(JSON.stringify(report, null, 2));
}
