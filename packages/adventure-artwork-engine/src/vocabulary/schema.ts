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

export const ArtworkVocabularyDocumentSchema = z.strictObject({
  kind: z.literal(ARTWORK_VOCABULARY_KIND),
  schemaVersion: z.literal(1),
  /** For people, for example "bundled-m10". Not part of the fingerprint. */
  label: z.string().trim().min(1).max(64),
  /** SHA-256 of the canonical content. Not part of itself. */
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  entries: z.array(entry).min(1).max(1000),
});

export type ArtworkVocabularyEntry = z.infer<typeof entry>;
export type ArtworkVocabularyDocument = z.infer<
  typeof ArtworkVocabularyDocumentSchema
>;

export function getArtworkVocabularyJsonSchema() {
  return z.toJSONSchema(ArtworkVocabularyDocumentSchema);
}
