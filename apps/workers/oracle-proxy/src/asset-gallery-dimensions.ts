import { seedArtwork } from "@codex/adventure-artwork-engine/seed";

export interface AssetDimensions {
  readonly width: number;
  readonly height: number;
}

interface VariantLike {
  readonly url?: unknown;
  readonly width?: unknown;
  readonly height?: unknown;
}

interface AssetVariantsLike {
  readonly variants: {
    readonly preview?: VariantLike;
    readonly display?: VariantLike;
  };
}

/** Validates that `dims` carries finite positive integer pixel dimensions. */
export function isValidAssetDimensions(
  dims:
    | { readonly width?: unknown; readonly height?: unknown }
    | null
    | undefined,
): dims is AssetDimensions {
  if (!dims) return false;
  const { width, height } = dims;
  return (
    typeof width === "number" &&
    Number.isSafeInteger(width) &&
    width > 0 &&
    typeof height === "number" &&
    Number.isSafeInteger(height) &&
    height > 0
  );
}

/** Builds an exact-URL lookup index from artwork preview and display variants. */
export function buildAssetDimensionIndex(
  assets: readonly AssetVariantsLike[],
): Map<string, AssetDimensions> {
  const index = new Map<string, AssetDimensions>();
  for (const asset of assets) {
    for (const variant of [asset.variants.preview, asset.variants.display]) {
      if (!variant || typeof variant.url !== "string" || !variant.url) continue;
      const url = variant.url;
      if (!isValidAssetDimensions(variant)) continue;
      index.set(url, { width: variant.width, height: variant.height });
    }
  }
  return index;
}

const KNOWN_ASSET_DIMENSIONS = buildAssetDimensionIndex(seedArtwork);

/** Returns recorded pixel dimensions for an exact asset URL, or `undefined` if unknown. */
export function lookupKnownAssetDimensions(
  url: string,
  index: ReadonlyMap<string, AssetDimensions> = KNOWN_ASSET_DIMENSIONS,
): AssetDimensions | undefined {
  if (!url) return undefined;
  return index.get(url);
}
