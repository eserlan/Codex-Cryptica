import type { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type { ArtworkVocabularyFacet } from "@codex/adventure-artwork-engine/vocabulary";

type ArtworkAsset = (typeof seedArtwork)[number];

/**
 * D1 storage for the editable vocabulary draft, releases and history (#5884,
 * migration 0008). Every write is one `batch`, which D1 runs as a single
 * transaction, so a failing statement leaves nothing half-written.
 *
 * Row writes are guarded by the revision the reviewer saw. The first statement
 * of an edit changes 0 rows when the revision is stale, and every following
 * statement is written `WHERE changes() > 0`, so a lost race writes nothing.
 */

export interface BoundStatement {
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface VocabularyDb {
  prepare(query: string): { bind(...values: unknown[]): BoundStatement };
  batch(statements: BoundStatement[]): Promise<unknown[]>;
}

/** The Worker's D1 binding as a vocabulary database, or null when absent. */
export function vocabularyDb(binding: unknown): VocabularyDb | null {
  const db = binding as Partial<VocabularyDb> | undefined;
  return db &&
    typeof db.batch === "function" &&
    typeof db.prepare === "function"
    ? (db as VocabularyDb)
    : null;
}

export interface WordRecord {
  word: string;
  facets: ArtworkVocabularyFacet[];
  synonyms: string[];
  status: "active" | "retired" | "renamed";
  renamedTo: string | null;
  keepOldAsSynonym: boolean;
  origin: "bundled" | "admin";
  seq: number;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

export interface TagFields {
  primaryCues: string[];
  settingCues: string[];
  moodCues: string[];
  timeCues: string[];
  demographicCues?: string[];
  featureCues?: string[];
  excludes: string[];
}
export interface TagRecord {
  assetId: string;
  version: number;
  tags: TagFields;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

export type AssetSource = "seed" | "studio";

/** A catalogue entry in the draft (seed or studio, migration 0009/0010). */
export interface AssetRecord {
  assetId: string;
  version: number;
  asset: ArtworkAsset;
  source: AssetSource;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

export interface ReleaseRecord {
  release: number;
  fingerprint: string;
  matcherVersion: number;
  wordCount: number;
  overrideCount: number;
  createdAt: string;
  createdBy: string;
}
export type VocabularyEnvironment = "staging" | "prod";
export interface EventRecord {
  id: number;
  environment: VocabularyEnvironment;
  action: "publish" | "rollback";
  release: number | null;
  replacedFingerprint: string | null;
  at: string;
  by: string;
}
export interface ChangeRecord {
  id: number;
  targetKind: "word" | "asset";
  targetId: string;
  action: string;
  before: unknown;
  after: unknown;
  at: string;
  by: string;
}

interface WordRow {
  word: string;
  facets: string;
  synonyms: string;
  status: WordRecord["status"];
  renamed_to: string | null;
  keep_old_as_synonym: number;
  origin: WordRecord["origin"];
  seq: number;
  revision: number;
  updated_at: string;
  updated_by: string;
}
interface TagRow {
  asset_id: string;
  asset_version: number;
  tags: string;
  revision: number;
  updated_at: string;
  updated_by: string;
}

interface AssetRow {
  asset_id: string;
  asset_version: number;
  asset: string;
  source?: AssetSource | null;
  revision: number;
  updated_at: string;
  updated_by: string;
}

const parseJson = <T>(text: string | null, fallback: T): T => {
  try {
    return text === null ? fallback : (JSON.parse(text) as T);
  } catch {
    return fallback;
  }
};

const toWord = (row: WordRow): WordRecord => ({
  word: row.word,
  facets: parseJson(row.facets, []),
  synonyms: parseJson(row.synonyms, []),
  status: row.status,
  renamedTo: row.renamed_to,
  keepOldAsSynonym: row.keep_old_as_synonym !== 0,
  origin: row.origin,
  seq: row.seq,
  revision: row.revision,
  updatedAt: row.updated_at,
  updatedBy: row.updated_by,
});

const toTag = (row: TagRow): TagRecord => ({
  assetId: row.asset_id,
  version: row.asset_version,
  tags: parseJson(row.tags, {
    primaryCues: [],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    excludes: [],
  }),
  revision: row.revision,
  updatedAt: row.updated_at,
  updatedBy: row.updated_by,
});

/** A row whose JSON no longer parses is left out rather than breaking the draft. */
const toAsset = (row: AssetRow): AssetRecord | null => {
  const asset = parseJson<ArtworkAsset | null>(row.asset, null);
  return asset
    ? {
        assetId: row.asset_id,
        version: row.asset_version,
        asset,
        source: row.source === "seed" ? "seed" : "studio",
        revision: row.revision,
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
      }
    : null;
};

export interface DraftRows {
  words: WordRecord[];
  tags: TagRecord[];
  assets: AssetRecord[];
  draftRevision: number;
  seedImported: boolean;
}

export async function readDraftRows(db: VocabularyDb): Promise<DraftRows> {
  const [words, tags, assets, meta] = await Promise.all([
    db
      .prepare("SELECT * FROM artwork_vocabulary_words ORDER BY seq, word")
      .bind()
      .all<WordRow>(),
    db
      .prepare(
        "SELECT * FROM artwork_asset_tags ORDER BY asset_id, asset_version",
      )
      .bind()
      .all<TagRow>(),
    db
      .prepare("SELECT * FROM artwork_catalogue_assets ORDER BY asset_id")
      .bind()
      .all<AssetRow>(),
    db
      .prepare(
        "SELECT key, value FROM artwork_vocabulary_meta WHERE key IN ('draft_revision', 'seed_imported')",
      )
      .bind()
      .all<{ key: string; value: number }>(),
  ]);
  const metaMap = new Map(meta.results.map((row) => [row.key, row.value]));
  return {
    words: words.results.map(toWord),
    tags: tags.results.map(toTag),
    assets: assets.results
      .map(toAsset)
      .filter((row): row is AssetRecord => row !== null),
    draftRevision: metaMap.get("draft_revision") ?? 0,
    seedImported: metaMap.get("seed_imported") === 1,
  };
}

/** The change a word edit makes: a new row, a revision-guarded update, or a delete. */
export interface WordWrite {
  previous: WordRecord | undefined;
  next: WordRecord | null;
  action: "add" | "update" | "rename" | "retire" | "reinstate" | "reset";
  /** Marks this candidate word as added in the same batch (#5889). */
  candidate?: string;
  /** Draft revision the whole-draft validation ran against. */
  draftRevision: number;
}
export interface TagWrite {
  previous: TagRecord | undefined;
  assetId: string;
  version: number;
  next: TagFields | null;
  /** Draft revision the whole-draft validation ran against. */
  draftRevision: number;
}

const jsonOrNull = (value: unknown) =>
  value === undefined || value === null ? null : JSON.stringify(value);

function wordSnapshot(record: WordRecord | undefined | null) {
  return record
    ? {
        facets: record.facets,
        synonyms: record.synonyms,
        status: record.status,
        renamedTo: record.renamedTo,
        keepOldAsSynonym: record.keepOldAsSynonym,
        origin: record.origin,
      }
    : null;
}

function wordStatement(
  db: VocabularyDb,
  { previous, next, draftRevision }: WordWrite,
  word: string,
  reviewer: string,
  at: string,
): BoundStatement {
  if (!next)
    return db
      .prepare(
        "DELETE FROM artwork_vocabulary_words WHERE word = ? AND revision = ? AND (SELECT value FROM artwork_vocabulary_meta WHERE key = 'draft_revision') = ?",
      )
      .bind(word, previous?.revision ?? -1, draftRevision);
  const values = [
    JSON.stringify(next.facets),
    JSON.stringify(next.synonyms),
    next.status,
    next.renamedTo,
    next.keepOldAsSynonym ? 1 : 0,
  ];
  if (!previous)
    return db
      .prepare(
        `INSERT INTO artwork_vocabulary_words
 (word, facets, synonyms, status, renamed_to, keep_old_as_synonym, origin, seq, revision, updated_at, updated_by)
 SELECT ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT MAX(seq) FROM artwork_vocabulary_words), 0) + 1, 1, ?, ?
 WHERE (SELECT value FROM artwork_vocabulary_meta WHERE key = 'draft_revision') = ?
 ON CONFLICT(word) DO NOTHING`,
      )
      .bind(word, ...values, next.origin, at, reviewer, draftRevision);
  return db
    .prepare(
      `UPDATE artwork_vocabulary_words
 SET facets = ?, synonyms = ?, status = ?, renamed_to = ?, keep_old_as_synonym = ?,
 revision = revision + 1, updated_at = ?, updated_by = ?
 WHERE word = ? AND revision = ? AND (SELECT value FROM artwork_vocabulary_meta WHERE key = 'draft_revision') = ?`,
    )
    .bind(...values, at, reviewer, word, previous.revision, draftRevision);
}

function tagStatement(
  db: VocabularyDb,
  { previous, assetId, version, next, draftRevision }: TagWrite,
  reviewer: string,
  at: string,
): BoundStatement {
  if (!next)
    return db
      .prepare(
        "DELETE FROM artwork_asset_tags WHERE asset_id = ? AND asset_version = ? AND revision = ? AND (SELECT value FROM artwork_vocabulary_meta WHERE key = 'draft_revision') = ?",
      )
      .bind(assetId, version, previous?.revision ?? -1, draftRevision);
  if (!previous)
    return db
      .prepare(
        `INSERT INTO artwork_asset_tags (asset_id, asset_version, tags, revision, updated_at, updated_by)
 SELECT ?, ?, ?, 1, ?, ?
 WHERE (SELECT value FROM artwork_vocabulary_meta WHERE key = 'draft_revision') = ?
 ON CONFLICT(asset_id, asset_version) DO NOTHING`,
      )
      .bind(
        assetId,
        version,
        JSON.stringify(next),
        at,
        reviewer,
        draftRevision,
      );
  return db
    .prepare(
      `UPDATE artwork_asset_tags SET tags = ?, revision = revision + 1, updated_at = ?, updated_by = ?
 WHERE asset_id = ? AND asset_version = ? AND revision = ? AND (SELECT value FROM artwork_vocabulary_meta WHERE key = 'draft_revision') = ?`,
    )
    .bind(
      JSON.stringify(next),
      at,
      reviewer,
      assetId,
      version,
      previous.revision,
      draftRevision,
    );
}

/** Adds, updates, or removes one catalogue entry with optimistic revision locking. */
export interface AssetWrite {
  previous: AssetRecord | undefined;
  assetId: string;
  next: ArtworkAsset | null;
  source?: AssetSource;
  action?: "add" | "update" | "retire" | "reinstate" | "reset";
  /** Draft revision the whole-draft validation ran against. */
  draftRevision: number;
}

const DRAFT_GUARD =
  "(SELECT value FROM artwork_vocabulary_meta WHERE key = 'draft_revision') = ?";

function assetStatement(
  db: VocabularyDb,
  { previous, assetId, next, source, draftRevision }: AssetWrite,
  reviewer: string,
  at: string,
): BoundStatement {
  if (!next)
    return db
      .prepare(
        `DELETE FROM artwork_catalogue_assets WHERE asset_id = ? AND revision = ? AND ${DRAFT_GUARD}`,
      )
      .bind(assetId, previous?.revision ?? -1, draftRevision);
  if (previous)
    return db
      .prepare(
        `UPDATE artwork_catalogue_assets
 SET asset_version = ?, asset = ?, revision = revision + 1, updated_at = ?, updated_by = ?
 WHERE asset_id = ? AND revision = ? AND ${DRAFT_GUARD}`,
      )
      .bind(
        next.version,
        JSON.stringify(next),
        at,
        reviewer,
        assetId,
        previous.revision,
        draftRevision,
      );
  return db
    .prepare(
      `INSERT INTO artwork_catalogue_assets (asset_id, asset_version, asset, source, revision, updated_at, updated_by)
 SELECT ?, ?, ?, ?, 1, ?, ?
 WHERE ${DRAFT_GUARD}
 ON CONFLICT(asset_id) DO NOTHING`,
    )
    .bind(
      assetId,
      next.version,
      JSON.stringify(next),
      source ?? "studio",
      at,
      reviewer,
      draftRevision,
    );
}

/** Statements that follow the guarded row write and only apply when it did. */
function followUps(
  db: VocabularyDb,
  change: {
    kind: "word" | "asset";
    id: string;
    action: string;
    before: unknown;
    after: unknown;
  },
  reviewer: string,
  at: string,
  candidate?: string,
): BoundStatement[] {
  const statements = [
    db
      .prepare(
        `INSERT INTO artwork_vocabulary_changes (target_kind, target_id, action, before, after, at, by)
 SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0`,
      )
      .bind(
        change.kind,
        change.id,
        change.action,
        jsonOrNull(change.before),
        jsonOrNull(change.after),
        at,
        reviewer,
      ),
    db
      .prepare(
        `UPDATE artwork_vocabulary_meta SET value = value + 1
 WHERE key = 'draft_revision' AND changes() > 0`,
      )
      .bind(),
  ];
  if (candidate)
    statements.push(
      db
        .prepare(
          `INSERT INTO artwork_candidate_word_decisions (word, decision, decided_at)
 SELECT ?, 'added', ? WHERE changes() > 0
 ON CONFLICT(word) DO UPDATE SET decision = excluded.decision, decided_at = excluded.decided_at`,
        )
        .bind(candidate, at),
    );
  return statements;
}

const changesOf = (result: unknown): number =>
  (result as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0;

/**
 * Runs the batch. Returns false when the revision guard matched nothing (the
 * row changed under the reviewer); throws when D1 fails, in which case nothing
 * was written.
 */
async function guardedBatch(
  db: VocabularyDb,
  statements: BoundStatement[],
): Promise<boolean> {
  const results = await db.batch(statements);
  return changesOf(results[0]) > 0;
}

export function writeWord(
  db: VocabularyDb,
  write: WordWrite,
  reviewer: string,
  at: string,
): Promise<boolean> {
  const word = (write.next ?? write.previous)!.word;
  return guardedBatch(db, [
    wordStatement(db, write, word, reviewer, at),
    ...followUps(
      db,
      {
        kind: "word",
        id: word,
        action: write.action,
        before: wordSnapshot(write.previous),
        after: wordSnapshot(write.next),
      },
      reviewer,
      at,
      write.candidate,
    ),
  ]);
}

export function writeTags(
  db: VocabularyDb,
  write: TagWrite,
  reviewer: string,
  at: string,
): Promise<boolean> {
  return guardedBatch(db, [
    tagStatement(db, write, reviewer, at),
    ...followUps(
      db,
      {
        kind: "asset",
        id: `${write.assetId}@${write.version}`,
        action: write.next ? "retag" : "reset",
        before: write.previous?.tags ?? null,
        after: write.next,
      },
      reviewer,
      at,
    ),
  ]);
}

export function writeAsset(
  db: VocabularyDb,
  write: AssetWrite,
  reviewer: string,
  at: string,
): Promise<boolean> {
  const action =
    write.action ??
    (write.next ? (write.previous ? "update" : "add") : "reset");
  const statements = [
    assetStatement(db, write, reviewer, at),
    ...followUps(
      db,
      {
        kind: "asset",
        id: write.assetId,
        action,
        before: write.previous?.asset ?? null,
        after: write.next,
      },
      reviewer,
      at,
    ),
  ];
  // Run after followUps so an asset with no tag overrides does not reset changes() to 0.
  if (!write.next) {
    statements.push(
      db
        .prepare(
          "DELETE FROM artwork_asset_tags WHERE asset_id = ? AND changes() > 0",
        )
        .bind(write.assetId),
    );
  }
  return guardedBatch(db, statements);
}

interface ReleaseRow {
  release: number;
  fingerprint: string;
  matcher_version: number;
  word_count: number;
  override_count: number;
  created_at: string;
  created_by: string;
}
const toRelease = (row: ReleaseRow): ReleaseRecord => ({
  release: row.release,
  fingerprint: row.fingerprint,
  matcherVersion: row.matcher_version,
  wordCount: row.word_count,
  overrideCount: row.override_count,
  createdAt: row.created_at,
  createdBy: row.created_by,
});

export async function releaseByFingerprint(
  db: VocabularyDb,
  fingerprint: string,
): Promise<ReleaseRecord | undefined> {
  const { results } = await db
    .prepare("SELECT * FROM artwork_vocabulary_releases WHERE fingerprint = ?")
    .bind(fingerprint)
    .all<ReleaseRow>();
  return results[0] ? toRelease(results[0]) : undefined;
}

export async function releaseByNumber(
  db: VocabularyDb,
  release: number,
): Promise<ReleaseRecord | undefined> {
  const { results } = await db
    .prepare("SELECT * FROM artwork_vocabulary_releases WHERE release = ?")
    .bind(release)
    .all<ReleaseRow>();
  return results[0] ? toRelease(results[0]) : undefined;
}

export async function nextReleaseNumber(db: VocabularyDb): Promise<number> {
  const { results } = await db
    .prepare(
      "SELECT COALESCE(MAX(release), 0) + 1 AS next FROM artwork_vocabulary_releases",
    )
    .bind()
    .all<{ next: number }>();
  return results[0]?.next ?? 1;
}

/**
 * Records a release under an explicit number. A fingerprint that already has a
 * number keeps it, so identical content never gets a second release.
 */
export async function insertRelease(
  db: VocabularyDb,
  input: Omit<ReleaseRecord, "createdAt" | "createdBy">,
  reviewer: string,
  at: string,
): Promise<ReleaseRecord> {
  await db
    .prepare(
      `INSERT INTO artwork_vocabulary_releases
 (release, fingerprint, matcher_version, word_count, override_count, created_at, created_by)
 VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(fingerprint) DO NOTHING`,
    )
    .bind(
      input.release,
      input.fingerprint,
      input.matcherVersion,
      input.wordCount,
      input.overrideCount,
      at,
      reviewer,
    )
    .run();
  const stored = await releaseByFingerprint(db, input.fingerprint);
  if (!stored) throw new Error("Release number taken");
  return stored;
}

export async function insertEvent(
  db: VocabularyDb,
  event: Omit<EventRecord, "id" | "at" | "by">,
  reviewer: string,
  at: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO artwork_vocabulary_events (environment, action, release, replaced_fingerprint, at, by)
 VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      event.environment,
      event.action,
      event.release,
      event.replacedFingerprint,
      at,
      reviewer,
    )
    .run();
}

/** Whether a release has been live in an environment (published or rolled back to). */
export async function wasLiveIn(
  db: VocabularyDb,
  environment: VocabularyEnvironment,
  release: number,
): Promise<boolean> {
  const { results } = await db
    .prepare(
      "SELECT id FROM artwork_vocabulary_events WHERE environment = ? AND release = ? LIMIT 1",
    )
    .bind(environment, release)
    .all<{ id: number }>();
  return results.length > 0;
}

export async function listHistory(db: VocabularyDb) {
  const [releases, events, changes, live] = await Promise.all([
    db
      .prepare(
        "SELECT * FROM artwork_vocabulary_releases ORDER BY release DESC LIMIT 50",
      )
      .bind()
      .all<ReleaseRow>(),
    db
      .prepare(
        "SELECT * FROM artwork_vocabulary_events ORDER BY id DESC LIMIT 50",
      )
      .bind()
      .all<{
        id: number;
        environment: VocabularyEnvironment;
        action: "publish" | "rollback";
        release: number | null;
        replaced_fingerprint: string | null;
        at: string;
        by: string;
      }>(),
    db
      .prepare(
        "SELECT * FROM artwork_vocabulary_changes ORDER BY id DESC LIMIT 100",
      )
      .bind()
      .all<{
        id: number;
        target_kind: "word" | "asset";
        target_id: string;
        action: string;
        before: string | null;
        after: string | null;
        at: string;
        by: string;
      }>(),
    // Every release an environment has served, not capped like the event list,
    // so an old release can still be chosen for rollback or promotion.
    db
      .prepare(
        `SELECT DISTINCT environment, release FROM artwork_vocabulary_events
 WHERE release IS NOT NULL ORDER BY release DESC`,
      )
      .bind()
      .all<{ environment: VocabularyEnvironment; release: number }>(),
  ]);
  const liveReleases: Record<VocabularyEnvironment, number[]> = {
    staging: [],
    prod: [],
  };
  for (const row of live.results)
    liveReleases[row.environment]?.push(row.release);
  return {
    liveReleases,
    releases: releases.results.map(toRelease),
    events: events.results.map((row): EventRecord => ({
      id: row.id,
      environment: row.environment,
      action: row.action,
      release: row.release,
      replacedFingerprint: row.replaced_fingerprint,
      at: row.at,
      by: row.by,
    })),
    changes: changes.results.map((row): ChangeRecord => ({
      id: row.id,
      targetKind: row.target_kind,
      targetId: row.target_id,
      action: row.action,
      before: parseJson(row.before, null),
      after: parseJson(row.after, null),
      at: row.at,
      by: row.by,
    })),
  };
}
