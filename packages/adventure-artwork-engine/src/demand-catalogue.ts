import { parseCatalogue, type ArtworkAsset } from "./catalogue";
import type { ArtworkCatalogueReadiness } from "./demand-telemetry";
import { getActiveArtworkVocabulary } from "./vocabulary/active";

function vocabularyField(override: string | null | undefined) {
  const active = getActiveArtworkVocabulary();
  const version =
    override === undefined
      ? active.bundled
        ? null
        : active.fingerprint
      : override;
  return version === null ? {} : { vocabularyVersion: version };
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
  /** Overrides the active vocabulary's fingerprint; `null` forces bundled. */
  vocabularyVersion?: string | null,
  /** What `catalogueVersion` hashes. The bundled seed, even when `assets`
   * carry release tag overrides, so the released pair stays predictable. */
  fingerprintAssets: readonly ArtworkAsset[] = assets,
  /** Explicit `catalogueVersion` for `#5924` full-catalogue releases. */
  catalogueVersionOverride?: string,
): Promise<ArtworkCatalogueReadiness> {
  let catalogueVersion = catalogueVersionOverride;
  if (!catalogueVersion) {
    const sorted = [...fingerprintAssets].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const bytes = new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(sorted)),
      ),
    );
    catalogueVersion = Array.from(bytes, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  }
  return {
    status: "ready",
    catalogueVersion,
    ...vocabularyField(vocabularyVersion),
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

export function validateDemandCatalogue(
  input: unknown,
  vocabularyVersion?: string | null,
) {
  return readyArtworkCatalogue(parseCatalogue(input), vocabularyVersion);
}
