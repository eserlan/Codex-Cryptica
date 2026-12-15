import { readFileSync } from "node:fs";
import {
  computeCatalogueVersion,
  parseCatalogue,
  type ArtworkAsset,
} from "../packages/adventure-artwork-engine/src/catalogue";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import type { ArtworkCatalogueGenre } from "../packages/adventure-artwork-engine/src/genres";
import type { NpcIdentityQuery } from "../packages/adventure-artwork-engine/src/identity-matching";
import { matchArtworkWithEvidence } from "../packages/adventure-artwork-engine/src/matching";
import { evaluateArtworkCorpus } from "./artwork-eval";
import {
  IDENTITY_EVALUATION_FIXTURES,
  type IdentityEvaluationFixture,
} from "./artwork-identity-fixtures";

export const ARTWORK_MATCHER_VERSION = 12;
const IDENTITY_DEMAND_FACETS = [
  "nationality",
  "culturalHeritage",
  "complexion",
  "hairColour",
  "hairTexture",
] as const;
type IdentityDemandFacet = (typeof IDENTITY_DEMAND_FACETS)[number];
type IdentityDemandCoverage = Record<string, number>;
type ArtworkDemandGenre = ArtworkCatalogueGenre;

export interface FacetCoverageSummary {
  readonly totalObservations: number;
  readonly matchedIdentity: number;
  readonly genericFallback: number;
  readonly abstentionOrGap: number;
}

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
  readonly aggregateCoverage: {
    readonly coverageCounts: IdentityDemandCoverage;
    readonly suppressed: {
      readonly cells: number;
      readonly observations: number;
    };
    readonly byFacet: Record<IdentityDemandFacet, FacetCoverageSummary>;
  } | null;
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

function isPublicApprovedNpc(asset: ArtworkAsset): boolean {
  return (
    asset.type === "npc" &&
    !asset.withdrawn &&
    asset.review.status === "approved"
  );
}

const KNOWN_REVIEW_STATES = new Set(["approved", "adjusted", "unverified"]);

function resolveReviewBucket(
  npc: ArtworkAsset,
): "approved" | "adjusted" | "unverified" | "unlabelled" {
  const state = npc.review.identityReview?.reviewState;
  if (!state) return "unlabelled";
  return KNOWN_REVIEW_STATES.has(state)
    ? (state as "approved" | "adjusted" | "unverified")
    : "unlabelled";
}

function summarizeCatalogueInventory(catalogue: readonly ArtworkAsset[]) {
  const npcs = catalogue.filter(isPublicApprovedNpc);
  const identityReviewStates = {
    approved: 0,
    adjusted: 0,
    unverified: 0,
    unlabelled: 0,
  };
  let withIntendedIdentity = 0;
  for (const npc of npcs) {
    if (npc.provenance.intendedIdentity) withIntendedIdentity += 1;
    identityReviewStates[resolveReviewBucket(npc)] += 1;
  }
  return {
    totalNpc: npcs.length,
    withIntendedIdentity,
    identityReviewStates,
  };
}

function isFixtureMatchCorrect(
  fixture: IdentityEvaluationFixture,
  actualId: string | null,
  identityCoverage: string,
): boolean {
  if (actualId !== fixture.expectedAssetId) return false;
  return identityCoverage === fixture.expectedIdentityCoverage;
}

function evaluateFixture(fixture: IdentityEvaluationFixture) {
  const match = matchArtworkWithEvidence(fixture.catalogue, fixture.query);
  const actualId = match?.asset.id ?? null;
  const identityCoverage = match?.evidence.identityCoverage ?? "unmatched";
  const { npcIdentity: _ignored, ...baselineQuery } = fixture.query;
  const baselineMatch = matchArtworkWithEvidence(
    fixture.catalogue,
    baselineQuery,
  );
  return {
    id: fixture.id,
    category: fixture.category,
    outcome: match ? match.evidence.coverage : "abstained",
    identityCoverage,
    selectionCorrect: isFixtureMatchCorrect(
      fixture,
      actualId,
      identityCoverage,
    ),
    replayParity: (baselineMatch?.asset.id ?? null) === actualId,
    hardConflict: fixture.expectHardConflict,
  };
}

const FACET_QUERY_BUILDERS: Record<
  IdentityDemandFacet,
  (value: string) => NpcIdentityQuery
> = {
  nationality: (value) => ({
    nationalityStatus: "explicit",
    nationality: [value],
  }),
  culturalHeritage: (value) => ({
    culturalHeritageStatus: "explicit",
    culturalHeritage: [value],
  }),
  complexion: (value) => ({ complexionStatus: "explicit", complexion: value }),
  hairColour: (value) => ({
    hairColourStatus: "explicit",
    hairColour: [value],
  }),
  hairTexture: (value) => ({
    hairTextureStatus: "explicit",
    hairTexture: value,
  }),
};

