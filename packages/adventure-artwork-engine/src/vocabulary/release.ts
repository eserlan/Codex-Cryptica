import { parseCatalogue, type ArtworkAsset } from "../catalogue";
import { withArtworkVocabulary } from "./active";
import { compileArtworkVocabulary } from "./compile";
import { computeArtworkVocabularyFingerprint } from "./fingerprint";
import {
  ARTWORK_VOCABULARY_KIND,
  MAX_CATALOGUE_RELEASE_ASSETS,
  MAX_RELEASE_ASSETS,
  MAX_VOCABULARY_DOCUMENT_BYTES,
  type ArtworkAssetTagOverride,
  type ArtworkVocabularyDocument,
  type ArtworkVocabularyDocumentV2,
  type ArtworkVocabularyEntry,
  type ArtworkVocabularyFacet,
} from "./schema";
import { artworkVocabularyIssues, type VocabularyIssue } from "./validate";
import { effectiveArtworkAssets } from "./tags";

/** A word an operator touched, as stored. Audit fields are never read. */
export interface ArtworkWordRow {
  word: string;
  facets: readonly ArtworkVocabularyFacet[];
  synonyms: readonly string[];
  status: "active" | "retired" | "renamed";
  renamedTo?: string | null;
  /** On a rename: keep the old word as a synonym (default) or retire it. */
  keepOldAsSynonym?: boolean;
  origin: "bundled" | "admin";
  seq: number;
}

/** Tag override for one existing asset, as stored. */
export interface ArtworkTagRow {
  assetId: string;
  version: number;
  tags: Partial<Omit<ArtworkAssetTagOverride, "id" | "version">>;
}

export interface ReleaseIssue extends VocabularyIssue {
  /** Warnings (a stale override) never block a publish. */
  severity: "error" | "warning";
}

export interface BuiltArtworkRelease {
  document: ArtworkVocabularyDocumentV2;
  issues: ReleaseIssue[];
}

const TAG_LIST_FIELDS = [
  "primaryCues",
  "settingCues",
  "moodCues",
  "timeCues",
  "demographicCues",
  "featureCues",
  "excludes",
] as const;

const error = (
  code: string,
  target: string,
  message: string,
): ReleaseIssue => ({
  code,
  target,
  message,
  severity: "error",
});

interface Draft {
  entries: ArtworkVocabularyEntry[];
  retired: Set<string>;
  /** Old word to new word, for tags written before a rename. */
  renamed: Map<string, string>;
  issues: ReleaseIssue[];
}

function entryFor(row: ArtworkWordRow): ArtworkVocabularyEntry {
  return {
    word: row.word,
    facets: [...row.facets],
    synonyms: [...row.synonyms],
  };
}

function renamedEntry(row: ArtworkWordRow, to: string): ArtworkVocabularyEntry {
  return {
    word: to,
    facets: [...row.facets],
    synonyms: [
      ...row.synonyms,
      ...(row.keepOldAsSynonym === false ? [] : [row.word]),
    ],
  };
}

/** Applies one row to the entries. Returns the replacement, or null to drop. */
function applyRow(
  row: ArtworkWordRow,
  draft: Draft,
): ArtworkVocabularyEntry | null {
  if (row.status === "retired") {
    draft.retired.add(row.word);
    return null;
  }
  if (row.status === "renamed" && row.renamedTo) {
    draft.renamed.set(row.word, row.renamedTo);
    if (row.keepOldAsSynonym === false) draft.retired.add(row.word);
    return renamedEntry(row, row.renamedTo);
  }
  return entryFor(row);
}

function buildEntries(
  bundled: ArtworkVocabularyDocument,
  words: readonly ArtworkWordRow[],
  draft: Draft,
) {
  const bundledWords = new Set(bundled.entries.map((e) => e.word));
  const rows = new Map(words.map((row) => [row.word, row]));
  for (const base of bundled.entries) {
    const row = rows.get(base.word);
    if (!row || row.origin !== "bundled") {
      draft.entries.push({ ...base, facets: [...base.facets] });
      continue;
    }
    const next = applyRow(row, draft);
    if (next) draft.entries.push(next);
  }
  addAdminWords(bundledWords, words, draft);
}

