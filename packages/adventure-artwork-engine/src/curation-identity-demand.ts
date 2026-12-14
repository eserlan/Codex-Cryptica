import type { ArtworkAsset } from "./catalogue";
import { isNpcAncestryCue, isNpcPersonCue } from "./cues";
import {
  assetReviewedIdentity,
  type ProposalIdentityAppearanceHint,
  type ReviewedAssetIdentity,
} from "./curation-identity";
import {
  FACET_KEY_SLUGS,
  FACET_LABELS,
  IDENTITY_SLUG_REGEX,
  IdentityCoarseRowSchema,
  IdentityExportEnvelopeSchema,
  IdentityItemRowSchema,
  IdentityStatusRowSchema,
  identityProposalKey,
  rejectedIdentityReport,
  type AdminIdentityDemandExport,
  type IdentityCurationDisposition,
  type IdentityCurationEvidence,
  type IdentityDemandGap,
  type IdentityDemandGapReport,
  type IdentityDemandSummary,
  type MergedIdentityGroup,
  type ReplayIdentityDemandOptions,
} from "./curation-identity-demand-schema";
import type { ArtworkDemandGenre } from "./demand-telemetry";
import { genreFallbackAllows } from "./genres";
import {
  BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
  DISALLOWED_IDENTITY_ANCESTRIES,
  isSupportedIdentityTerm,
  type CompiledNpcIdentityVocabulary,
} from "./npc-identity-vocabulary";
import type {
  IdentityDemandCoarseItem,
  IdentityDemandFacet,
  IdentityDemandOutcomeBucket,
  IdentityDemandStatusSummary,
} from "./vocabulary/identity-demand";

export {
  FACET_LABELS,
  identityProposalKey,
  type AdminIdentityDemandExport,
  type IdentityCurationDisposition,
  type IdentityCurationEvidence,
  type IdentityDemandGap,
  type IdentityDemandGapReport,
  type IdentityDemandSummary,
  type MergedIdentityGroup,
  type ReplayIdentityDemandOptions,
};

function emptyOutcomes(): Record<IdentityDemandOutcomeBucket, number> {
  return { exact: 0, partial: 0, fallback: 0, missing: 0, excluded: 0 };
}

function isValidRoleCue(roleCue: string): boolean {
  if (roleCue === "") return true;
  return (
    IDENTITY_SLUG_REGEX.test(roleCue) &&
    isNpcPersonCue(roleCue) &&
    !isNpcAncestryCue(roleCue)
  );
}

function isValidIdentityCue(
  facet: IdentityDemandFacet,
  value: string,
  vocab: CompiledNpcIdentityVocabulary,
): boolean {
  return (
    !DISALLOWED_IDENTITY_ANCESTRIES.has(value) &&
    isSupportedIdentityTerm(facet, value, vocab)
  );
}

interface IndexedNpcAsset {
  readonly id: string;
  readonly genres: readonly ArtworkDemandGenre[];
  readonly roleSet: ReadonlySet<string>;
  readonly reviewed: ReviewedAssetIdentity | null;
}

