import type { ArtworkAsset } from "./catalogue";
import {
  isArtworkCue,
  isNpcDemographicCue,
  isSettingCue,
  isTimeCue,
} from "./cues";
import { isCreatureAnchor, isCreatureCue } from "./creature-cues";

/** Bump when matching, cue extraction or selection semantics change. */
export const ARTWORK_MATCHER_VERSION = 4;
export const ARTWORK_DEMAND_PROTOCOL = 2;
export const ARTWORK_DEMAND_TYPES = [
  "location",
  "npc",
  "scene",
  "atmosphere",
  "monster",
] as const;
export const ARTWORK_DEMAND_GENRES = [
  "neutral",
  "fantasy",
  "contemporary",
  "science-fiction",
  "horror",
] as const;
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

/** Monster catalogue assets are not supported yet. A demand must have a
 * reviewed identity anchor, not merely a size or location. */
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
  };
}
