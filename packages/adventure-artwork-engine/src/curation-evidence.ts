import type { ArtworkAsset } from "./catalogue";
import type { ReadyArtworkCatalogue } from "./demand-payload";
import type { ArtworkDemandReplayRow } from "./demand-replay";
import {
  ARTWORK_MATCHER_VERSION,
  isReportableArtworkOutcome,
  isDemandStatus,
  validClassifiedDemand,
  type ClassifiedArtworkDemand,
} from "./demand-telemetry";
import { curationIdentity, type CurationIdentity } from "./curation-identity";
import { isNpcAncestryCue } from "./cues";
import { qualityOfEvidence } from "./artwork-outcomes";
import { readApprovedAssetIdentity } from "./identity-matching";
import { matchArtworkWithEvidence } from "./matching";

const CURATION_DISPOSITIONS = [
  "covered",
  "resolved",
  "art-gap",
  "metadata-review",
  "vocabulary-review",
  "detection-review",
  "resolver-review",
  "historical-review",
  "historical-candidate",
  "private-or-override",
  "delivery-only",
  "invalid-evidence",
] as const;
export type CurationDisposition = (typeof CURATION_DISPOSITIONS)[number];

type History = ArtworkDemandReplayRow["historical"];
export interface CurationEvidence extends ArtworkDemandReplayRow {
  disposition: CurationDisposition;
  identity: CurationIdentity | null;
  alternativeCandidateId: string | null;
}

function adequate(row: ArtworkDemandReplayRow): boolean {
  return (
    row.current.candidateQuality === "exact" ||
    row.current.candidateQuality === "partial"
  );
}

function isPrivate(row: History): boolean {
  return (
    row.selectionSource === "private" ||
    row.selectionSource === "override" ||
    row.matchedAssetId === "vault-custom"
  );
}

function isHistoric(row: History): boolean {
  return (
    row.matcherVersion !== ARTWORK_MATCHER_VERSION ||
    row.outcome === "unclassified"
  );
}

function admissionPayload(row: History): ClassifiedArtworkDemand | null {
  if (
    !isReportableArtworkOutcome(row.outcome) ||
    !isDemandStatus(row.resolutionStatus)
  )
    return null;
  const required = [
    row.catalogueVersion,
    row.matcherVersion,
    row.gap,
    row.candidateQuality,
    row.selectionSource,
    row.displayStatus,
  ];
  if (required.some((value) => value === null)) return null;
  // Replay validated all classification enum values and the version pair.
  return { ...row, unmappedCues: [] } as ClassifiedArtworkDemand;
}

type HistoricalAssetsByVersion = ReadonlyMap<
  string,
  ReadonlyMap<string, ArtworkAsset>
>;

function historicalAsset(
  row: History,
  catalogue: ReadyArtworkCatalogue,
  historicalAssetsByVersion?: HistoricalAssetsByVersion,
): ArtworkAsset | undefined {
  if (!row.matchedAssetId) return undefined;
  const version = row.vocabularyVersion ?? row.catalogueVersion;
  const versionAssets = version
    ? historicalAssetsByVersion?.get(version)
    : undefined;
  return versionAssets
    ? versionAssets.get(row.matchedAssetId)
    : catalogue.publicAssets?.get(row.matchedAssetId);
}

function validEvidence(
  row: History,
  catalogue: ReadyArtworkCatalogue,
  historicalAssetsByVersion?: HistoricalAssetsByVersion,
): boolean {
  const payload = admissionPayload(row);
  if (!payload) return false;
  const asset = historicalAsset(row, catalogue, historicalAssetsByVersion);
  return validClassifiedDemand(payload, asset);
}

function metadataMissing(
  row: ArtworkDemandReplayRow,
  identity: CurationIdentity,
  candidate: ArtworkAsset | undefined,
): boolean {
  if (
    row.historical.type !== "npc" ||
    row.current.candidateQuality !== "fallback" ||
    !candidate
  )
    return false;
  return (
    candidate.genres.includes(row.historical.genre) &&
    candidate.primaryCues.includes(identity.archetype) &&
    [
      ...identity.requiredPrimary.filter(isNpcAncestryCue),
      ...identity.requiredDemographic,
    ].some(
      (cue) =>
        !candidate.primaryCues.includes(cue) &&
        !(candidate.demographicCues ?? []).includes(cue),
    )
  );
}

function hasReviewedVisibleFeatures(asset: ArtworkAsset | undefined): boolean {
  const approved = asset ? readApprovedAssetIdentity(asset) : null;
  if (!approved) return false;
  return (
    approved.complexion !== null ||
    approved.hairColour.length > 0 ||
    approved.hairTexture !== null
  );
}

