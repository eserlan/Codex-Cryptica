import type { StorageLike } from "#lib/utils/runtime-deps.js";
import { AdminConsoleError } from "./admin-console";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  artworkVocabularyIssues,
  withReleaseAssets,
  type ArtworkVocabulary,
  type ArtworkVocabularyFacet,
} from "@codex/adventure-artwork-engine/vocabulary";
import type {
  EnvironmentState,
  VocabularyDraft,
  VocabularyEntryView,
  VocabularyEnvironment,
  VocabularyWordRow,
} from "./artwork-vocabulary";

/** Plain wording for each facet (spec 2.9). */
export const FACET_LABELS: Readonly<Record<ArtworkVocabularyFacet, string>> = {
  setting: "Place",
  ancestry: "Ancestry (NPC)",
  "specific-role": "Specific role (NPC)",
  "generic-role": "General role (NPC)",
  gender: "Presentation (NPC)",
  age: "Age (NPC)",
  scene: "Scene",
  mood: "Mood",
  lighting: "Lighting",
  weather: "Weather",
  daypart: "Time of day",
  season: "Season",
  "creature-species": "Creature species",
  "creature-family": "Creature family",
  "creature-size": "Creature size",
  "creature-form": "Creature form",
  feature: "Visual feature (NPC)",
};

export const FACET_IDS = Object.keys(FACET_LABELS) as ArtworkVocabularyFacet[];

export const facetLabel = (facet: string) =>
  FACET_LABELS[facet as ArtworkVocabularyFacet] ?? facet;

export type TagField =
  | "primaryCues"
  | "settingCues"
  | "moodCues"
  | "timeCues"
  | "demographicCues"
  | "featureCues"
  | "excludes";

export const TAG_FIELDS: readonly {
  field: TagField;
  label: string;
  npcOnly?: boolean;
}[] = [
  { field: "primaryCues", label: "Main subject" },
  { field: "settingCues", label: "Place" },
  { field: "moodCues", label: "Mood" },
  { field: "timeCues", label: "Time and light" },
  { field: "demographicCues", label: "Presentation and age", npcOnly: true },
  { field: "featureCues", label: "Visual features", npcOnly: true },
  { field: "excludes", label: "Does not show" },
];

/**
 * The words a field may hold for an asset type, from the draft vocabulary.
 * The Worker still checks the whole catalogue; this keeps the pickers honest.
 */
export function wordsForField(
  vocabulary: ArtworkVocabulary,
  field: TagField,
  type: string,
): string[] {
  const { facets, sets } = vocabulary;
  const features = facets.feature;
  const noFeatures = (words: Iterable<string>) =>
    [...words].filter((word) => !features.has(word));
  const creatureWords =
    type === "monster" ? [...sets.creature] : ([] as string[]);
  switch (field) {
    case "featureCues":
      return type === "npc" ? [...features] : [];
    case "demographicCues":
      return type === "npc" ? [...sets.demographic] : [];
    case "settingCues":
      return [...facets.setting];
    case "moodCues":
      return [...facets.mood];
    case "timeCues":
      return [...sets.time];
    case "primaryCues":
      return type === "monster"
        ? creatureWords
        : noFeatures(
            [...sets.artwork].filter((word) => !sets.demographic.has(word)),
          );
    case "excludes":
      return noFeatures([...sets.artwork, ...creatureWords]);
  }
}

const REVIEWER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 .'-]{0,63}$/;
const REVIEWER_KEY = "codex-admin-reviewer-name";

/** The same shape the Worker accepts. A name is history, not a sign-in. */
export const isReviewerName = (value: string) =>
  REVIEWER_PATTERN.test(value.trim());

