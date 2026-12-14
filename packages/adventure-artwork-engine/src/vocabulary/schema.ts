import { z } from "zod";

/**
 * The facets a vocabulary word can play. Matcher rules are written against
 * facets, never against individual words (apart from RULE_REQUIRED_WORDS).
 */
export const ARTWORK_VOCABULARY_FACETS = [
  "setting",
  "ancestry",
  "specific-role",
  "generic-role",
  "gender",
  "age",
  "scene",
  "mood",
  "lighting",
  "weather",
  "daypart",
  "season",
  "creature-species",
  "creature-family",
  "creature-size",
  "creature-form",
  "feature",
] as const;
export type ArtworkVocabularyFacet = (typeof ARTWORK_VOCABULARY_FACETS)[number];

export const CREATURE_VOCABULARY_FACETS = [
  "creature-species",
  "creature-family",
  "creature-size",
  "creature-form",
] as const satisfies readonly ArtworkVocabularyFacet[];

export const ARTWORK_VOCABULARY_KIND = "codex-cryptica.artwork-vocabulary";

const word = z
  .string()
  .regex(/^[a-z]+(?:-[a-z]+)*$/)
  .min(2)
  .max(32);
const synonym = z
  .string()
  .regex(/^[a-z]+(?:[ -][a-z]+)*$/)
  .min(2)
  .max(40);
const entry = z.strictObject({
  word,
  facets: z.array(z.enum(ARTWORK_VOCABULARY_FACETS)).min(1).max(3),
  synonyms: z.array(synonym).max(24),
});

const retiredWords = z.array(word).max(1000);

/** One asset's tag fields as published in a release (the seven editable fields). */
const tagOverride = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(100),
  version: z.number().int().positive(),
  primaryCues: z.array(word).max(24),
  settingCues: z.array(word).max(24),
  moodCues: z.array(word).max(24),
  timeCues: z.array(word).max(24),
  demographicCues: z.array(word).max(8).optional(),
  featureCues: z.array(word).max(4).optional(),
  excludes: z.array(word).max(24),
});

/**
 * A complete catalogue entry a release adds to the bundled seed. Only its
 * identity is checked here; `fitsCatalogue` parses it in full under the
 * release, and nothing reads a release that does not fit.
 */
const addedAsset = z.looseObject({
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(100),
  version: z.number().int().positive(),
});

/** Most assets one release may add in delta mode (#5923). */
export const MAX_RELEASE_ASSETS = 300;
/** Most assets one full-catalogue release may carry (#5924). */
export const MAX_CATALOGUE_RELEASE_ASSETS = 600;

const header = {
  kind: z.literal(ARTWORK_VOCABULARY_KIND),
  /** For people, for example "bundled-m10". Not part of the fingerprint. */
  label: z.string().trim().min(1).max(64),
  /** SHA-256 of the canonical content. Not part of itself. */
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  entries: z.array(entry).min(1).max(1000),
};

export const ArtworkVocabularyDocumentV1Schema = z.strictObject({
  ...header,
  schemaVersion: z.literal(1),
});

/** A release: the vocabulary, the words it retired and the asset tag overrides. */
export const ArtworkVocabularyDocumentV2Schema = z.strictObject({
  ...header,
  schemaVersion: z.literal(2),
  /** Words that were deliberately removed. They keep old rows readable. */
  retired: retiredWords,
  assetTags: z.array(tagOverride).max(MAX_CATALOGUE_RELEASE_ASSETS),
  /** Catalogue entries this release adds to the seed (#5923 delta). Absent means none. */
  assets: z.array(addedAsset).max(MAX_RELEASE_ASSETS).optional(),
  /** Full catalogue shipped in this release (#5924). Mutually exclusive with `assets`. */
  catalogue: z.array(addedAsset).max(MAX_CATALOGUE_RELEASE_ASSETS).optional(),
});

export const ArtworkVocabularyDocumentSchema = z.discriminatedUnion(
  "schemaVersion",
  [ArtworkVocabularyDocumentV1Schema, ArtworkVocabularyDocumentV2Schema],
);

export type ArtworkVocabularyEntry = z.infer<typeof entry>;
export type ArtworkAssetTagOverride = z.infer<typeof tagOverride>;
export type ArtworkReleaseAsset = z.infer<typeof addedAsset>;
export type ArtworkVocabularyDocumentV1 = z.infer<
  typeof ArtworkVocabularyDocumentV1Schema
>;
export type ArtworkVocabularyDocumentV2 = z.infer<
  typeof ArtworkVocabularyDocumentV2Schema
>;
export type ArtworkVocabularyDocument =
  | ArtworkVocabularyDocumentV1
  | ArtworkVocabularyDocumentV2;

/** A serialised release is at most this many bytes. Checked before the schema. */
export const MAX_VOCABULARY_DOCUMENT_BYTES = 1280 * 1024;

export function getArtworkVocabularyJsonSchema() {
  return z.toJSONSchema(ArtworkVocabularyDocumentV1Schema);
}

export function getArtworkVocabularyV2JsonSchema() {
  return z.toJSONSchema(ArtworkVocabularyDocumentV2Schema);
}
