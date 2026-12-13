import { parseCatalogue, type ArtworkAsset } from "../catalogue";
import type { ArtworkAssetTagOverride } from "./schema";
import type { ArtworkVocabulary } from "./compile";
import { withArtworkVocabulary } from "./active";

/** An override that no longer fits the seed. Reported, never applied. */
export interface StaleOverride {
  code: "stale-override";
  id: string;
  version: number;
}

const TAG_FIELDS = [
  "primaryCues",
  "settingCues",
  "moodCues",
  "timeCues",
  "demographicCues",
  "featureCues",
  "excludes",
] as const;

/** A release word for a tag: a synonym follows its word, a retired word goes. */
function normaliseTag(
  tag: string,
  vocabulary: ArtworkVocabulary,
): string | undefined {
  if (vocabulary.retired.has(tag)) return undefined;
  return (
    vocabulary.artworkSynonyms.get(tag) ??
    vocabulary.creatureAliases.get(tag) ??
    tag
  );
}

function normaliseList(
  tags: readonly string[],
  vocabulary: ArtworkVocabulary,
): string[] {
  return [
    ...new Set(
      tags
        .map((tag) => normaliseTag(tag, vocabulary))
        .filter((tag): tag is string => tag !== undefined),
    ),
  ];
}

/** Whether the release changes any tag or adds any asset at all. Bundled never does. */
function changesCatalogue(vocabulary: ArtworkVocabulary): boolean {
  return (
    !vocabulary.bundled &&
    (vocabulary.assets.length > 0 ||
      vocabulary.assetTags.size > 0 ||
      vocabulary.retired.size > 0 ||
      vocabulary.artworkSynonyms.size > 0)
  );
}

function withTags(
  asset: ArtworkAsset,
  tags: Partial<Record<(typeof TAG_FIELDS)[number], readonly string[]>>,
): ArtworkAsset {
  const next: Record<string, unknown> = { ...asset };
  for (const field of TAG_FIELDS) {
    const list = tags[field];
    if (list === undefined) {
      if (field === "demographicCues" || field === "featureCues")
        delete next[field];
      continue;
    }
    next[field] = [...list];
  }
  return next as ArtworkAsset;
}

/**
 * The seed plus any release-added assets with tag overrides and word
 * normalisation applied, as new objects (the seed is never mutated).
 * 1. A release asset whose id is already in the seed is ignored (seed wins).
 * 2. An override replaces the tag fields of the asset with the same id AND
 *    version; any other override is stale and skipped.
 * 3. Every tag is then normalised through the release, which also covers
 *    assets added to the seed after the release was published.
 * The caller parses the result with `parseCatalogue` under the release.
 */
export function applyArtworkTagOverrides(
  seed: readonly ArtworkAsset[],
  vocabulary: ArtworkVocabulary,
): { assets: ArtworkAsset[]; stale: StaleOverride[] } {
  if (!changesCatalogue(vocabulary)) return { assets: [...seed], stale: [] };
  const seedIds = new Set(seed.map((asset) => asset.id));
  const combined = [
    ...seed,
    ...vocabulary.assets.filter((asset) => !seedIds.has(asset.id)),
  ];
  const used = new Set<string>();
  const assets = combined.map((asset) => {
    const key = `${asset.id}@${asset.version}`;
    const override: ArtworkAssetTagOverride | undefined =
      vocabulary.assetTags.get(key);
    if (override) used.add(key);
    const source = (override ?? asset) as unknown as Record<
      string,
      readonly string[] | undefined
    >;
    return withTags(
      asset,
      Object.fromEntries(
        TAG_FIELDS.map((field) => {
          const list = source[field];
          return [field, list && normaliseList(list, vocabulary)];
        }),
      ),
    );
  });
  const stale = [...vocabulary.assetTags.values()]
    .filter((tags) => !used.has(`${tags.id}@${tags.version}`))
    .map(({ id, version }): StaleOverride => ({
      code: "stale-override",
      id,
      version,
    }));
  return { assets, stale };
}

const memo = new WeakMap<
  ArtworkVocabulary,
  WeakMap<readonly ArtworkAsset[], ArtworkAsset[]>
>();

/** The catalogue a client shows under a release: seed plus added assets and overrides, memoised. */
export function effectiveArtworkAssets(
  seed: readonly ArtworkAsset[],
  vocabulary: ArtworkVocabulary,
): readonly ArtworkAsset[] {
  if (!changesCatalogue(vocabulary)) return seed;
  let bySeed = memo.get(vocabulary);
  if (!bySeed) memo.set(vocabulary, (bySeed = new WeakMap()));
  let assets = bySeed.get(seed);
  if (!assets)
    bySeed.set(
      seed,
      (assets = applyArtworkTagOverrides(seed, vocabulary).assets),
    );
  return assets;
}

/** Whether the seed plus this release is a valid catalogue. Never throws. */
export function fitsCatalogue(
  seed: readonly ArtworkAsset[],
  vocabulary: ArtworkVocabulary,
): boolean {
  try {
    withArtworkVocabulary(vocabulary, () =>
      parseCatalogue(effectiveArtworkAssets(seed, vocabulary)),
    );
    return true;
  } catch {
    return false;
  }
}