export function readReviewerName(storage: StorageLike | null): string {
  try {
    return storage?.getItem(REVIEWER_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Remembers a valid name on this device. Returns false when it was refused. */
export function saveReviewerName(
  storage: StorageLike | null,
  value: string,
): boolean {
  const name = value.trim();
  if (!isReviewerName(name)) return false;
  try {
    storage?.setItem(REVIEWER_KEY, name);
  } catch {
    // Private mode: the name still works for this session.
  }
  return true;
}

const WORD_SHAPE = /^[a-z]+(?:-[a-z]+)*$/;
const SYNONYM_SHAPE = /^[a-z]+(?:[ -][a-z]+)*$/;

/** The shape a vocabulary word needs: lower-case letters and hyphens. */
export const isVocabularyWordShape = (word: string) =>
  WORD_SHAPE.test(word) && word.length >= 2 && word.length <= 32;

export interface CheckedIssue {
  code: string;
  message: string;
}

/**
 * Problems a new word or a new synonym list would cause, found with the shared
 * engine validator against the current draft. Only findings the edit adds are
 * returned, so an unrelated draft problem never blocks an add.
 */
export function wordEditIssues(
  draft: Pick<VocabularyDraft, "document" | "issues">,
  edit: {
    word: string;
    facets: readonly ArtworkVocabularyFacet[];
    synonyms: readonly string[];
  },
): CheckedIssue[] {
  const found: CheckedIssue[] = [];
  if (!isVocabularyWordShape(edit.word))
    found.push({
      code: "word-shape",
      message: `"${edit.word}": use letters and hyphens only`,
    });
  if (edit.synonyms.length > 24)
    found.push({ code: "synonym-shape", message: "Use at most 24 synonyms" });
  for (const synonym of edit.synonyms)
    if (
      !SYNONYM_SHAPE.test(synonym) ||
      synonym.length < 2 ||
      synonym.length > 40
    )
      found.push({
        code: "synonym-shape",
        message: `"${synonym}": use letters, spaces and hyphens only`,
      });
  if (found.length) return found;
  const entries = draft.document.entries.filter((e) => e.word !== edit.word);
  const trial = {
    ...draft.document,
    entries: [
      ...entries,
      {
        word: edit.word,
        facets: [...edit.facets],
        synonyms: [...edit.synonyms],
      },
    ],
  };
  const existing = new Set(
    draft.issues.map((i) => `${i.code}|${i.target}|${i.message}`),
  );
  return artworkVocabularyIssues(trial, {
    baseline: BUNDLED_ARTWORK_VOCABULARY,
  })
    .filter((i) => !existing.has(`${i.code}|${i.target}|${i.message}`))
    .map(({ code, message }) => ({ code, message }));
}

const allWords = (vocabulary: ArtworkVocabulary) =>
  new Set(Object.values(vocabulary.facets).flatMap((words) => [...words]));

export interface ReleaseChanges {
  added: string[];
  /** Old word to new word: gone as a word, now a synonym of another. */
  renamed: { from: string; to: string }[];
  retired: string[];
  /** Asset ids whose tags differ. */
  retagged: string[];
  /** Artwork the release adds to the catalogue that the other did not. */
  newArtwork: string[];
  /** Artwork the other release had that this one no longer does. */
  removedArtwork: string[];
  /** Artwork whose alt, genres, crop or variants changed. */
  editedArtwork: string[];
  /** Artwork newly marked withdrawn in this release. */
  withdrawnArtwork: string[];
  /** Artwork reinstated in this release. */
  reinstatedArtwork: string[];
}

const ALL_TAG_FIELDS: readonly TagField[] = [
  "primaryCues",
  "settingCues",
  "moodCues",
  "timeCues",
  "demographicCues",
  "featureCues",
  "excludes",
];

function normalizeTagSnapshot(
  asset: ArtworkAsset,
  override?: Partial<Record<TagField, readonly string[]>>,
): Record<TagField, readonly string[]> {
  const out = {} as Record<TagField, readonly string[]>;
  for (const field of ALL_TAG_FIELDS) {
    const picked = override ? override[field] : undefined;
    out[field] = picked !== undefined ? picked : (asset[field] ?? []);
  }
  return out;
}

function catalogueMetadataChanged(
  before: ArtworkAsset,
  after: ArtworkAsset,
): boolean {
  return (
    before.alt !== after.alt ||
    JSON.stringify(before.genres) !== JSON.stringify(after.genres) ||
    JSON.stringify(before.crop ?? null) !==
      JSON.stringify(after.crop ?? null) ||
    JSON.stringify(before.variants) !== JSON.stringify(after.variants)
  );
}

type CatalogueDiff = Pick<
  ReleaseChanges,
  | "retagged"
  | "newArtwork"
  | "removedArtwork"
  | "editedArtwork"
  | "withdrawnArtwork"
  | "reinstatedArtwork"
>;

function describeLegacyDeltaDiff(
  from: ArtworkVocabulary,
  to: ArtworkVocabulary,
): CatalogueDiff {
  const tagKeys = new Set([...from.assetTags.keys(), ...to.assetTags.keys()]);
  const fromArtwork = new Set(from.assets.map((asset) => asset.id));
  const toArtwork = new Set(to.assets.map((asset) => asset.id));
  return {
    retagged: [...tagKeys]
      .filter(
        (key) =>
          JSON.stringify(from.assetTags.get(key)) !==
          JSON.stringify(to.assetTags.get(key)),
      )
      .map((key) => key.split("@")[0])
      .sort(),
    newArtwork: [...toArtwork].filter((id) => !fromArtwork.has(id)).sort(),
    removedArtwork: [...fromArtwork].filter((id) => !toArtwork.has(id)).sort(),
    editedArtwork: [],
    withdrawnArtwork: [],
    reinstatedArtwork: [],
  };
}

function recordAssetPairDiff(
  before: ArtworkAsset,
  after: ArtworkAsset,
  from: ArtworkVocabulary,
  to: ArtworkVocabulary,
  acc: Pick<
    CatalogueDiff,
    "retagged" | "editedArtwork" | "withdrawnArtwork" | "reinstatedArtwork"
  >,
) {
  const beforeTags = normalizeTagSnapshot(
    before,
    from.assetTags.get(`${before.id}@${before.version}`),
  );
  const afterTags = normalizeTagSnapshot(
    after,
    to.assetTags.get(`${after.id}@${after.version}`),
  );
  if (JSON.stringify(beforeTags) !== JSON.stringify(afterTags)) {
    acc.retagged.push(after.id);
  }
  if (!before.withdrawn && after.withdrawn) acc.withdrawnArtwork.push(after.id);
  else if (before.withdrawn && !after.withdrawn) {
    acc.reinstatedArtwork.push(after.id);
  }
  if (catalogueMetadataChanged(before, after)) acc.editedArtwork.push(after.id);
}

function describeFullCatalogueDiff(
  from: ArtworkVocabulary,
  to: ArtworkVocabulary,
  seed: readonly ArtworkAsset[],
): CatalogueDiff {
  const fromMap = new Map(
    (from.catalogue ?? withReleaseAssets(seed, from)).map((a) => [a.id, a]),
  );
  const toMap = new Map(
    (to.catalogue ?? withReleaseAssets(seed, to)).map((a) => [a.id, a]),
  );
  const acc = {
    retagged: [] as string[],
    editedArtwork: [] as string[],
    withdrawnArtwork: [] as string[],
    reinstatedArtwork: [] as string[],
  };
  for (const [id, after] of toMap) {
    const before = fromMap.get(id);
    if (before) recordAssetPairDiff(before, after, from, to, acc);
  }
  return {
    retagged: acc.retagged.sort(),
    newArtwork: [...toMap.keys()].filter((id) => !fromMap.has(id)).sort(),
    removedArtwork: [...fromMap.keys()].filter((id) => !toMap.has(id)).sort(),
    editedArtwork: acc.editedArtwork.sort(),
    withdrawnArtwork: acc.withdrawnArtwork.sort(),
    reinstatedArtwork: acc.reinstatedArtwork.sort(),
  };
}

function describeCatalogueDiff(
  from: ArtworkVocabulary,
  to: ArtworkVocabulary,
  seed: readonly ArtworkAsset[],
): CatalogueDiff {
  return from.catalogue === null && to.catalogue === null
    ? describeLegacyDeltaDiff(from, to)
    : describeFullCatalogueDiff(from, to, seed);
}

export interface DraftAssetFilterState {
  query: string;
  type: string;
  genre: string;
  source: "" | "seed" | "studio";
  status: "" | "active" | "withdrawn";
}

export function matchesDraftAssetFilter(
  row: { assetId: string; source?: "seed" | "studio"; asset: ArtworkAsset },
  filter: DraftAssetFilterState,
): boolean {
  const q = filter.query.trim().toLowerCase();
  if (
    q &&
    !row.assetId.toLowerCase().includes(q) &&
    !row.asset.alt.toLowerCase().includes(q)
  ) {
    return false;
  }
  if (filter.type && row.asset.type !== filter.type) return false;
  if (filter.genre && !row.asset.genres.includes(filter.genre as never))
    return false;
  if (filter.source && (row.source ?? "studio") !== filter.source) return false;
  if (filter.status === "active") return !row.asset.withdrawn;
  if (filter.status === "withdrawn") return Boolean(row.asset.withdrawn);
  return true;
}

function inUnitInterval(raw: string): number | null {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

export function parseFocalCrop(
  rawX: string | number | null | undefined,
  rawY: string | number | null | undefined,
): { crop?: { x: number; y: number }; error?: string } {
  const xText = String(rawX ?? "").trim();
  const yText = String(rawY ?? "").trim();
  if (!xText && !yText) return {};
  const x = xText ? inUnitInterval(xText) : null;
  const y = yText ? inUnitInterval(yText) : null;
  if (x === null || y === null) {
    return {
      error: "Focal crop coordinates must both be numbers between 0 and 1.",
    };
  }
  return { crop: { x, y } };
}

/** What changes between two vocabularies, in words and catalogue assets a reviewer can scan. */
export function describeReleaseChanges(
  from: ArtworkVocabulary,
  to: ArtworkVocabulary,
  seed: readonly ArtworkAsset[] = [],
): ReleaseChanges {
  const before = allWords(from);
  const after = allWords(to);
  const target = (word: string) =>
    to.artworkSynonyms.get(word) ?? to.creatureAliases.get(word);
  const gone = [...before].filter((word) => !after.has(word));
  const renamed = gone.flatMap((word) => {
    const next = target(word);
    return next ? [{ from: word, to: next }] : [];
  });
  const renamedFrom = new Set(renamed.map((r) => r.from));
  const renamedTo = new Set(renamed.map((r) => r.to));
  return {
    added: [...after].filter((w) => !before.has(w) && !renamedTo.has(w)).sort(),
    renamed,
    retired: gone.filter((word) => !renamedFrom.has(word)).sort(),
    ...describeCatalogueDiff(from, to, seed),
  };
}

/** The tag field a word of this kind goes into, and the asset types that carry it. */
export function tagTargetFor(facets: readonly ArtworkVocabularyFacet[]): {
  field: TagField;
  types: readonly string[];
} {
  const has = (...wanted: ArtworkVocabularyFacet[]) =>
    facets.some((facet) => wanted.includes(facet));
  if (has("feature")) return { field: "featureCues", types: ["npc"] };
  if (has("gender", "age")) return { field: "demographicCues", types: ["npc"] };
  if (has("ancestry", "specific-role", "generic-role"))
    return { field: "primaryCues", types: ["npc"] };
  if (
    has("creature-species", "creature-family", "creature-size", "creature-form")
  )
    return { field: "primaryCues", types: ["monster"] };
  const everything = ["location", "npc", "scene", "atmosphere", "monster"];
  if (has("setting")) return { field: "settingCues", types: everything };
  if (has("mood")) return { field: "moodCues", types: everything };
  if (has("lighting", "weather", "daypart", "season"))
    return { field: "timeCues", types: everything };
  return { field: "primaryCues", types: everything };
}

/** The asset types and genres in a catalogue, sorted, for the filter lists. */
export function assetTypesAndGenres(
  assets: readonly { type: string; genres: readonly string[] }[],
) {
  return {
    types: [...new Set(assets.map((a) => a.type))].sort(),
    genres: [...new Set(assets.flatMap((a) => a.genres))].sort(),
  };
}

const BASE_FIELDS: readonly TagField[] = [
  "primaryCues",
  "settingCues",
  "moodCues",
  "timeCues",
  "excludes",
];

/** Every tag field of an asset with `word` added to `field`, ready to save. */
export function tagsWithWord(
  asset: { type: string } & Partial<Record<TagField, readonly string[]>>,
  override: Partial<Record<TagField, string[]>> | undefined,
  field: TagField,
  word: string,
): Partial<Record<TagField, string[]>> {
  const fields: TagField[] = [
    ...BASE_FIELDS,
    ...(asset.type === "npc"
      ? (["demographicCues", "featureCues"] as const)
      : []),
  ];
  return Object.fromEntries(
    fields.map((name) => {
      const current = [...(override?.[name] ?? asset[name] ?? [])];
      return [
        name,
        name === field && !current.includes(word)
          ? [...current, word]
          : current,
      ];
    }),
  );
}

/** One line of the words table: a live entry, or a retired or renamed word. */
export interface WordLine {
  entry: VocabularyEntryView;
  status: "active" | "retired" | "renamed";
  row?: VocabularyWordRow;
}

export function wordStatusText(line: WordLine): string {
  if (line.status === "active") return "Active";
  if (line.status === "retired") return "Retired";
  return `Renamed to ${line.row?.renamedTo ?? "another word"}`;
}

export type ReleaseAction =
  | { kind: "publish" }
  | { kind: "promote"; release: number }
  | {
      kind: "rollback";
      environment: VocabularyEnvironment;
      release: number | "bundled";
    };

export const environmentName = (environment: VocabularyEnvironment) =>
  environment === "prod" ? "production" : "staging";

const PICKUP =
  "Browsers pick it up within 5 minutes of their next load. Returning browsers see it on their second load.";

/** What the confirmation asks: names the environment, the release and the timing. */
export function confirmationText(
  action: ReleaseAction,
  nextRelease: number,
): string {
  if (action.kind === "publish")
    return `Publish release ${nextRelease} to staging? ${PICKUP}`;
  if (action.kind === "promote")
    return `Promote release ${action.release} to production? It has been live on staging. ${PICKUP}`;
  const where = environmentName(action.environment);
  return action.release === "bundled"
    ? `Roll back ${where} to the built-in vocabulary? ${PICKUP}`
    : `Roll back ${where} to release ${action.release}? ${PICKUP}`;
}

/** The release numbers an environment has served, newest first. */
export function releasesLiveIn(
  draft: Pick<VocabularyDraft, "events" | "liveReleases">,
  environment: VocabularyEnvironment,
): number[] {
  const all = draft.liveReleases?.[environment];
  if (all) return [...new Set(all)].sort((a, b) => b - a);
  return [
    ...new Set(
      draft.events
        .filter((e) => e.environment === environment && e.release !== null)
        .map((e) => e.release as number),
    ),
  ].sort((a, b) => b - a);
}

export function environmentState(
  draft: Pick<VocabularyDraft, "environments">,
  environment: VocabularyEnvironment,
): EnvironmentState {
  return (
    draft.environments.find((e) => e.environment === environment) ?? {
      environment,
      fingerprint: null,
      release: null,
      bundled: true,
      recent: [],
      healthy: true,
    }
  );
}

/**
 * True when the draft holds changes not yet served by production.
 * When production still uses the built-in vocabulary (`fingerprint === null`),
 * an untouched draft with no edits counts as up to date.
 */
export function hasUnpublishedDraftChanges(
  draft: Pick<
    VocabularyDraft,
    | "draftRevision"
    | "fingerprint"
    | "environments"
    | "words"
    | "tags"
    | "assets"
    | "seedImported"
  > | null,
): boolean {
  if (!draft) return false;
  const prod = environmentState(draft, "prod");
  if (prod.fingerprint !== null) return prod.fingerprint !== draft.fingerprint;
  return (
    draft.draftRevision > 0 ||
    draft.words.length > 0 ||
    draft.tags.length > 0 ||
    (draft.assets?.length ?? 0) > 0 ||
    Boolean(draft.seedImported)
  );
}

/** The number the draft would publish as: its own if already released, else the next. */
export function nextReleaseNumber(
  draft: Pick<VocabularyDraft, "releases" | "fingerprint">,
): number {
  return (
    draft.releases.find((r) => r.fingerprint === draft.fingerprint)?.release ??
    Math.max(0, ...draft.releases.map((r) => r.release)) + 1
  );
}

/** What to tell the reviewer after an action went through. */
export function resultNotice(
  action: ReleaseAction,
  result: {
    release: number | null;
    unchanged?: boolean;
    auditFailed?: boolean;
    historyFailed?: boolean;
  },
): string {
  const where = environmentName(
    action.kind === "publish"
      ? "staging"
      : action.kind === "promote"
        ? "prod"
        : action.environment,
  );
  const notice = result.unchanged
    ? `Nothing changed: ${where} already serves this.`
    : `Done: ${where} now serves ${result.release === null ? "the built-in vocabulary" : `release ${result.release}`}.`;
  return result.auditFailed || result.historyFailed
    ? `${notice} The change went live, but the history entry could not be saved.`
    : notice;
}

/** A readable message and the Worker's issue list for a failed request. */
export function failureOf(
  cause: unknown,
  fallback: string,
): { message: string; issues: string[] } {
  if (!(cause instanceof AdminConsoleError))
    return { message: fallback, issues: [] };
  return {
    message: cause.message,
    issues: (cause.details?.issues ?? [])
      .map((issue) => issue.message)
      .filter((message) => message !== cause.message),
  };
}

/** Synonyms typed as a comma-separated list. */
export const parseSynonyms = (text: string): string[] =>
  text
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