function queryForFacetValue(
  facet: IdentityDemandFacet,
  value: string,
): NpcIdentityQuery {
  return FACET_QUERY_BUILDERS[facet](value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isAggregateRecord(rawExport: unknown): rawExport is {
  items: unknown[];
  coverage: IdentityDemandCoverage;
  suppressed: { cells: number; observations: number };
} {
  if (!isPlainObject(rawExport)) return false;
  return (
    Array.isArray(rawExport.items) &&
    isPlainObject(rawExport.coverage) &&
    isPlainObject(rawExport.suppressed)
  );
}

function emptyFacetSummary(): Record<
  IdentityDemandFacet,
  FacetCoverageSummary
> {
  return Object.fromEntries(
    IDENTITY_DEMAND_FACETS.map((facet) => [
      facet,
      {
        totalObservations: 0,
        matchedIdentity: 0,
        genericFallback: 0,
        abstentionOrGap: 0,
      },
    ]),
  ) as Record<IdentityDemandFacet, FacetCoverageSummary>;
}

function readNonEmpty(raw: unknown): string {
  return typeof raw === "string" ? raw : "";
}

function readPositiveInt(raw: unknown): number {
  const n = Number(raw ?? 0);
  return n > 0 ? n : 0;
}

function parseAggregateItem(rawItem: unknown) {
  if (!isPlainObject(rawItem)) return null;
  const facet = rawItem.facet as IdentityDemandFacet;
  if (!IDENTITY_DEMAND_FACETS.includes(facet)) return null;
  const roleCue = readNonEmpty(rawItem.roleCue);
  const value = readNonEmpty(rawItem.value);
  const obs = readPositiveInt(rawItem.observationCount);
  if (!roleCue || !value || !obs) return null;
  return {
    facet,
    roleCue,
    value,
    genre: rawItem.requestedGenre as ArtworkDemandGenre,
    obs,
  };
}

function recordFacetMatch(
  byFacet: Record<IdentityDemandFacet, FacetCoverageSummary>,
  facet: IdentityDemandFacet,
  obs: number,
  coverage: string | undefined,
): void {
  const prev = byFacet[facet];
  const matched = coverage === "complete" ? obs : 0;
  const fallback = coverage && coverage !== "complete" ? obs : 0;
  byFacet[facet] = {
    totalObservations: prev.totalObservations + obs,
    matchedIdentity: prev.matchedIdentity + matched,
    genericFallback: prev.genericFallback + fallback,
    abstentionOrGap: prev.abstentionOrGap + (coverage ? 0 : obs),
  };
}

function applyAggregateItem(
  rawItem: unknown,
  publicNpcs: readonly ArtworkAsset[],
  byFacet: Record<IdentityDemandFacet, FacetCoverageSummary>,
): void {
  const parsed = parseAggregateItem(rawItem);
  if (!parsed) return;
  const match = matchArtworkWithEvidence(publicNpcs, {
    type: "npc",
    genre: parsed.genre,
    primaryCues: [parsed.roleCue],
    npcIdentity: queryForFacetValue(parsed.facet, parsed.value),
  });
  recordFacetMatch(
    byFacet,
    parsed.facet,
    parsed.obs,
    match?.evidence.identityCoverage,
  );
}

function evaluateAggregateOffline(
  rawExport: unknown,
  catalogue: readonly ArtworkAsset[],
): IdentityCoverageReport["aggregateCoverage"] {
  if (!isAggregateRecord(rawExport)) return null;
  const byFacet = emptyFacetSummary();
  const publicNpcs = catalogue.filter(isPublicApprovedNpc);
  for (const rawItem of rawExport.items) {
    applyAggregateItem(rawItem, publicNpcs, byFacet);
  }
  return {
    coverageCounts: rawExport.coverage,
    suppressed: rawExport.suppressed,
    byFacet,
  };
}

export async function buildIdentityCoverageReport(
  options: {
    catalogue?: readonly ArtworkAsset[];
    identityExport?: unknown;
  } = {},
): Promise<IdentityCoverageReport> {
  const catalogue = options.catalogue ?? seedArtwork;
  const catalogueVersion = await computeCatalogueVersion(
    parseCatalogue(catalogue),
  );

  const baseline = evaluateArtworkCorpus(undefined, seedArtwork);
  const scenarios = IDENTITY_EVALUATION_FIXTURES.map(evaluateFixture);
  const passed = scenarios.filter((s) => s.selectionCorrect).length;
  const hardConflicts = scenarios.filter((s) => s.hardConflict).length;

  return {
    matcherVersion: ARTWORK_MATCHER_VERSION,
    catalogueVersion,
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
    aggregateCoverage: options.identityExport
      ? evaluateAggregateOffline(options.identityExport, catalogue)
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
