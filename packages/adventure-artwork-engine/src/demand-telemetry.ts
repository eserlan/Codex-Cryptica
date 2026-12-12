import {
  ARTWORK_CANDIDATE_QUALITIES,
  ARTWORK_SELECTION_SOURCES,
  ARTWORK_OUTCOMES,
  ARTWORK_GAPS,
  qualityOfEvidence,
  type ArtworkAssessment,
  type ArtworkOutcome,
} from "./artwork-outcomes";
import { partitionVisualCues } from "./visual-cues";
import { matchArtworkWithEvidence } from "./matching";

import { parseCatalogue, type ArtworkAsset } from "./catalogue";
import { ARTWORK_GENRES, genreFallbackAllows } from "./genres";
import {
  isArtworkCue,
  isMoodCue,
  isNpcPersonCue,
  isNpcDemographicCue,
  isSettingCue,
  isSceneCue,
  isTimeCue,
} from "./cues";
import { isCreatureAnchor, isCreatureCue } from "./creature-cues";

/** Bump when matching, cue extraction or selection semantics change. */
export const ARTWORK_MATCHER_VERSION = 10;
export * from "./demand-versions";
export const ARTWORK_DEMAND_PROTOCOL = 2;
export const ARTWORK_DEMAND_TYPES = [
  "location",
  "npc",
  "scene",
  "atmosphere",
  "monster",
] as const;
export const ARTWORK_DEMAND_GENRES = ARTWORK_GENRES;
export const ARTWORK_DEMAND_STATUSES = [
  "catalogue-match",
  "no-match",
  "private",
] as const;
export type ArtworkDemandType = (typeof ARTWORK_DEMAND_TYPES)[number];
export type ArtworkDemandGenre = (typeof ARTWORK_DEMAND_GENRES)[number];
export type ArtworkDemandStatus = (typeof ARTWORK_DEMAND_STATUSES)[number];

export type ArtworkCatalogueReadiness =
  | { status: "loading" | "failed" | "disabled" }
  | {
      status: "ready";
      catalogueVersion: string;
      publicAssetIds: ReadonlySet<string>;
      publicAssets?: ReadonlyMap<string, ArtworkAsset>;
    };

export interface VersionedArtworkDemand {
  type: ArtworkDemandType;
  genre: ArtworkDemandGenre;
  knownCues: string[];
  /** Historic response compatibility; unreviewed cues must stay local. */
  unmappedCues: [];
  demographicCues: string[];
  matchedAssetId: string | null;
  catalogueVersion: string;
  matcherVersion: number;
  resolutionStatus: ArtworkDemandStatus;
}

export function isCatalogueVersion(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function isMatcherVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isDemandType(value: unknown): value is ArtworkDemandType {
  return ARTWORK_DEMAND_TYPES.some((type) => type === value);
}

export function isDemandGenre(value: unknown): value is ArtworkDemandGenre {
  return ARTWORK_DEMAND_GENRES.some((genre) => genre === value);
}

export function effectiveResolutionStatus(
  matchedAssetId: string | null,
): ArtworkDemandStatus {
  if (matchedAssetId === null) return "no-match";
  return matchedAssetId === "vault-custom" ? "private" : "catalogue-match";
}

export function isDemandStatus(value: unknown): value is ArtworkDemandStatus {
  return ARTWORK_DEMAND_STATUSES.some((status) => status === value);
}

/** Only the reviewed, finite vocabulary crosses the network. */
export function publicDemandCues(
  cues: readonly string[] | undefined,
  demographic = false,
  type?: ArtworkDemandType,
): string[] {
  const allowed =
    type === "monster"
      ? (cue: string) =>
          !demographic &&
          (isCreatureCue(cue) || (isSettingCue(cue) && !isTimeCue(cue)))
      : demographic
        ? isNpcDemographicCue
        : isArtworkCue;
  return [...new Set((cues ?? []).filter(allowed))]
    .sort()
    .slice(0, demographic ? 8 : 16);
}

/** Historical protocols predate monster catalogue assets; preserve their
 * private/no-match contract and reviewed identity requirement. */
function validMonsterDemand(
  cues: readonly string[],
  matchedAssetId: string | null,
): boolean {
  return (
    cues.some(isCreatureAnchor) &&
    (matchedAssetId === null || matchedAssetId === "vault-custom")
  );
}

export function validPublicDemandSelection(
  type: ArtworkDemandType,
  knownCues: readonly string[],
  demographicCues: readonly string[],
  matchedAssetId: string | null,
): boolean {
  return type === "monster"
    ? validMonsterDemand(knownCues, matchedAssetId)
    : knownCues.length + demographicCues.length > 0;
}

export function publicArtworkIds(
  assets: readonly ArtworkAsset[],
): ReadonlySet<string> {
  return new Set(
    assets
      .filter((asset) => !asset.withdrawn && asset.review.status === "approved")
      .map((asset) => asset.id),
  );
}

/** A deterministic fingerprint of public metadata, not user/vault state. */
export async function readyArtworkCatalogue(
  assets: readonly ArtworkAsset[],
): Promise<ArtworkCatalogueReadiness> {
  const sorted = [...assets].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(sorted)),
    ),
  );
  const catalogueVersion = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return {
    status: "ready",
    catalogueVersion,
    publicAssetIds: publicArtworkIds(assets),
    publicAssets: new Map(
      assets
        .filter(
          (asset) => !asset.withdrawn && asset.review.status === "approved",
        )
        .map((asset) => [asset.id, asset]),
    ),
  };
}

