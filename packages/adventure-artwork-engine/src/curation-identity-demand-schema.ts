import { z } from "zod";
import type { ProposalIdentityAppearanceHint } from "./curation-identity";
import {
  ARTWORK_DEMAND_GENRES,
  type ArtworkDemandGenre,
} from "./demand-telemetry";
import type { CompiledNpcIdentityVocabulary } from "./npc-identity-vocabulary";
import {
  IDENTITY_DEMAND_FACETS,
  IDENTITY_DEMAND_OUTCOME_BUCKETS,
  type IdentityDemandCoarseItem,
  type IdentityDemandCoverage,
  type IdentityDemandExport,
  type IdentityDemandFacet,
  type IdentityDemandOutcomeBucket,
  type IdentityDemandStatusSummary,
} from "./vocabulary/identity-demand";

export const IDENTITY_SLUG_REGEX = /^[a-z]+(?:-[a-z]+)*$/;
const NON_NEG_INT = z.number().int().nonnegative().safe();
const POS_INT = z.number().int().positive().safe();

export type AdminIdentityDemandExport = IdentityDemandExport;

export type IdentityCurationDisposition =
  | "identity-art-gap"
  | "identity-variant-gap"
  | "identity-covered"
  | "identity-unanchored-role"
  | "identity-vocabulary-review"
  | "identity-signal-review";

export interface IdentityCurationEvidence {
  readonly key: string;
  readonly requestedGenre: ArtworkDemandGenre;
  readonly roleCue: string;
  readonly facet: IdentityDemandFacet;
  readonly value: string;
  readonly observations: number;
  readonly evaluableObservations: number;
  readonly byOutcome: Readonly<Record<IdentityDemandOutcomeBucket, number>>;
  readonly distinctDaysAtLeast: number;
  readonly mergedBuckets: number;
  readonly thresholdMet: boolean;
  readonly origin: "public-generator";
  readonly countUnit: "facet-observations";
  readonly disposition: IdentityCurationDisposition;
  readonly existingArchetypeAssetIds: readonly string[];
  readonly existingIdentityAssetIds: readonly string[];
}

export type IdentityDemandGap = IdentityCurationEvidence;

export interface IdentityDemandSummary {
  readonly protocolVersion: 1;
  readonly origin: "public-generator";
  readonly countUnit: "facet-observations";
  readonly coverageCountUnit: "observations";
  readonly thresholds: {
    readonly minObservations: number;
    readonly minDays: number;
  };
  readonly retentionDays: number;
  readonly coverage: IdentityDemandCoverage;
  readonly suppressed: {
    readonly cells: number;
    readonly observations: number;
  };
  readonly truncated: boolean;
  readonly rejected: boolean;
  readonly rejectedRows: number;
  readonly unknownVocabularyRows: number;
  readonly unknownVocabularyObservations: number;
  readonly genres: readonly ArtworkDemandGenre[];
  readonly rolelessItems: readonly IdentityDemandGap[];
  readonly coarseItems: readonly IdentityDemandCoarseItem[];
  readonly statusSummary: readonly IdentityDemandStatusSummary[];
}

export interface IdentityDemandGapReport {
  readonly present: true;
  readonly rejected: boolean;
  readonly summary: IdentityDemandSummary;
  readonly gaps: readonly IdentityDemandGap[];
  readonly coarseItems: readonly IdentityDemandCoarseItem[];
  readonly statusSummary: readonly IdentityDemandStatusSummary[];
  readonly representativeHints: readonly ProposalIdentityAppearanceHint[];
}

export interface ReplayIdentityDemandOptions {
  readonly identityVocabulary?: CompiledNpcIdentityVocabulary;
}

export interface MergedIdentityGroup {
  readonly requestedGenre: ArtworkDemandGenre;
  readonly roleCue: string;
  readonly facet: IdentityDemandFacet;
  readonly value: string;
  readonly observations: number;
  readonly byOutcome: Readonly<Record<IdentityDemandOutcomeBucket, number>>;
  readonly distinctDaysAtLeast: number;
  readonly mergedBuckets: number;
  readonly thresholdMet: boolean;
}

