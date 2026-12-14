import { z } from "zod";
import type { ArtworkAsset } from "./catalogue";
import {
  ARTWORK_CANDIDATE_QUALITIES,
  ARTWORK_GAPS,
  ARTWORK_SELECTION_SOURCES,
  qualityOfEvidence,
} from "./artwork-outcomes";
import {
  ARTWORK_DEMAND_GENRES,
  ARTWORK_DEMAND_TYPES,
  ARTWORK_MATCHER_VERSION,
  isCatalogueVersion,
  effectiveResolutionStatus,
  isReportableArtworkOutcome,
  classifiedPublicCues,
  publicDemandCues,
} from "./demand-telemetry";
import type { ReadyArtworkCatalogue } from "./demand-payload";
import { matchArtworkWithEvidence } from "./matching";
import { npcIdentityQueryFromDemand } from "./identity-matching";
import {
  parseNpcIdentityDemand,
  type NpcIdentityDemand,
} from "./vocabulary/identity-demand";
import {
  getActiveArtworkVocabulary,
  getBundledArtworkVocabulary,
  withArtworkVocabulary,
} from "./vocabulary/active";
import type { ArtworkVocabulary } from "./vocabulary/compile";

/** Vocabularies that rows may name, by fingerprint. Bundled is always known. */
export type ReplayVocabularies = ReadonlyMap<string, ArtworkVocabulary>;

const digest = z.string().refine(isCatalogueVersion);
const cueList = z.array(z.string().max(64)).max(16);
const historicalSchema = z.object({
  signature: digest,
  type: z.enum(ARTWORK_DEMAND_TYPES),
  genre: z.enum(ARTWORK_DEMAND_GENRES),
  knownCues: cueList,
  demographicCues: cueList.max(8),
  unmappedCues: z.array(z.never()).max(0).optional(),
  matchedAssetId: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(100)
    .nullable(),
  vocabularyVersion: digest.nullish().default(null),
  catalogueVersion: digest.nullish().default(null),
  matcherVersion: z.number().int().positive().safe().nullish().default(null),
  resolutionStatus: z
    .enum(["legacy", "catalogue-match", "no-match", "private"])
    .optional(),
  outcome: z
    .string()
    .refine(
      (value) => value === "unclassified" || isReportableArtworkOutcome(value),
    )
    .default("unclassified"),
  gap: z.enum(ARTWORK_GAPS).nullish().default(null),
  candidateQuality: z.enum(ARTWORK_CANDIDATE_QUALITIES).nullish().default(null),
  selectionSource: z.enum(ARTWORK_SELECTION_SOURCES).nullish().default(null),
  selectedAssetType: z.enum(ARTWORK_DEMAND_TYPES).nullish().default(null),
  displayStatus: z
    .enum(["not-observed", "loaded", "failed"])
    .nullish()
    .default(null),
  observationCount: z.number().int().positive().safe().optional(),
  hitCount: z.number().int().positive().safe().optional(),
  lastSeenAt: z.iso
    .datetime()
    .transform((value) => new Date(value).toISOString())
    .nullish()
    .default(null),
  npcIdentity: z.unknown().optional(),
});
type HistoricalInput = z.infer<typeof historicalSchema>;

const exportSchema = z.object({
  items: z.array(z.unknown()),
  countUnit: z.literal("observations").optional(),
});

const demandExportSchema = z.object({
  items: z.array(z.unknown()),
  countUnit: z.literal("observations").optional(),
  identityDemand: z.unknown().optional(),
});

export function parseDemandReplayExport(input: unknown): unknown[] {
  return exportSchema.parse(input).items;
}

export function parseDemandExport(input: unknown): {
  items: unknown[];
  identityDemand?: unknown;
} {
  const parsed = demandExportSchema.parse(input);
  return parsed.identityDemand !== undefined
    ? { items: parsed.items, identityDemand: parsed.identityDemand }
    : { items: parsed.items };
}

function validHistoricalCues(
  row: HistoricalInput,
  vocabulary: ArtworkVocabulary,
): boolean {
  return withArtworkVocabulary(vocabulary, () => checkHistoricalCues(row));
}

function checkHistoricalCues(row: HistoricalInput): boolean {
  const classify = row.outcome !== "unclassified";
  const { type, knownCues, demographicCues } = row;
  const known = classify
    ? classifiedPublicCues(type, knownCues)
    : publicDemandCues(knownCues, false, type);
  const demographic = classify
    ? classifiedPublicCues(type, demographicCues, true)
    : publicDemandCues(demographicCues, true, type);
  // Do not silently strip unknown labels or collapse repeated values into a new tuple.
  return (
    known.length === knownCues.length &&
    demographic.length === demographicCues.length
  );
}

