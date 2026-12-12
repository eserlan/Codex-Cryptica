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

type Entry = ArtworkVocabularyDocument["entries"][number];

function wordIssues(entries: readonly Entry[]): string[] {
  const seen = new Set<string>();
  return entries.flatMap(({ word }) =>
    seen.size === seen.add(word).size ? [`Duplicate word "${word}"`] : [],
  );
}

function synonymIssues(entries: readonly Entry[]): string[] {
  const words = new Set(entries.map((e) => e.word));
  const owners = new Map<string, string>();
  const issues: string[] = [];
  for (const entry of entries)
    for (const synonym of entry.synonyms) {
      const owner = owners.get(synonym);
      if (words.has(synonym))
        issues.push(`Synonym "${synonym}" is also a word`);
      if (owner !== undefined && owner !== entry.word)
        issues.push(`Synonym "${synonym}" maps to more than one word`);
      if (owner === entry.word)
        issues.push(`Synonym "${synonym}" is repeated on "${entry.word}"`);
      owners.set(synonym, entry.word);
    }
  return issues;
}

function facetIssues({ word, facets }: Entry): string[] {
  const creature = facets.filter(isCreatureFacet).length;
  const identity = facets.filter((f) => IDENTITY_FACETS.includes(f)).length;
  return [
    new Set(facets).size !== facets.length && `"${word}" repeats a facet`,
    creature > 1 && `"${word}" has more than one creature facet`,
    creature > 0 &&
      creature !== facets.length &&
      `"${word}" mixes creature and artwork facets`,
    identity > 1 && `"${word}" has more than one person identity facet`,
  ].filter((issue): issue is string => issue !== false);
}

function requiredWordIssues(entries: readonly Entry[]): string[] {
  const byWord = new Map(entries.map((e) => [e.word, e]));
  return Object.entries(RULE_REQUIRED_WORDS)
    .filter(([word, facet]) => !byWord.get(word)?.facets.includes(facet))
    .map(([word, facet]) => `Rules need "${word}" as ${facet}`);
}

/** Semantic rules the schema cannot express. An empty list means valid. */
export function validateArtworkVocabulary(
  doc: ArtworkVocabularyDocument,
  options: { baseline?: ArtworkVocabularyDocument } = {},
): string[] {
  return [
    ...wordIssues(doc.entries),
    ...synonymIssues(doc.entries),
    ...doc.entries.flatMap(facetIssues),
    ...requiredWordIssues(doc.entries),
    ...(options.baseline ? supersetIssues(doc, options.baseline) : []),
  ];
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