function addAdminWords(
  bundledWords: ReadonlySet<string>,
  words: readonly ArtworkWordRow[],
  draft: Draft,
) {
  const added = words
    .filter((row) => row.origin === "admin")
    .sort((a, b) => a.seq - b.seq);
  for (const row of added) {
    if (bundledWords.has(row.word)) {
      draft.issues.push(
        error(
          "bundled-conflict",
          row.word,
          `"${row.word}" is now a bundled word; use the bundled definition`,
        ),
      );
      continue;
    }
    if (row.status === "active" && row.facets.length !== 1)
      draft.issues.push(
        error(
          "facet-count",
          row.word,
          `"${row.word}" must have exactly one facet`,
        ),
      );
    const next = applyRow(row, draft);
    if (next) draft.entries.push(next);
  }
}

const sortById = <T extends { id: string; version: number }>(list: T[]) =>
  list.sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version,
  );

/** Tags as written, following renames and dropping retired words. */
function normalisedTags(
  tags: ArtworkTagRow["tags"],
  draft: Draft,
): Omit<ArtworkAssetTagOverride, "id" | "version"> {
  const clean = (list: readonly string[] | undefined) => [
    ...new Set(
      (list ?? [])
        .map((tag) => draft.renamed.get(tag) ?? tag)
        .filter((tag) => !draft.retired.has(tag)),
    ),
  ];
  const next: Record<string, string[]> = {};
  for (const field of TAG_LIST_FIELDS) {
    const list = clean(tags[field]);
    if (list.length || (field !== "demographicCues" && field !== "featureCues"))
      next[field] = list;
  }
  return next as Omit<ArtworkAssetTagOverride, "id" | "version">;
}

function tagFieldIssues(
  asset: ArtworkAsset,
  tags: Omit<ArtworkAssetTagOverride, "id" | "version">,
  facets: ReadonlyMap<string, readonly string[]>,
): ReleaseIssue[] {
  const target = `asset:${asset.id}`;
  const has = (word: string, facet: string) =>
    facets.get(word)?.includes(facet) ?? false;
  const all = TAG_LIST_FIELDS.flatMap((f) => tags[f] ?? []);
  const found: [boolean, string][] = [
    [all.length > 24, "A portrait carries at most 24 tags"],
    [new Set(all).size !== all.length, "A tag is repeated"],
    [
      (tags.demographicCues ?? []).some(
        (w) => !has(w, "gender") && !has(w, "age"),
      ),
      "Demographic tags must be gender or age words",
    ],
    [
      (tags.demographicCues ?? []).filter((w) => has(w, "gender")).length > 1 ||
        (tags.demographicCues ?? []).filter((w) => has(w, "age")).length > 1,
      "A portrait has at most one gender and one age tag",
    ],
    [
      (tags.featureCues ?? []).length > 0 && asset.type !== "npc",
      "Feature tags are for people only",
    ],
    [
      (tags.featureCues ?? []).some((w) => !has(w, "feature")),
      "Feature tags must be feature words",
    ],
    [
      TAG_LIST_FIELDS.filter((f) => f !== "featureCues").some((f) =>
        (tags[f] ?? []).some((w) => has(w, "feature")),
      ),
      "A feature word belongs in the feature tags only",
    ],
  ];
  return found
    .filter(([bad]) => bad)
    .map(([, message]) => error("tag-field", target, message));
}