/** v2 remains an effective-selection protocol. v3 records quality explicitly. */
export const CLASSIFIED_DEMAND_PROTOCOL = 3;
export type ClassifiedArtworkDemand = VersionedArtworkDemand &
  Pick<
    ArtworkAssessment,
    | "outcome"
    | "gap"
    | "candidateQuality"
    | "selectionSource"
    | "selectedAssetType"
    | "displayStatus"
  >;
export const CLASSIFIED_DEMAND_KEYS = [
  "outcome",
  "gap",
  "candidateQuality",
  "selectionSource",
  "selectedAssetType",
  "displayStatus",
] as const;

const reportable = new Set<ArtworkOutcome>([
  "exact",
  "partial",
  "fallback",
  "catalogue-gap",
  "vocabulary-gap",
  "detection-failure",
  "private",
  "saved-override",
]);
export function isReportableArtworkOutcome(
  value: unknown,
): value is ArtworkOutcome {
  return ARTWORK_OUTCOMES.some(
    (outcome) => outcome === value && reportable.has(outcome),
  );
}

export function classifiedPublicCues(
  type: ArtworkDemandType,
  cues: readonly string[] | undefined,
  demographic = false,
): string[] {
  if (demographic)
    return type === "npc" ? publicDemandCues(cues, true, type) : [];
  if (type === "monster") return publicDemandCues(cues, false, type);
  return publicDemandCues(
    (cues ?? []).filter(
      (cue) =>
        isSettingCue(cue) ||
        isMoodCue(cue) ||
        isTimeCue(cue) ||
        (type === "npc" && isNpcPersonCue(cue)) ||
        (type === "scene" && isSceneCue(cue)),
    ),
    false,
    type,
  );
}

/** The wire contains only reviewed metadata, bounded enums and public IDs.
 * Never serialize the local assessment wholesale (coverage may contain local information). */
export function assessmentFields(
  assessment: ArtworkAssessment,
): Pick<ClassifiedArtworkDemand, (typeof CLASSIFIED_DEMAND_KEYS)[number]> {
  const {
    outcome,
    gap,
    candidateQuality,
    selectionSource,
    selectedAssetType,
    displayStatus,
  } = assessment;
  return {
    outcome,
    gap,
    candidateQuality,
    selectionSource,
    selectedAssetType,
    displayStatus,
  };
}

function compatibleAssetType(
  type: ArtworkDemandType,
  assetType: ArtworkAsset["type"],
): boolean {
  return (
    assetType === type ||
    (type === "scene" && ["location", "atmosphere"].includes(assetType))
  );
}

function compatibleAssetGenre(
  genre: ArtworkDemandGenre,
  asset: ArtworkAsset,
  type: ArtworkDemandType,
): boolean {
  return (
    asset.genres.includes(genre) ||
    (asset.type === "atmosphere" && asset.genres.includes("neutral")) ||
    genreFallbackAllows(genre, asset.genres, type)
  );
}

function supportedPublicAsset(
  payload: ClassifiedArtworkDemand,
  asset: ArtworkAsset,
): boolean {
  return (
    asset.type !== "monster" ||
    (payload.matcherVersion >= 8 &&
      !asset.withdrawn &&
      asset.review.status === "approved")
  );
}

function compatiblePublicAsset(
  payload: ClassifiedArtworkDemand,
  asset: ArtworkAsset,
): boolean {
  if (!supportedPublicAsset(payload, asset)) return false;
  if (
    payload.selectedAssetType !== asset.type ||
    payload.matchedAssetId !== asset.id
  )
    return false;
  if (payload.selectionSource === "override")
    return payload.type === "location" && asset.type === "location";
  return (
    compatibleAssetType(payload.type, asset.type) &&
    compatibleAssetGenre(payload.genre, asset, payload.type)
  );
}

function validSelection(
  payload: ClassifiedArtworkDemand,
  asset: ArtworkAsset | undefined,
): boolean {
  const { selectionSource, selectedAssetType, matchedAssetId, type } = payload;
  if (selectionSource === "none")
    return matchedAssetId === null && selectedAssetType === null;
  if (selectionSource === "private")
    return (
      matchedAssetId === "vault-custom" &&
      (selectedAssetType === null ||
        (type === "scene" && selectedAssetType === "location"))
    );
  return !!asset && compatiblePublicAsset(payload, asset);
}