function validClassification(row: HistoricalInput): boolean {
  const classification = [
    row.gap,
    row.candidateQuality,
    row.selectionSource,
    row.displayStatus,
  ];
  if (row.outcome === "unclassified")
    return (
      classification.every((value) => value == null) &&
      row.selectedAssetType == null
    );
  return (
    row.catalogueVersion != null &&
    classification.every((value) => value != null) &&
    (row.displayStatus === "not-observed" || row.selectionSource !== "none")
  );
}

function historicalResolution(row: HistoricalInput) {
  return (
    row.resolutionStatus ??
    (row.catalogueVersion
      ? effectiveResolutionStatus(row.matchedAssetId)
      : "legacy")
  );
}

function compatibleResolution(row: HistoricalInput): boolean {
  const resolution = historicalResolution(row);
  return (
    resolution === effectiveResolutionStatus(row.matchedAssetId) ||
    (row.matchedAssetId === null && resolution === "catalogue-match")
  ); // Public query may redact a retired ID.
}

function validHistoricalVersions(row: HistoricalInput): boolean {
  if ((row.catalogueVersion == null) !== (row.matcherVersion == null))
    return false;
  return row.catalogueVersion
    ? compatibleResolution(row)
    : historicalResolution(row) === "legacy";
}

function verifiedHistoricalId(
  row: HistoricalInput,
  knownAssetIds: ReadonlySet<string>,
): boolean {
  if (row.matchedAssetId === null)
    return row.resolutionStatus !== "catalogue-match";
  return (
    row.matchedAssetId === "vault-custom" ||
    knownAssetIds.has(row.matchedAssetId)
  );
}

function historicalCount(row: HistoricalInput): number | undefined {
  const count = row.observationCount ?? row.hitCount;
  return row.hitCount !== undefined && row.hitCount !== count
    ? undefined
    : count;
}

function projectHistorical(
  row: HistoricalInput,
  count: number,
  verified: boolean,
  unknownVocabulary: boolean,
  npcIdentity?: NpcIdentityDemand,
) {
  // Historical IDs may have disappeared from the current catalogue. Withhold an
  // unverifiable ID rather than exposing a private identifier or losing its count.
  return {
    signature: row.signature,
    type: row.type,
    genre: row.genre,
    knownCues: row.knownCues.toSorted(),
    demographicCues: row.demographicCues.toSorted(),
    matchedAssetId: verified ? row.matchedAssetId : null,
    ...(verified ? {} : { historicalIdUnverified: true as const }),
    ...(row.vocabularyVersion
      ? { vocabularyVersion: row.vocabularyVersion }
      : {}),
    ...(unknownVocabulary ? { unknownVocabulary: true as const } : {}),
    catalogueVersion: row.catalogueVersion,
    matcherVersion: row.matcherVersion,
    resolutionStatus: historicalResolution(row),
    outcome: row.outcome,
    gap: row.gap,
    candidateQuality: row.candidateQuality,
    selectionSource: row.selectionSource,
    selectedAssetType: row.selectedAssetType,
    displayStatus: row.displayStatus,
    observationCount: count,
    lastSeenAt: row.lastSeenAt,
    ...(npcIdentity ? { npcIdentity } : {}),
  };
}

/**
 * Cues are judged under the vocabulary the row names (bundled when it names
 * none). A row naming a vocabulary we do not hold cannot be judged: it stays
 * countable and is flagged, never dropped and never trusted.
 */
function validHistoricalRow(
  row: HistoricalInput,
  vocabulary: ArtworkVocabulary | undefined,
): boolean {
  return (
    validHistoricalVersions(row) &&
    validClassification(row) &&
    (vocabulary === undefined || validHistoricalCues(row, vocabulary))
  );
}

function parseHistorical(
  input: unknown,
  knownAssetIds: ReadonlySet<string>,
  vocabularies: ReplayVocabularies,
) {
  const parsed = historicalSchema.safeParse(input);
  if (!parsed.success) return null;
  const row = parsed.data;
  const count = historicalCount(row);
  const vocabulary =
    row.vocabularyVersion !== null
      ? vocabularies.get(row.vocabularyVersion)
      : row.catalogueVersion !== null
        ? (vocabularies.get(row.catalogueVersion) ??
          getBundledArtworkVocabulary())
        : getBundledArtworkVocabulary();
  if (count === undefined || !validHistoricalRow(row, vocabulary)) return null;
  let npcIdentity: NpcIdentityDemand | undefined;
  if (row.npcIdentity !== undefined && row.npcIdentity !== null) {
    if (row.type !== "npc") return null;
    const parsedIdentity = parseNpcIdentityDemand(row.npcIdentity);
    if (!parsedIdentity) return null;
    npcIdentity = parsedIdentity;
  }
  return projectHistorical(
    row,
    count,
    verifiedHistoricalId(row, knownAssetIds),
    vocabulary === undefined,
    npcIdentity,
  );
}

