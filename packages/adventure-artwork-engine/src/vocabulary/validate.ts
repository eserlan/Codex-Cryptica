import {
  ArtworkVocabularyDocumentSchema,
  CREATURE_VOCABULARY_FACETS,
  type ArtworkVocabularyDocument,
  type ArtworkVocabularyFacet,
} from "./schema";
import { computeArtworkVocabularyFingerprint } from "./fingerprint";

/** Words the matcher rules name directly, with the facet each must keep. */
export const RULE_REQUIRED_WORDS: Readonly<
  Record<string, ArtworkVocabularyFacet>
> = {
  human: "ancestry",
  interior: "setting",
  exterior: "setting",
  urban: "setting",
  rural: "setting",
  wilderness: "setting",
  village: "setting",
  town: "setting",
  city: "setting",
  sunlit: "lighting",
  moonlit: "lighting",
  day: "daypart",
  creature: "creature-family",
};

const IDENTITY_FACETS: readonly ArtworkVocabularyFacet[] = [
  "ancestry",
  "specific-role",
  "generic-role",
  "gender",
  "age",
];
const isCreatureFacet = (facet: ArtworkVocabularyFacet) =>
  (CREATURE_VOCABULARY_FACETS as readonly string[]).includes(facet);

/** Semantic rules the schema cannot express. An empty list means valid. */
export function validateArtworkVocabulary(
  doc: ArtworkVocabularyDocument,
  options: { baseline?: ArtworkVocabularyDocument } = {},
): string[] {
  const issues: string[] = [];
  const byWord = new Map<
    string,
    ArtworkVocabularyDocument["entries"][number]
  >();
  const synonymOwner = new Map<string, string>();
  for (const entry of doc.entries) {
    if (byWord.has(entry.word)) issues.push(`Duplicate word "${entry.word}"`);
    byWord.set(entry.word, entry);
  }
  for (const entry of doc.entries) {
    for (const synonym of entry.synonyms) {
      if (byWord.has(synonym))
        issues.push(`Synonym "${synonym}" is also a word`);
      const owner = synonymOwner.get(synonym);
      if (owner !== undefined && owner !== entry.word)
        issues.push(`Synonym "${synonym}" maps to more than one word`);
      else if (owner === entry.word)
        issues.push(`Synonym "${synonym}" is repeated on "${entry.word}"`);
      synonymOwner.set(synonym, entry.word);
    }
    if (new Set(entry.facets).size !== entry.facets.length)
      issues.push(`"${entry.word}" repeats a facet`);
    const creature = entry.facets.filter(isCreatureFacet);
    if (creature.length > 1)
      issues.push(`"${entry.word}" has more than one creature facet`);
    if (creature.length && creature.length !== entry.facets.length)
      issues.push(`"${entry.word}" mixes creature and artwork facets`);
    if (entry.facets.filter((f) => IDENTITY_FACETS.includes(f)).length > 1)
      issues.push(`"${entry.word}" has more than one person identity facet`);
  }
  for (const [required, facet] of Object.entries(RULE_REQUIRED_WORDS)) {
    if (!byWord.get(required)?.facets.includes(facet))
      issues.push(`Rules need "${required}" as ${facet}`);
  }
  if (options.baseline) issues.push(...supersetIssues(doc, options.baseline));
  return issues;
}

function supersetIssues(
  doc: ArtworkVocabularyDocument,
  baseline: ArtworkVocabularyDocument,
): string[] {
  const issues: string[] = [];
  const byWord = new Map(doc.entries.map((e) => [e.word, e]));
  for (const base of baseline.entries) {
    const found = byWord.get(base.word);
    if (!found) {
      issues.push(`Missing bundled word "${base.word}"`);
      continue;
    }
    if ([...found.facets].sort().join() !== [...base.facets].sort().join())
      issues.push(`Bundled word "${base.word}" changed facets`);
    for (const synonym of base.synonyms)
      if (!found.synonyms.includes(synonym))
        issues.push(`Bundled synonym "${synonym}" is missing`);
  }
  return issues;
}

export type ParsedArtworkVocabulary =
  | { ok: true; document: ArtworkVocabularyDocument }
  | { ok: false; issues: string[] };

/** Schema, rules and a fingerprint recompute. Never throws. */
export async function parseArtworkVocabulary(
  raw: unknown,
  options: { baseline?: ArtworkVocabularyDocument } = {},
): Promise<ParsedArtworkVocabulary> {
  try {
    const parsed = ArtworkVocabularyDocumentSchema.safeParse(raw);
    if (!parsed.success)
      return {
        ok: false,
        issues: parsed.error.issues.map(
          (i) => `${i.path.join(".") || "document"}: ${i.message}`,
        ),
      };
    const issues = validateArtworkVocabulary(parsed.data, options);
    if (issues.length) return { ok: false, issues };
    const fingerprint = await computeArtworkVocabularyFingerprint(parsed.data);
    if (fingerprint !== parsed.data.fingerprint)
      return { ok: false, issues: ["Fingerprint does not match the content"] };
    return { ok: true, document: parsed.data };
  } catch {
    return { ok: false, issues: ["Vocabulary could not be read"] };
  }
}