// Versions 5/6 reported scenes as location identities. Validate their
// historical claims against the old anchor, not against the current event model.
const legacyScenePrimary: Readonly<Record<string, readonly string[]>> = {
  "scene-fantasy-camp-01": ["forest"],
  "scene-fantasy-ambush-01": ["road", "forest"],
  "scene-fantasy-delve-01": ["cave", "ruins"],
  "scene-fantasy-council-01": ["castle"],
  "scene-fantasy-ritual-01": ["temple", "ruins"],
  "scene-fantasy-market-01": ["market"],
};

function legacySceneAsset(asset: ArtworkAsset): ArtworkAsset | undefined {
  const primaryCues = legacyScenePrimary[asset.id];
  if (!primaryCues) return undefined;
  const timeCues = [
    "scene-fantasy-delve-01",
    "scene-fantasy-council-01",
  ].includes(asset.id)
    ? ["night"]
    : asset.timeCues;
  return {
    ...asset,
    type: "location",
    primaryCues: [...primaryCues],
    timeCues,
  };
}

function legacySceneDemand(payload: ClassifiedArtworkDemand): boolean {
  return payload.matcherVersion < 7 && payload.type === "scene";
}

function claimAsset(
  payload: ClassifiedArtworkDemand,
  asset: ArtworkAsset,
): ArtworkAsset | undefined {
  return legacySceneDemand(payload) ? legacySceneAsset(asset) : asset;
}

function validSuitableClaim(
  payload: ClassifiedArtworkDemand,
  asset: ArtworkAsset | undefined,
): boolean {
  if (
    payload.selectionSource !== "catalogue" ||
    !asset ||
    asset.type !== payload.type
  )
    return false;
  const reviewed = claimAsset(payload, asset);
  if (!reviewed) return false;
  const quality = qualityOfEvidence(
    matchArtworkWithEvidence([reviewed], {
      type: reviewed.type,
      genre: payload.genre,
      primaryCues: payload.knownCues,
      demographicCues: payload.demographicCues,
    })?.evidence,
  );
  return (
    quality === "exact" ||
    (payload.outcome === "partial" && quality === "partial")
  );
}

function hasPublicAnchor(payload: ClassifiedArtworkDemand): boolean {
  const { type, knownCues } = payload;
  return type === "monster"
    ? knownCues.some((cue) => cue !== "creature" && isCreatureAnchor(cue))
    : partitionVisualCues(
        legacySceneDemand(payload) ? "location" : type,
        knownCues,
      ).primaryCues.length > 0;
}

function validFallback(payload: ClassifiedArtworkDemand): boolean {
  return (
    payload.selectionSource === "catalogue" ||
    (payload.selectionSource === "private" &&
      payload.type === "scene" &&
      payload.selectedAssetType === "location")
  );
}

function validUnmatchedQuality(payload: ClassifiedArtworkDemand): boolean {
  if (payload.outcome === "catalogue-gap")
    return payload.selectionSource === "none" && hasPublicAnchor(payload);
  return (
    payload.selectionSource === "none" ||
    payload.selectionSource === "catalogue"
  );
}

function validQuality(
  payload: ClassifiedArtworkDemand,
  asset: ArtworkAsset | undefined,
): boolean {
  switch (payload.outcome) {
    case "exact":
    case "partial":
      return validSuitableClaim(payload, asset);
    case "private":
      return (
        payload.selectionSource === "private" &&
        payload.selectedAssetType === null
      );
    case "saved-override":
      return payload.selectionSource === "override";
    case "fallback":
      return validFallback(payload);
    default:
      return validUnmatchedQuality(payload);
  }
}

function validGap(payload: ClassifiedArtworkDemand): boolean {
  const { outcome, gap } = payload;
  if (!ARTWORK_GAPS.includes(gap)) return false;
  switch (outcome) {
    case "exact":
    case "partial":
      return gap === "none";
    case "private":
    case "saved-override":
      return gap === "not-evaluable";
    case "fallback":
      return gap === "catalogue-gap"
        ? hasPublicAnchor(payload)
        : gap === "vocabulary-gap" || gap === "detection-failure";
    default:
      return outcome === gap;
  }
}

/** Both browser and worker use this admission guard. Old protocols are parsed independently. */
export function validClassifiedDemand(
  payload: ClassifiedArtworkDemand,
  asset: ArtworkAsset | undefined,
): boolean {
  const { outcome, candidateQuality, selectionSource, displayStatus } = payload;
  if (
    !isReportableArtworkOutcome(outcome) ||
    !ARTWORK_CANDIDATE_QUALITIES.includes(candidateQuality) ||
    !ARTWORK_SELECTION_SOURCES.includes(selectionSource) ||
    (displayStatus !== "not-observed" &&
      displayStatus !== "loaded" &&
      displayStatus !== "failed")
  )
    return false;
  if (displayStatus !== "not-observed" && selectionSource === "none")
    return false;
  return (
    validGap(payload) &&
    validSelection(payload, asset) &&
    validQuality(payload, asset)
  );
}
export * from "./demand-origin";
export function validateDemandCatalogue(input: unknown) {
  return readyArtworkCatalogue(parseCatalogue(input));
}
