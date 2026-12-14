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

/** Whether the release changes the catalogue at all. Bundled never does. */
function changesCatalogue(vocabulary: ArtworkVocabulary): boolean {
  return (
    !vocabulary.bundled &&
    (vocabulary.assetTags.size > 0 ||
      vocabulary.retired.size > 0 ||
      vocabulary.artworkSynonyms.size > 0 ||
      vocabulary.assets.length > 0 ||
      vocabulary.catalogue !== null)
  );
}

/**
 * The seed followed by the assets the release adds. An added asset whose id
 * is already in the seed is left out: the seed wins, so folding released
 * assets into the seed later never duplicates them.
 */
export function withReleaseAssets(
  seed: readonly ArtworkAsset[],
  vocabulary: ArtworkVocabulary,
): readonly ArtworkAsset[] {
  if (vocabulary.bundled || !vocabulary.assets.length) return seed;
  const ids = new Set(seed.map((asset) => asset.id));
  return [...seed, ...vocabulary.assets.filter((asset) => !ids.has(asset.id))];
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
 * The seed with a release applied, as new objects (the seed is never mutated).
 * 0. The release's added assets join the seed (see `withReleaseAssets`).
 * 1. An override replaces the tag fields of the asset with the same id AND
 *    version; any other override is stale and skipped.
 * 2. Every tag is then normalised through the release, which also covers
 *    assets added to the seed after the release was published.
 * The caller parses the result with `parseCatalogue` under the release.
 */
export function applyArtworkTagOverrides(
  seed: readonly ArtworkAsset[],
  vocabulary: ArtworkVocabulary,
): { assets: ArtworkAsset[]; stale: StaleOverride[] } {
  if (!changesCatalogue(vocabulary)) return { assets: [...seed], stale: [] };
  const used = new Set<string>();
  const base = vocabulary.catalogue ?? withReleaseAssets(seed, vocabulary);
  const assets = base.map((asset) => {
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
const catalogueMemo = new WeakMap<ArtworkVocabulary, ArtworkAsset[]>();

/**
 * The catalogue a client shows under a release: the release's full catalogue
 * (when present) or the seed plus added assets, with overrides applied, memoised.
 */
export function effectiveArtworkAssets(
  seed: readonly ArtworkAsset[],
  vocabulary: ArtworkVocabulary,
): readonly ArtworkAsset[] {
  if (!changesCatalogue(vocabulary)) return seed;
  if (vocabulary.catalogue !== null) {
    let assets = catalogueMemo.get(vocabulary);
    if (!assets)
      catalogueMemo.set(
        vocabulary,
        (assets = applyArtworkTagOverrides(seed, vocabulary).assets),
      );
    return assets;
  }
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
