import { ARTWORK_MATCHER_VERSION } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  type ArtworkTagRow,
  type ArtworkWordRow,
  type BuiltArtworkRelease,
  type ReleaseIssue,
} from "@codex/adventure-artwork-engine/vocabulary";
import { readJson, type AdminArtworkEnv } from "./admin-artwork";
import { json } from "./cloud-backup-http";
import type {
  AssetRecord,
  DraftRows,
  TagRecord,
  VocabularyDb,
  WordRecord,
} from "./admin-artwork-vocabulary-store";

/** Shared by the edit and publish handlers: the draft as the engine sees it. */

export { ARTWORK_MATCHER_VERSION, BUNDLED_ARTWORK_VOCABULARY, seedArtwork };

export const WORD_PATTERN = /^[a-z]+(?:-[a-z]+)*$/;
const REVIEWER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 .'-]{0,63}$/;

export interface Issue {
  code: string;
  message: string;
  target: string;
}

export function fail(
  request: Request,
  message: string,
  status: number,
  extra: Record<string, unknown> = {},
) {
  return json(request, { error: { message, ...extra } }, status);
}

export function issueResponse(request: Request, issues: readonly Issue[]) {
  const first = issues[0];
  return fail(request, first?.message ?? "Invalid change", 400, {
    code: first?.code ?? "invalid",
    issues: issues.map(({ code, message, target }) => ({
      code,
      message,
      target,
    })),
  });
}

/** A typed-in reviewer name, recorded for history only (decision 1). */
export function parseReviewer(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return REVIEWER_PATTERN.test(trimmed) ? trimmed : null;
}

export type Body = Record<string, unknown>;
export interface Ctx {
  request: Request;
  env: AdminArtworkEnv;
  db: VocabularyDb;
  now: () => Date;
}

export const bad = (request: Request, code: string, message: string) =>
  issueResponse(request, [{ code, message, target: "request" }]);

/** A bounded JSON object body, or the error response. */
export async function readBody(
  request: Request,
  maximum: number,
): Promise<Body | Response> {
  const body = await readJson(request, maximum);
  if ("error" in body)
    return body.error === "too-large"
      ? fail(request, "Request too large", 413)
      : fail(request, "Invalid request", 400);
  const value = body.value;
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Body)
    : fail(request, "Invalid request", 400);
}

/** Who is writing and which row revision they saw, or the 400 response. */
export function writer(
  request: Request,
  body: Body,
): { reviewer: string; expected: number | undefined } | Response {
  const reviewer = parseReviewer(body.reviewer);
  if (!reviewer) return bad(request, "reviewer", "Enter a reviewer name");
  const value = body.expectedRevision;
  if (value === undefined || value === null)
    return { reviewer, expected: undefined };
  return Number.isInteger(value) && (value as number) > 0
    ? { reviewer, expected: value as number }
    : bad(request, "invalid-request", "Invalid revision");
}

export const conflict = (request: Request) =>
  fail(request, "Changed by someone else; reload", 409);

function toWordRow(record: WordRecord): ArtworkWordRow {
  return {
    word: record.word,
    facets: record.facets,
    synonyms: record.synonyms,
    status: record.status,
    renamedTo: record.renamedTo,
    keepOldAsSynonym: record.keepOldAsSynonym,
    origin: record.origin,
    seq: record.seq,
  };
}

export function toTagRow(record: TagRecord): ArtworkTagRow {
  return {
    assetId: record.assetId,
    version: record.version,
    tags: record.tags,
  };
}

type DraftParts = Pick<DraftRows, "words" | "tags"> &
  Partial<Pick<DraftRows, "assets" | "seedImported">>;

/** The entries a tag edit may name: D1 full catalogue after import, else seed + additions. */
export function draftCatalogue(
  rows: Partial<Pick<DraftRows, "assets" | "seedImported">>,
) {
  const assets = (rows.assets ?? []).map((row) => row.asset);
  return rows.seedImported ? assets : [...seedArtwork, ...assets];
}

export function buildDraft(
  rows: DraftParts,
  release: number,
): Promise<BuiltArtworkRelease> {
  const assets = (rows.assets ?? []).map((row) => row.asset);
  return buildArtworkRelease({
    bundled: BUNDLED_ARTWORK_VOCABULARY,
    words: rows.words.map(toWordRow),
    tags: rows.tags.map(toTagRow),
    seed: seedArtwork,
    ...(rows.seedImported ? { catalogue: assets } : { assets }),
    release,
  });
}

export const errorsOf = (issues: readonly ReleaseIssue[]) =>
  issues.filter((issue) => issue.severity === "error");

const identity = (issue: Issue) =>
  `${issue.code}|${issue.target}|${issue.message}`;

/**
 * Errors the edit introduces. Problems already in the draft (for example a
 * word that code later added) do not block an unrelated edit.
 */
export async function introducedErrors(
  before: DraftParts,
  after: DraftParts,
): Promise<ReleaseIssue[]> {
  const [was, now] = await Promise.all([
    buildDraft(before, 0),
    buildDraft(after, 0),
  ]);
  const known = new Set(errorsOf(was.issues).map(identity));
  return errorsOf(now.issues).filter((issue) => !known.has(identity(issue)));
}

/** Rows as the D1 store sees them after one word row changes. */
export function withWord(
  rows: DraftRows,
  next: WordRecord | null,
  word: string,
): DraftRows {
  const others = rows.words.filter((row) => row.word !== word);
  return { ...rows, words: next ? [...others, next] : others };
}

export function withTags(
  rows: DraftRows,
  assetId: string,
  version: number,
  next: TagRecord | null,
): DraftRows {
  const others = rows.tags.filter(
    (row) => !(row.assetId === assetId && row.version === version),
  );
  return { ...rows, tags: next ? [...others, next] : others };
}

export function withAsset(
  rows: DraftRows,
  assetId: string,
  next: AssetRecord | null,
): DraftRows {
  const others = rows.assets.filter((row) => row.assetId !== assetId);
  return {
    ...rows,
    assets: next ? [...others, next] : others,
    tags: next ? rows.tags : rows.tags.filter((row) => row.assetId !== assetId),
  };
}

export async function withDb<T>(
  request: Request,
  db: VocabularyDb,
  run: (db: VocabularyDb) => Promise<T>,
): Promise<T | Response> {
  try {
    return await run(db);
  } catch (error) {
    console.warn("[artwork-vocabulary] D1 failure", error);
    return fail(request, "Database unavailable", 500);
  }
}