function indexApprovedNpcs(
  assets: readonly ArtworkAsset[],
  vocab: CompiledNpcIdentityVocabulary,
): IndexedNpcAsset[] {
  return assets
    .filter(
      (asset) =>
        asset.type === "npc" &&
        !asset.withdrawn &&
        asset.review.status === "approved",
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((asset) => ({
      id: asset.id,
      genres: asset.genres,
      roleSet: new Set(asset.primaryCues),
      reviewed: assetReviewedIdentity(asset, vocab),
    }));
}

function indexedHasFacet(
  reviewed: ReviewedAssetIdentity | null,
  facet: IdentityDemandFacet,
  value: string,
): boolean {
  if (!reviewed) return false;
  if (facet === "complexion" || facet === "hairTexture") {
    return reviewed[facet] === value;
  }
  return reviewed[facet].includes(value);
}

function evaluateIdentityGroup(
  group: MergedIdentityGroup,
  indexedNpcs: readonly IndexedNpcAsset[],
): IdentityCurationEvidence {
  const evaluableObservations =
    group.byOutcome.missing +
    group.byOutcome.fallback +
    group.byOutcome.partial +
    group.byOutcome.exact;
  const matchingRoleAssets =
    group.roleCue === ""
      ? []
      : indexedNpcs.filter(
          (entry) =>
            entry.roleSet.has(group.roleCue) &&
            (entry.genres.includes(group.requestedGenre) ||
              genreFallbackAllows(group.requestedGenre, entry.genres, "npc")),
        );
  const existingArchetypeAssetIds = matchingRoleAssets.map((a) => a.id);
  const existingIdentityAssetIds = matchingRoleAssets
    .filter((entry) =>
      indexedHasFacet(entry.reviewed, group.facet, group.value),
    )
    .map((a) => a.id);

  let disposition: IdentityCurationDisposition;
  if (group.roleCue === "") {
    disposition = "identity-unanchored-role";
  } else if (evaluableObservations <= 0) {
    disposition = "identity-signal-review";
  } else if (existingIdentityAssetIds.length > 0) {
    disposition = "identity-covered";
  } else if (existingArchetypeAssetIds.length > 0) {
    disposition = "identity-variant-gap";
  } else {
    disposition = "identity-art-gap";
  }

  return {
    key: group.roleCue
      ? identityProposalKey(
          group.requestedGenre,
          group.roleCue,
          group.facet,
          group.value,
        )
      : `npc:${group.requestedGenre}:roleless:any:id-${FACET_KEY_SLUGS[group.facet]}-${group.value}`,
    requestedGenre: group.requestedGenre,
    roleCue: group.roleCue,
    facet: group.facet,
    value: group.value,
    observations: group.observations,
    evaluableObservations,
    byOutcome: group.byOutcome,
    distinctDaysAtLeast: group.distinctDaysAtLeast,
    mergedBuckets: group.mergedBuckets,
    thresholdMet: group.thresholdMet,
    origin: "public-generator",
    countUnit: "facet-observations",
    disposition,
    existingArchetypeAssetIds,
    existingIdentityAssetIds,
  };
}

/** Classifies a merged identity demand group against approved non-withdrawn NPC assets. */
export function curationIdentityEvidence(
  group: MergedIdentityGroup,
  assets: readonly ArtworkAsset[],
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): IdentityCurationEvidence {
  return evaluateIdentityGroup(group, indexApprovedNpcs(assets, vocab));
}

const VISUAL_HINT_FACETS = ["complexion", "hairColour", "hairTexture"] as const;

function buildRepresentativeHints(
  coarseItems: readonly IdentityDemandCoarseItem[],
  indexedNpcs: readonly IndexedNpcAsset[],
  thresholds: { readonly minObservations: number; readonly minDays: number },
): ProposalIdentityAppearanceHint[] {
  const covered: Record<(typeof VISUAL_HINT_FACETS)[number], Set<string>> = {
    complexion: new Set(),
    hairColour: new Set(),
    hairTexture: new Set(),
  };
  for (const entry of indexedNpcs) {
    if (!entry.reviewed) continue;
    if (entry.reviewed.complexion)
      covered.complexion.add(entry.reviewed.complexion);
    if (entry.reviewed.hairTexture)
      covered.hairTexture.add(entry.reviewed.hairTexture);
    for (const c of entry.reviewed.hairColour) covered.hairColour.add(c);
  }
  const hints: ProposalIdentityAppearanceHint[] = [];
  for (const facet of VISUAL_HINT_FACETS) {
    const candidates = coarseItems
      .filter(
        (item) =>
          item.facet === facet &&
          item.observationCount >= thresholds.minObservations &&
          item.distinctDays >= thresholds.minDays &&
          !covered[facet].has(item.value),
      )
      .sort(
        (a, b) =>
          b.observationCount - a.observationCount ||
          b.distinctDays - a.distinctDays ||
          a.value.localeCompare(b.value),
      );
    const top = candidates[0];
    if (top) {
      hints.push({ facet, value: top.value });
    }
  }
  return hints;
}

interface ReplayCounters {
  rejectedRows: number;
  unknownVocabularyRows: number;
  unknownVocabularyObservations: number;
}

interface BucketAcc {
  requestedGenre: ArtworkDemandGenre;
  roleCue: string;
  facet: IdentityDemandFacet;
  value: string;
  observations: number;
  byOutcome: Record<IdentityDemandOutcomeBucket, number>;
  distinctDaysAtLeast: number;
  buckets: Set<IdentityDemandOutcomeBucket>;
}

function mergeIdentityItems(
  rawItems: readonly unknown[],
  vocab: CompiledNpcIdentityVocabulary,
  counters: ReplayCounters,
): Map<string, BucketAcc> {
  const merged = new Map<string, BucketAcc>();
  for (const rawItem of rawItems) {
    const parsed = IdentityItemRowSchema.safeParse(rawItem);
    if (!parsed.success) {
      counters.rejectedRows += 1;
      continue;
    }
    const row = parsed.data;
    if (
      !isValidRoleCue(row.roleCue) ||
      !isValidIdentityCue(row.facet, row.value, vocab)
    ) {
      counters.unknownVocabularyRows += 1;
      counters.unknownVocabularyObservations += row.observationCount;
      continue;
    }
    const mergeKey = `${row.requestedGenre}:${row.roleCue}:${row.facet}:${row.value}`;
    const acc = merged.get(mergeKey) ?? {
      requestedGenre: row.requestedGenre,
      roleCue: row.roleCue,
      facet: row.facet,
      value: row.value,
      observations: 0,
      byOutcome: emptyOutcomes(),
      distinctDaysAtLeast: 0,
      buckets: new Set<IdentityDemandOutcomeBucket>(),
    };
    acc.observations += row.observationCount;
    acc.byOutcome[row.outcomeBucket] += row.observationCount;
    acc.distinctDaysAtLeast = Math.max(
      acc.distinctDaysAtLeast,
      row.distinctDays,
    );
    acc.buckets.add(row.outcomeBucket);
    merged.set(mergeKey, acc);
  }
  return merged;
}

function parseCoarseItems(
  rawCoarseItems: readonly unknown[],
  vocab: CompiledNpcIdentityVocabulary,
  counters: ReplayCounters,
): IdentityDemandCoarseItem[] {
  const coarseItems: IdentityDemandCoarseItem[] = [];
  for (const rawCoarse of rawCoarseItems) {
    const parsed = IdentityCoarseRowSchema.safeParse(rawCoarse);
    if (!parsed.success) {
      counters.rejectedRows += 1;
      continue;
    }
    const row = parsed.data;
    if (!isValidIdentityCue(row.facet, row.value, vocab)) {
      counters.unknownVocabularyRows += 1;
      counters.unknownVocabularyObservations += row.observationCount;
      continue;
    }
    coarseItems.push(row);
  }
  return coarseItems;
}

function parseStatusSummary(
  rawStatusSummary: readonly unknown[],
  counters: ReplayCounters,
): IdentityDemandStatusSummary[] {
  const statusSummary: IdentityDemandStatusSummary[] = [];
  for (const rawStatus of rawStatusSummary) {
    const parsed = IdentityStatusRowSchema.safeParse(rawStatus);
    if (!parsed.success) {
      counters.rejectedRows += 1;
      continue;
    }
    statusSummary.push(parsed.data);
  }
  return statusSummary;
}

/** Replays `AdminIdentityDemandExport` safely without mixing units or leaking unrecognised strings. */
export function replayIdentityDemand(
  input: unknown,
  assets: readonly ArtworkAsset[],
  options: ReplayIdentityDemandOptions = {},
): IdentityDemandGapReport | null {
  if (input === undefined || input === null) return null;
  const parsedEnvelope = IdentityExportEnvelopeSchema.safeParse(input);
  if (!parsedEnvelope.success) {
    return rejectedIdentityReport(1);
  }
  const env = parsedEnvelope.data;
  const vocab =
    options.identityVocabulary ?? BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY;
  const counters: ReplayCounters = {
    rejectedRows: 0,
    unknownVocabularyRows: 0,
    unknownVocabularyObservations: 0,
  };
  const merged = mergeIdentityItems(env.items, vocab, counters);
  const coarseItems = parseCoarseItems(env.coarseItems, vocab, counters);
  const statusSummary = parseStatusSummary(env.statusSummary, counters);

  const indexedNpcs = indexApprovedNpcs(assets, vocab);
  const allEvidence = [...merged.values()]
    .map((acc) =>
      evaluateIdentityGroup(
        {
          requestedGenre: acc.requestedGenre,
          roleCue: acc.roleCue,
          facet: acc.facet,
          value: acc.value,
          observations: acc.observations,
          byOutcome: acc.byOutcome,
          distinctDaysAtLeast: acc.distinctDaysAtLeast,
          mergedBuckets: acc.buckets.size,
          thresholdMet:
            acc.observations >= env.thresholds.minObservations &&
            acc.distinctDaysAtLeast >= env.thresholds.minDays,
        },
        indexedNpcs,
      ),
    )
    .sort(
      (a, b) =>
        b.evaluableObservations - a.evaluableObservations ||
        b.distinctDaysAtLeast - a.distinctDaysAtLeast ||
        a.key.localeCompare(b.key),
    );

  const gaps = allEvidence.filter((item) => item.roleCue !== "");
  const rolelessItems = allEvidence.filter((item) => item.roleCue === "");
  const genres = [...new Set(gaps.map((g) => g.requestedGenre))].sort();
  const representativeHints = buildRepresentativeHints(
    coarseItems,
    indexedNpcs,
    env.thresholds,
  );

  return {
    present: true,
    rejected: false,
    summary: {
      protocolVersion: 1,
      origin: "public-generator",
      countUnit: "facet-observations",
      coverageCountUnit: "observations",
      thresholds: env.thresholds,
      retentionDays: env.retentionDays,
      coverage: env.coverage,
      suppressed: env.suppressed,
      truncated: env.truncated,
      rejected: false,
      rejectedRows: counters.rejectedRows,
      unknownVocabularyRows: counters.unknownVocabularyRows,
      unknownVocabularyObservations: counters.unknownVocabularyObservations,
      genres,
      rolelessItems,
      coarseItems,
      statusSummary,
    },
    gaps,
    coarseItems,
    statusSummary,
    representativeHints,
  };
}