function isIdentityFilteredGap(
  row: ArtworkDemandReplayRow,
  candidate: ArtworkAsset | undefined,
): boolean {
  return (
    row.historical.type === "npc" &&
    (row.historical.matcherVersion ?? 0) >= 12 &&
    hasReviewedVisibleFeatures(candidate)
  );
}

function suitableDisposition(
  row: ArtworkDemandReplayRow,
  catalogue: ReadyArtworkCatalogue,
): CurationDisposition {
  if (row.historical.gap !== "catalogue-gap") return "covered";
  if (row.historical.catalogueVersion !== catalogue.catalogueVersion) {
    return "resolved";
  }
  const candidate = row.current.candidateId
    ? catalogue.publicAssets?.get(row.current.candidateId)
    : undefined;
  // v4 rows intentionally omit npcIdentity (#5960), so a matcher >= 12 client may
  // have rejected a reviewed visibleFeatures portrait that unfiltered replay selects.
  return isIdentityFilteredGap(row, candidate) ? "art-gap" : "resolver-review";
}

function assessCatalogue(
  row: ArtworkDemandReplayRow,
  identity: CurationIdentity | null,
  catalogue: ReadyArtworkCatalogue,
): CurationDisposition {
  if (adequate(row)) return suitableDisposition(row, catalogue);
  if (row.historical.gap !== "catalogue-gap") return "resolver-review";
  if (!identity) return "detection-review";
  const candidate = row.current.candidateId
    ? catalogue.publicAssets?.get(row.current.candidateId)
    : undefined;
  return metadataMissing(row, identity, candidate)
    ? "metadata-review"
    : "art-gap";
}

function validDisposition(
  row: ArtworkDemandReplayRow,
  identity: CurationIdentity | null,
  catalogue: ReadyArtworkCatalogue,
): CurationDisposition {
  const gap = row.historical.gap;
  switch (gap) {
    case "vocabulary-gap":
      return "vocabulary-review";
    case "detection-failure":
      return "detection-review";
    case "none":
    case "catalogue-gap":
      return assessCatalogue(row, identity, catalogue);
    default:
      return "invalid-evidence";
  }
}

function assess(
  row: ArtworkDemandReplayRow,
  identity: CurationIdentity | null,
  catalogue: ReadyArtworkCatalogue,
  historicalAssetsByVersion?: HistoricalAssetsByVersion,
): CurationDisposition {
  const h = row.historical;
  if (h.displayStatus === "loaded" || h.displayStatus === "failed")
    return "delivery-only";
  if (isPrivate(h)) return "private-or-override";
  if (isHistoric(h))
    return adequate(row) ? "historical-candidate" : "historical-review";
  if (!validEvidence(h, catalogue, historicalAssetsByVersion))
    return h.catalogueVersion === catalogue.catalogueVersion
      ? "invalid-evidence"
      : "historical-review";
  return validDisposition(row, identity, catalogue);
}

/** The score winner can be a fallback even when another reviewed asset meets
 * all mandatory cues. Scan the bounded public catalogue before proposing art. */
function alternateSuitable(
  row: ArtworkDemandReplayRow,
  assets: readonly ArtworkAsset[],
): string | null {
  const { type, genre, knownCues, demographicCues, matcherVersion } =
    row.historical;
  const skipIdentityReviewed = type === "npc" && (matcherVersion ?? 0) >= 12;
  const request = { type, genre, primaryCues: knownCues, demographicCues };
  for (const asset of assets) {
    if (asset.type !== type || !asset.genres.includes(genre)) continue;
    if (skipIdentityReviewed && hasReviewedVisibleFeatures(asset)) continue;
    const quality = qualityOfEvidence(
      matchArtworkWithEvidence([asset], request)?.evidence,
    );
    if (quality === "exact" || quality === "partial") return asset.id;
  }
  return null;
}

function requiresArtReview(disposition: CurationDisposition): boolean {
  return disposition === "art-gap" || disposition === "metadata-review";
}

export function curationEvidence(
  row: ArtworkDemandReplayRow,
  catalogue: ReadyArtworkCatalogue,
  assets: readonly ArtworkAsset[],
  historicalAssetsByVersion?: HistoricalAssetsByVersion,
): CurationEvidence {
  const h = row.historical;
  const identity = curationIdentity(h.type, h.knownCues, h.demographicCues);
  const initial = assess(row, identity, catalogue, historicalAssetsByVersion);
  const alternativeCandidateId = requiresArtReview(initial)
    ? alternateSuitable(row, assets)
    : null;
  return {
    ...row,
    identity,
    alternativeCandidateId,
    disposition: alternativeCandidateId ? "resolver-review" : initial,
  };
}