function buildTags(
  words: ReadonlySet<string>,
  facets: ReadonlyMap<string, readonly string[]>,
  rows: readonly ArtworkTagRow[],
  catalogue: readonly ArtworkAsset[],
  draft: Draft,
): ArtworkAssetTagOverride[] {
  const byId = new Map(catalogue.map((a) => [`${a.id}@${a.version}`, a]));
  const overrides: ArtworkAssetTagOverride[] = [];
  for (const row of rows) {
    const asset = byId.get(`${row.assetId}@${row.version}`);
    if (!asset) {
      draft.issues.push({
        code: "stale-override",
        severity: "warning",
        target: `asset:${row.assetId}`,
        message: `Tags for ${row.assetId} v${row.version} no longer match the seed`,
      });
      continue;
    }
    const tags = normalisedTags(row.tags, draft);
    for (const cue of new Set(TAG_LIST_FIELDS.flatMap((f) => tags[f] ?? [])))
      if (!words.has(cue))
        draft.issues.push(
          error(
            "tag-unknown",
            `asset:${row.assetId}`,
            `"${cue}" is not an active vocabulary word`,
          ),
        );
    draft.issues.push(...tagFieldIssues(asset, tags, facets));
    overrides.push({ id: row.assetId, version: row.version, ...tags });
  }
  return sortById(overrides);
}

/** How many assets carry each word, counting overrides over the seed (and any added assets). */
export function artworkWordUsage(
  seed: readonly ArtworkAsset[],
  rows: readonly ArtworkTagRow[],
): Map<string, number> {
  const overrides = new Map(rows.map((r) => [`${r.assetId}@${r.version}`, r]));
  const usage = new Map<string, number>();
  for (const asset of seed) {
    const tags: Partial<
      Record<(typeof TAG_LIST_FIELDS)[number], readonly string[]>
    > = overrides.get(`${asset.id}@${asset.version}`)?.tags ?? asset;
    const used = new Set(TAG_LIST_FIELDS.flatMap((f) => tags[f] ?? []));
    for (const word of used) usage.set(word, (usage.get(word) ?? 0) + 1);
  }
  return usage;
}

/** Retiring an ancestry word would turn its portraits into the human default. */
function ancestryInUse(
  draft: Draft,
  facets: ReadonlyMap<string, readonly string[]>,
  usage: ReadonlyMap<string, number>,
): ReleaseIssue[] {
  return [...draft.retired]
    .filter((word) => facets.get(word)?.includes("ancestry"))
    .filter((word) => (usage.get(word) ?? 0) > 0)
    .map((word) =>
      error(
        "ancestry-in-use",
        word,
        `"${word}" is still tagged on ${usage.get(word)} portraits; retag them first`,
      ),
    );
}

/**
 * Why one entry is not a valid catalogue asset under the active vocabulary,
 * or null when it is. Run it inside `withArtworkVocabulary` for a release.
 */
export function artworkAssetProblem(asset: unknown): string | null {
  try {
    parseCatalogue([asset]);
    return null;
  } catch (cause) {
    const issues = (cause as { issues?: { message: string }[] }).issues;
    return issues?.length
      ? [...new Set(issues.map((i) => i.message))].join("; ")
      : "Not a valid catalogue entry";
  }
}

/** An added asset that does not parse is named; otherwise the whole catalogue is. */
function catalogueIssues(
  document: ArtworkVocabularyDocumentV2,
  seed: readonly ArtworkAsset[],
): ReleaseIssue[] {
  const compiled = compileArtworkVocabulary(document);
  return withArtworkVocabulary(compiled, () => {
    const effective = effectiveArtworkAssets(seed, compiled);
    try {
      parseCatalogue(effective);
      return [];
    } catch {
      const added = new Set(
        (compiled.catalogue ?? compiled.assets).map((asset) => asset.id),
      );
      const named = effective.flatMap((asset) => {
        const problem = added.has(asset.id) ? artworkAssetProblem(asset) : null;
        return problem
          ? [
              error(
                "asset-invalid",
                `asset:${asset.id}`,
                `${asset.id}: ${problem}`,
              ),
            ]
          : [];
      });
      return named.length
        ? named
        : [
            error(
              "catalogue-invalid",
              "document",
              "The seed with these tags is not a valid catalogue",
            ),
          ];
    }
  });
}

