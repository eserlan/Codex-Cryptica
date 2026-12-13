import { ZodError } from "zod";
import { parseCatalogue } from "../catalogue";
import { withArtworkVocabulary } from "./active";
import { compileArtworkVocabulary } from "./compile";
import {
  ArtworkVocabularyDocumentSchema,
  CREATURE_VOCABULARY_FACETS,
  MAX_VOCABULARY_DOCUMENT_BYTES,
  type ArtworkAssetTagOverride,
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

/** One finding. `code` is stable for programs, `message` is for people. */
export interface VocabularyIssue {
  code: string;
  message: string;
  /** The word, `asset:<id>` or `document` the finding is about. */
  target: string;
}
const issue = (
  code: string,
  target: string,
  message: string,
): VocabularyIssue => ({ code, target, message });

const retiredOf = (doc: ArtworkVocabularyDocument): readonly string[] =>
  doc.schemaVersion === 2 ? doc.retired : [];

function wordIssues(entries: readonly Entry[]): VocabularyIssue[] {
  const seen = new Set<string>();
  return entries.flatMap(({ word }) =>
    seen.size === seen.add(word).size
      ? [issue("word-duplicate", word, `Duplicate word "${word}"`)]
      : [],
  );
}

function synonymIssues(entries: readonly Entry[]): VocabularyIssue[] {
  const words = new Set(entries.map((e) => e.word));
  const owners = new Map<string, string>();
  const issues: VocabularyIssue[] = [];
  for (const entry of entries)
    for (const synonym of entry.synonyms) {
      const owner = owners.get(synonym);
      if (words.has(synonym))
        issues.push(
          issue(
            "synonym-is-word",
            synonym,
            `Synonym "${synonym}" is also a word`,
          ),
        );
      if (owner !== undefined && owner !== entry.word)
        issues.push(
          issue(
            "synonym-collision",
            synonym,
            `Synonym "${synonym}" maps to more than one word`,
          ),
        );
      if (owner === entry.word)
        issues.push(
          issue(
            "synonym-collision",
            synonym,
            `Synonym "${synonym}" is repeated on "${entry.word}"`,
          ),
        );
      owners.set(synonym, entry.word);
    }
  return issues;
}

function facetIssues({ word, facets }: Entry): VocabularyIssue[] {
  const creature = facets.filter(isCreatureFacet).length;
  const identity = facets.filter((f) => IDENTITY_FACETS.includes(f)).length;
  const found: [boolean, string][] = [
    [new Set(facets).size !== facets.length, `"${word}" repeats a facet`],
    [creature > 1, `"${word}" has more than one creature facet`],
    [
      creature > 0 && creature !== facets.length,
      `"${word}" mixes creature and artwork facets`,
    ],
    [identity > 1, `"${word}" has more than one person identity facet`],
    [
      facets.includes("feature") && facets.length > 1,
      `"${word}" combines the feature facet with another facet`,
    ],
  ];
  return found
    .filter(([bad]) => bad)
    .map(([, message]) => issue("facet-count", word, message));
}

function requiredWordIssues(entries: readonly Entry[]): VocabularyIssue[] {
  const byWord = new Map(entries.map((e) => [e.word, e]));
  return Object.entries(RULE_REQUIRED_WORDS)
    .filter(([word, facet]) => !byWord.get(word)?.facets.includes(facet))
    .map(([word, facet]) =>
      issue("rule-word-locked", word, `Rules need "${word}" as ${facet}`),
    );
}

const tagCues = (
  tags: Pick<
    ArtworkAssetTagOverride,
    | "primaryCues"
    | "settingCues"
    | "moodCues"
    | "timeCues"
    | "demographicCues"
    | "featureCues"
    | "excludes"
  >,
): string[] => [
  ...tags.primaryCues,
  ...tags.settingCues,
  ...tags.moodCues,
  ...tags.timeCues,
  ...(tags.demographicCues ?? []),
  ...(tags.featureCues ?? []),
  ...tags.excludes,
];

function scanRetiredWordTags(
  doc: Extract<ArtworkVocabularyDocument, { schemaVersion: 2 }>,
  reuse: (word: string, where: string) => void,
) {
  for (const tags of doc.assetTags)
    for (const cue of tagCues(tags)) reuse(cue, `as a tag on "${tags.id}"`);
  for (const asset of doc.assets ?? [])
    for (const cue of tagCues(asset)) reuse(cue, `as a tag on "${asset.id}"`);
}

/** A retired word is gone: it may not come back as a word, synonym or tag. */
function retiredIssues(doc: ArtworkVocabularyDocument): VocabularyIssue[] {
  const retired = retiredOf(doc);
  if (!retired.length) return [];
  const gone = new Set(retired);
  const issues: VocabularyIssue[] = [];
  if (gone.size !== retired.length)
    issues.push(issue("word-duplicate", "document", "Retired words repeat"));
  const reuse = (word: string, where: string) => {
    if (gone.has(word))
      issues.push(
        issue(
          "retired-reused",
          word,
          `Retired word "${word}" is used ${where}`,
        ),
      );
  };
  for (const entry of doc.entries) {
    reuse(entry.word, "as a word");
    for (const synonym of entry.synonyms) reuse(synonym, "as a synonym");
  }
  if (doc.schemaVersion === 2) scanRetiredWordTags(doc, reuse);
  return issues;
}

function tagIssues(doc: ArtworkVocabularyDocument): VocabularyIssue[] {
  if (doc.schemaVersion !== 2) return [];
  const words = new Set(doc.entries.map((e) => e.word));
  const seen = new Set<string>();
  const issues: VocabularyIssue[] = [];
  for (const tags of doc.assetTags) {
    const key = `${tags.id}@${tags.version}`;
    const target = `asset:${tags.id}`;
    if (seen.size === seen.add(key).size)
      issues.push(issue("tag-duplicate", target, `Duplicate tags for ${key}`));
    for (const cue of new Set(tagCues(tags)))
      if (!words.has(cue) && !doc.retired.includes(cue))
        issues.push(
          issue(
            "tag-unknown",
            target,
            `Tag "${cue}" on "${tags.id}" is not a vocabulary word`,
          ),
        );
  }
  return issues;
}

function addedAssetTagIssues(
  doc: Extract<ArtworkVocabularyDocument, { schemaVersion: 2 }>,
): VocabularyIssue[] {
  const words = new Set(doc.entries.map((e) => e.word));
  const seenIds = new Set<string>();
  const issues: VocabularyIssue[] = [];
  for (const asset of doc.assets ?? []) {
    const target = `asset:${asset.id}`;
    if (seenIds.size === seenIds.add(asset.id).size)
      issues.push(
        issue("asset-duplicate", target, `Duplicate asset "${asset.id}"`),
      );
    for (const cue of new Set(tagCues(asset)))
      if (!words.has(cue) && !doc.retired.includes(cue))
        issues.push(
          issue(
            "tag-unknown",
            target,
            `Tag "${cue}" on "${asset.id}" is not a vocabulary word`,
          ),
        );
  }
  return issues;
}

function zodAssetIssue(
  assets: readonly { id: string }[],
  zIssue: ZodError["issues"][number],
): VocabularyIssue {
  const index = typeof zIssue.path[0] === "number" ? zIssue.path[0] : -1;
  const asset = index >= 0 ? assets[index] : undefined;
  return issue(
    "asset-invalid",
    asset ? `asset:${asset.id}` : "document",
    zIssue.message,
  );
}

function parseAddedAssetsIssues(
  doc: Extract<ArtworkVocabularyDocument, { schemaVersion: 2 }>,
): VocabularyIssue[] {
  const assets = doc.assets ?? [];
  try {
    withArtworkVocabulary(compileArtworkVocabulary(doc), () =>
      parseCatalogue(assets),
    );
    return [];
  } catch (cause) {
    if (cause instanceof ZodError)
      return cause.issues.map((zIssue) => zodAssetIssue(assets, zIssue));
    const message =
      cause instanceof Error ? cause.message : "Invalid added assets";
    return [issue("asset-invalid", "document", message)];
  }
}

function assetIssues(doc: ArtworkVocabularyDocument): VocabularyIssue[] {
  if (doc.schemaVersion !== 2 || !doc.assets?.length) return [];
  const issues = addedAssetTagIssues(doc);
  return issues.length ? issues : parseAddedAssetsIssues(doc);
}

const sameFacets = (a: readonly string[], b: readonly string[]) =>
  [...a].sort().join() === [...b].sort().join();

function missingSynonyms(base: Entry, found: Entry): VocabularyIssue[] {
  return base.synonyms
    .filter((synonym) => !found.synonyms.includes(synonym))
    .map((synonym) =>
      issue(
        "synonym-missing",
        base.word,
        `Bundled synonym "${synonym}" is missing`,
      ),
    );
}

/** A bundled word that is not present: retired, or renamed to a present word. */
function absentBundledIssues(
  base: Entry,
  doc: ArtworkVocabularyDocument,
  byWord: ReadonlyMap<string, Entry>,
  owners: ReadonlyMap<string, Entry>,
): VocabularyIssue[] {
  if (retiredOf(doc).includes(base.word))
    return base.word in RULE_REQUIRED_WORDS
      ? [
          issue(
            "rule-word-locked",
            base.word,
            `Bundled word "${base.word}" is required by the matcher rules and cannot be retired`,
          ),
        ]
      : [];
  const renamed = owners.get(base.word);
  if (renamed && byWord.has(renamed.word))
    return sameFacets(renamed.facets, base.facets)
      ? missingSynonyms(base, renamed)
      : [
          issue(
            "facet-locked",
            base.word,
            `Bundled word "${base.word}" changed facets`,
          ),
        ];
  return [
    issue("bundled-missing", base.word, `Missing bundled word "${base.word}"`),
  ];
}

/**
 * The release rule. Against the bundled baseline each bundled word must be
 * present with the same facets (it may gain synonyms), listed as retired (never
 * a rule word), or renamed: a synonym of a present word with the same facets.
 * Words that are new to a release are unconstrained.
 */
function releaseIssues(
  doc: ArtworkVocabularyDocument,
  baseline: ArtworkVocabularyDocument,
): VocabularyIssue[] {
  const byWord = new Map(doc.entries.map((e) => [e.word, e]));
  const owners = new Map(
    doc.entries.flatMap((e) => e.synonyms.map((s) => [s, e] as const)),
  );
  return baseline.entries.flatMap((base) => {
    const found = byWord.get(base.word);
    if (!found) return absentBundledIssues(base, doc, byWord, owners);
    return [
      ...(sameFacets(found.facets, base.facets)
        ? []
        : [
            issue(
              "facet-locked",
              base.word,
              `Bundled word "${base.word}" changed facets`,
            ),
          ]),
      ...missingSynonyms(base, found),
    ];
  });
}

/** Coded findings the schema cannot express. An empty list means valid. */
export function artworkVocabularyIssues(
  doc: ArtworkVocabularyDocument,
  options: { baseline?: ArtworkVocabularyDocument } = {},
): VocabularyIssue[] {
  return [
    ...wordIssues(doc.entries),
    ...synonymIssues(doc.entries),
    ...doc.entries.flatMap(facetIssues),
    ...requiredWordIssues(doc.entries),
    ...retiredIssues(doc),
    ...tagIssues(doc),
    ...assetIssues(doc),
    ...(options.baseline ? releaseIssues(doc, options.baseline) : []),
  ];
}

/** The same findings as plain messages. */
export function validateArtworkVocabulary(
  doc: ArtworkVocabularyDocument,
  options: { baseline?: ArtworkVocabularyDocument } = {},
): string[] {
  return artworkVocabularyIssues(doc, options).map((i) => i.message);
}

export type ParsedArtworkVocabulary =
  | { ok: true; document: ArtworkVocabularyDocument }
  | { ok: false; issues: string[] };

const encoder = new TextEncoder();
function tooLarge(raw: unknown): boolean {
  try {
    return (
      encoder.encode(JSON.stringify(raw) ?? "").length >
      MAX_VOCABULARY_DOCUMENT_BYTES
    );
  } catch {
    return true;
  }
}

/** Size, schema, rules and a fingerprint recompute. Never throws. */
export async function parseArtworkVocabulary(
  raw: unknown,
  options: { baseline?: ArtworkVocabularyDocument } = {},
): Promise<ParsedArtworkVocabulary> {
  try {
    if (tooLarge(raw))
      return { ok: false, issues: ["Vocabulary document is too large"] };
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