type Historical = NonNullable<ReturnType<typeof parseHistorical>>;

/** Cues the active vocabulary has deliberately retired. They drop out of the
 * query, so the row is reported rather than silently scored without them. */
function retiredCuesOf(historical: {
  knownCues: readonly string[];
  demographicCues: readonly string[];
}): string[] {
  const { retired } = getActiveArtworkVocabulary();
  if (!retired.size) return [];
  return [...historical.knownCues, ...historical.demographicCues]
    .filter((cue) => retired.has(cue))
    .sort();
}

function replayCandidate(
  historical: Historical,
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
) {
  const retiredCues = retiredCuesOf(historical);
  const npcIdentity =
    historical.type === "npc" && historical.npcIdentity
      ? npcIdentityQueryFromDemand(historical.npcIdentity)
      : undefined;
  const candidate = matchArtworkWithEvidence(assets, {
    type: historical.type,
    genre: historical.genre,
    primaryCues: historical.knownCues,
    demographicCues: historical.demographicCues,
    ...(npcIdentity ? { npcIdentity } : {}),
  });
  return {
    historical,
    current: {
      catalogueVersion: catalogue.catalogueVersion,
      matcherVersion: ARTWORK_MATCHER_VERSION,
      scope: "public-candidate-only" as const,
      candidateId:
        candidate && catalogue.publicAssetIds.has(candidate.asset.id)
          ? candidate.asset.id
          : null,
      candidateQuality: qualityOfEvidence(candidate?.evidence),
      ...(npcIdentity
        ? {
            identityCoverage:
              candidate?.evidence.identityCoverage ?? ("unmatched" as const),
          }
        : {}),
      ...(retiredCues.length ? { retiredCues } : {}),
    },
  };
}

export type ArtworkDemandReplayRow = ReturnType<typeof replayCandidate>;

function groupHistorical(
  inputs: readonly unknown[],
  knownAssetIds: ReadonlySet<string>,
  vocabularies: ReplayVocabularies,
) {
  const groups = new Map<string, Historical[]>();
  let rejected = 0;
  for (const input of inputs) {
    const row = parseHistorical(input, knownAssetIds, vocabularies);
    if (!row) {
      rejected++;
      continue;
    }
    const group = groups.get(row.signature);
    if (group) group.push(row);
    else groups.set(row.signature, [row]);
  }
  return { groups, rejected };
}

function consistentGroup(rows: readonly Historical[]): Historical | undefined {
  const first = rows[0];
  const canonical = JSON.stringify(first);
  return rows.every((row) => JSON.stringify(row) === canonical)
    ? first
    : undefined;
}

function uniqueHistorical(
  inputs: readonly unknown[],
  knownAssetIds: ReadonlySet<string>,
  vocabularies: ReplayVocabularies,
) {
  const { groups, rejected } = groupHistorical(
    inputs,
    knownAssetIds,
    vocabularies,
  );
  const rows = [...groups.values()]
    .map(consistentGroup)
    .filter((row): row is Historical => row !== undefined);
  return {
    rows: rows.sort((a, b) => a.signature.localeCompare(b.signature)),
    rejected: rejected + groups.size - rows.length,
  };
}

/** Replay only public cue signatures, not a simulated original observation.
 * No new hit counts, display status, effective scene fallback or private context
 * can be inferred from an anonymous row. Never send any request. */
export function replayArtworkDemand(
  inputs: readonly unknown[],
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
  historicAssetIds: ReadonlySet<string> = new Set(),
  vocabularies: ReplayVocabularies = new Map(),
) {
  const ids = new Set([...historicAssetIds, ...catalogue.publicAssetIds]);
  for (const vocab of vocabularies.values()) {
    for (const asset of [...(vocab.catalogue ?? []), ...vocab.assets]) {
      if (!asset.withdrawn && asset.review?.status === "approved") {
        ids.add(asset.id);
      }
    }
  }
  const { rows, rejected } = uniqueHistorical(inputs, ids, vocabularies);
  return {
    rows: rows.map((row) => replayCandidate(row, assets, catalogue)),
    rejected,
  };
}