export const FACET_KEY_SLUGS: Record<IdentityDemandFacet, string> = {
  nationality: "nationality",
  culturalHeritage: "cultural-heritage",
  complexion: "complexion",
  hairColour: "hair-colour",
  hairTexture: "hair-texture",
};

export const FACET_LABELS: Record<IdentityDemandFacet, string> = {
  nationality: "nationality",
  culturalHeritage: "cultural heritage",
  complexion: "complexion",
  hairColour: "hair colour",
  hairTexture: "hair texture",
};

export function identityProposalKey(
  requestedGenre: ArtworkDemandGenre,
  roleCue: string,
  facet: IdentityDemandFacet,
  value: string,
): string {
  return `npc:${requestedGenre}:${roleCue}:${roleCue}:any:id-${FACET_KEY_SLUGS[facet]}-${value}`;
}

export function rejectedIdentityReport(
  rejectedRows: number,
): IdentityDemandGapReport {
  return {
    present: true,
    rejected: true,
    summary: {
      protocolVersion: 1,
      origin: "public-generator",
      countUnit: "facet-observations",
      coverageCountUnit: "observations",
      thresholds: { minObservations: 5, minDays: 2 },
      retentionDays: 180,
      coverage: {
        explicit: 0,
        unspecified: 0,
        ambiguous: 0,
        contradictory: 0,
        historicalUnknown: 0,
      },
      suppressed: { cells: 0, observations: 0 },
      truncated: false,
      rejected: true,
      rejectedRows,
      unknownVocabularyRows: 0,
      unknownVocabularyObservations: 0,
      genres: [],
      rolelessItems: [],
      coarseItems: [],
      statusSummary: [],
    },
    gaps: [],
    coarseItems: [],
    statusSummary: [],
    representativeHints: [],
  };
}

export const IdentityExportEnvelopeSchema = z
  .object({
    protocolVersion: z.literal(1),
    countUnit: z.literal("facet-observations"),
    coverageCountUnit: z.literal("observations"),
    thresholds: z
      .object({ minObservations: POS_INT, minDays: POS_INT })
      .strict(),
    retentionDays: POS_INT,
    coverage: z
      .object({
        explicit: NON_NEG_INT,
        unspecified: NON_NEG_INT,
        ambiguous: NON_NEG_INT,
        contradictory: NON_NEG_INT,
        historicalUnknown: NON_NEG_INT,
      })
      .strict(),
    items: z.array(z.unknown()).max(10_000),
    coarseItems: z.array(z.unknown()).max(10_000),
    statusSummary: z.array(z.unknown()).max(1_000),
    suppressed: z
      .object({ cells: NON_NEG_INT, observations: NON_NEG_INT })
      .strict(),
    truncated: z.boolean(),
  })
  .strict();

export const IdentityItemRowSchema = z
  .object({
    requestedGenre: z.enum(ARTWORK_DEMAND_GENRES),
    roleCue: z.string().max(64),
    facet: z.enum(IDENTITY_DEMAND_FACETS),
    value: z.string().regex(IDENTITY_SLUG_REGEX).min(2).max(32),
    outcomeBucket: z.enum(IDENTITY_DEMAND_OUTCOME_BUCKETS),
    observationCount: POS_INT,
    distinctDays: POS_INT,
  })
  .strict();

export const IdentityCoarseRowSchema = z
  .object({
    facet: z.enum(IDENTITY_DEMAND_FACETS),
    value: z.string().regex(IDENTITY_SLUG_REGEX).min(2).max(32),
    observationCount: POS_INT,
    distinctDays: POS_INT,
  })
  .strict();

export const IdentityStatusRowSchema = z
  .object({
    facet: z.enum(IDENTITY_DEMAND_FACETS),
    resolution: z.enum(["ambiguous", "contradictory"]),
    observationCount: POS_INT,
    distinctDays: POS_INT,
  })
  .strict();