function sizeIssues(document: ArtworkVocabularyDocumentV2): ReleaseIssue[] {
  const bytes = new TextEncoder().encode(JSON.stringify(document)).length;
  const limits: readonly [number, number][] = [
    [document.entries.length, 1000],
    [document.assetTags.length, MAX_CATALOGUE_RELEASE_ASSETS],
    [document.assets ? document.assets.length : 0, MAX_RELEASE_ASSETS],
    [
      document.catalogue ? document.catalogue.length : 0,
      MAX_CATALOGUE_RELEASE_ASSETS,
    ],
    [bytes, MAX_VOCABULARY_DOCUMENT_BYTES],
  ];
  return limits.some(([actual, max]) => actual > max)
    ? [error("too-large", "document", "The release is too large to publish")]
    : [];
}

/** Added assets need ids the seed does not use. */
function addedAssetIssues(
  seed: readonly ArtworkAsset[],
  assets: readonly ArtworkAsset[],
): ReleaseIssue[] {
  const ids = new Set(seed.map((asset) => asset.id));
  return assets
    .filter((asset) => ids.has(asset.id))
    .map((asset) =>
      error(
        "asset-exists",
        `asset:${asset.id}`,
        `"${asset.id}" is already in the bundled catalogue`,
      ),
    );
}

function factsOf(
  entries: readonly ArtworkVocabularyEntry[],
  bundled: ArtworkVocabularyDocument,
  words: readonly ArtworkWordRow[],
) {
  const facets = new Map<string, readonly string[]>();
  for (const e of [...bundled.entries, ...words, ...entries])
    facets.set(e.word, e.facets);
  return facets;
}

/**
 * The release a draft would publish, and everything wrong with it. Pure: the
 * Worker and the Admin preview call this same function, so what is previewed
 * is what is published. Reviewer names and times are never read.
 */
export async function buildArtworkRelease(input: {
  bundled: ArtworkVocabularyDocument;
  words: readonly ArtworkWordRow[];
  tags: readonly ArtworkTagRow[];
  seed: readonly ArtworkAsset[];
  /** Catalogue entries the release adds to the seed (#5923 delta). */
  assets?: readonly ArtworkAsset[];
  /** Complete catalogue shipped in the release (#5924). Mutually exclusive with `assets`. */
  catalogue?: readonly ArtworkAsset[];
  release: number;
}): Promise<BuiltArtworkRelease> {
  const { bundled, words, tags, seed, release } = input;
  const fullCatalogue =
    input.catalogue !== undefined ? sortById([...input.catalogue]) : undefined;
  const added = sortById([...(input.assets ?? [])]);
  const catalogue = fullCatalogue ?? [...seed, ...added];
  const draft: Draft = {
    entries: [],
    retired: new Set(),
    renamed: new Map(),
    issues: [],
  };
  buildEntries(bundled, words, draft);
  const present = new Set(draft.entries.map((e) => e.word));
  for (const word of present) draft.retired.delete(word);
  const facets = factsOf(draft.entries, bundled, words);
  const assetTags = buildTags(present, facets, tags, catalogue, draft);
  const retired = [...draft.retired].sort();
  const base = {
    kind: ARTWORK_VOCABULARY_KIND as typeof ARTWORK_VOCABULARY_KIND,
    schemaVersion: 2 as const,
    label: `admin-r${release}`,
    entries: draft.entries,
    retired,
    assetTags,
    ...(fullCatalogue !== undefined ? { catalogue: fullCatalogue } : {}),
    ...(added.length ? { assets: added } : {}),
  };
  const document: ArtworkVocabularyDocumentV2 = {
    ...base,
    fingerprint: await computeArtworkVocabularyFingerprint(base),
  };
  draft.issues.push(
    ...artworkVocabularyIssues(document, { baseline: bundled }).map(
      (i): ReleaseIssue => ({ ...i, severity: "error" }),
    ),
    ...ancestryInUse(draft, facets, artworkWordUsage(catalogue, tags)),
    ...(fullCatalogue === undefined ? addedAssetIssues(seed, added) : []),
    ...sizeIssues(document),
  );
  if (!draft.issues.some((i) => i.severity === "error"))
    draft.issues.push(...catalogueIssues(document, seed));
  return { document, issues: draft.issues };
}
