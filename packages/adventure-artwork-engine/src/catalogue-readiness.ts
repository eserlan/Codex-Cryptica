import type { ArtworkAsset } from "./catalogue";
import type { ArtworkAliases } from "./cues";

export function publicArtworkIds(
  assets: readonly ArtworkAsset[],
): ReadonlySet<string> {
  return new Set(
    assets
      .filter((asset) => !asset.withdrawn && asset.review.status === "approved")
      .map((asset) => asset.id),
  );
}

function sortedAliasPairs(
  aliases: ArtworkAliases | undefined,
): Array<[string, string]> {
  if (!aliases) return [];
  const entries =
    aliases instanceof Map
      ? [...aliases.entries()]
      : Object.entries(aliases as Readonly<Record<string, string>>);
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Deterministic SHA-256 fingerprint of public catalogue assets (and optional runtime aliases). */
export async function computeCatalogueVersion(
  assets: readonly ArtworkAsset[],
  aliases?: ArtworkAliases,
): Promise<string> {
  const sorted = [...assets].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const aliasPairs = sortedAliasPairs(aliases);
  const payload =
    aliasPairs.length > 0
      ? JSON.stringify({ assets: sorted, aliases: aliasPairs })
      : JSON.stringify(sorted);
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload)),
  );
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export interface ReadyArtworkCatalogue {
  status: "ready";
  catalogueVersion: string;
  publicAssetIds: ReadonlySet<string>;
  publicAssets: ReadonlyMap<string, ArtworkAsset>;
}

/** Build deterministic readiness metadata for an already-parsed asset list. */
export async function buildArtworkCatalogueReadiness(
  assets: readonly ArtworkAsset[],
  options: {
    readonly fingerprintAssets?: readonly ArtworkAsset[];
    readonly catalogueVersion?: string;
    readonly aliases?: ArtworkAliases;
  } = {},
): Promise<ReadyArtworkCatalogue> {
  const catalogueVersion =
    options.catalogueVersion ??
    (await computeCatalogueVersion(
      options.fingerprintAssets ?? assets,
      options.aliases,
    ));
  const publicAssetIds = publicArtworkIds(assets);
  const publicAssets = new Map(
    assets
      .filter((asset) => !asset.withdrawn && asset.review.status === "approved")
      .map((asset) => [asset.id, asset]),
  );
  return {
    status: "ready",
    catalogueVersion,
    publicAssetIds,
    publicAssets,
  };
}
