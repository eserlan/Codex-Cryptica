import { isCandidateWordShape } from "@codex/adventure-artwork-engine/candidate-words";
import {
  ARTWORK_VOCABULARY_FACETS,
  ArtworkAssetBaseSchema,
  RULE_REQUIRED_WORDS,
  artworkWordUsage,
  type ArtworkAsset,
  type ArtworkVocabularyFacet,
} from "@codex/adventure-artwork-engine/vocabulary";
import { appendAuditEntry } from "./admin-audit";
import type { AdminArtworkEnv } from "./admin-artwork";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  type Body,
  type Ctx,
  WORD_PATTERN,
  bad,
  buildDraft,
  conflict,
  errorsOf,
  fail,
  introducedErrors,
  issueResponse,
  readBody,
  seedArtwork,
  writer,
  toTagRow,
  withAsset,
  withDb,
  withTags,
  withWord,
} from "./admin-artwork-vocabulary-draft";
import {
  handlePublish,
  handleRollback,
  handleSnapshotRead,
  readEnvironmentStates,
} from "./admin-artwork-vocabulary-publish";
import {
  listHistory,
  readDraftRows,
  vocabularyDb,
  writeAsset,
  writeTags,
  writeWord,
  type AssetRecord,
  type DraftRows,
  type TagFields,
  type TagRecord,
  type VocabularyDb,
  type WordRecord,
  type WordWrite,
} from "./admin-artwork-vocabulary-store";
import { json } from "./cloud-backup-http";
import { ARTWORK_ID_PATTERN } from "../../../../packages/schema/src/admin-artwork";

/**
 * Operator vocabulary editor (#5884), under /api/admin/artwork/vocabulary.
 * The router has already checked the admin token.
 *
 *   GET    /                         the draft, live pointers, recent history
 *   PUT    /words/{word}             add a word or update its synonyms
 *   DELETE /words/{word}             drop an operator row (use the bundled definition)
 *   POST   /words/{word}/rename|retire|reinstate
 *   PUT    /tags/{assetId}           replace one asset's tags
 *   DELETE /tags/{assetId}?version=  back to the seed tags
 *   PUT    /assets/{assetId}         add a published studio entry to the draft
 *   DELETE /assets/{assetId}         remove an added entry from the draft
 *   GET    /snapshots/{fingerprint}  any stored snapshot
 *   POST   /publish, /rollback       see admin-artwork-vocabulary-publish.ts
 */

const MAX_EDIT_BYTES = 8 * 1024;
const MAX_ASSET_BODY_BYTES = 16 * 1024;
const SYNONYM_PATTERN = /^[a-z]+(?:[ -][a-z]+)*$/;
const TAG_LIMITS = {
  primaryCues: 24,
  settingCues: 24,
  moodCues: 24,
  timeCues: 24,
  demographicCues: 8,
  featureCues: 4,
  excludes: 24,
} as const;
const TAG_KEYS = Object.keys(TAG_LIMITS) as (keyof TagFields)[];

function wordShapeOk(word: string) {
  return WORD_PATTERN.test(word) && word.length >= 2 && word.length <= 32;
}

function stringList(value: unknown, max: number): string[] | null {
  return Array.isArray(value) &&
    value.length <= max &&
    value.every((item) => typeof item === "string")
    ? (value as string[])
    : null;
}

function bundledEntry(word: string) {
  return BUNDLED_ARTWORK_VOCABULARY.entries.find((e) => e.word === word);
}

function newWord(
  word: string,
  patch: Partial<WordRecord>,
  origin: "bundled" | "admin",
  at: string,
  reviewer: string,
): WordRecord {
  return {
    word,
    facets: [],
    synonyms: [],
    status: "active",
    renamedTo: null,
    keepOldAsSynonym: true,
    origin,
    seq: 0,
    revision: 1,
    updatedAt: at,
    updatedBy: reviewer,
    ...patch,
  };
}

/** The row an edit starts from: the stored row, or the bundled word untouched. */
function baseRecord(
  rows: DraftRows,
  word: string,
  at: string,
  reviewer: string,
): { previous: WordRecord | undefined; base: WordRecord | undefined } {
  const previous = rows.words.find((row) => row.word === word);
  if (previous) return { previous, base: previous };
  const bundled = bundledEntry(word);
  return {
    previous: undefined,
    base: bundled
      ? newWord(
          word,
          { facets: [...bundled.facets], synonyms: [...bundled.synonyms] },
          "bundled",
          at,
          reviewer,
        )
      : undefined,
  };
}

async function auditDraftChange(
  ctx: Ctx,
  draftRevision: number,
  action:
    | "artwork.vocabulary-edit"
    | "artwork.tags-edit"
    | "artwork.asset-add"
    | "artwork.asset-remove",
  targetId: string,
  reviewer: string,
  payload: Record<string, unknown>,
) {
  const audited = await appendAuditEntry(ctx.env, {
    action,
    target: { kind: "artwork", id: targetId },
    actor: reviewer,
  });
  return json(ctx.request, {
    ...payload,
    draftRevision: draftRevision + 1,
    ...(audited ? {} : { auditFailed: true }),
  });
}

async function commitWord(
  ctx: Ctx,
  rows: DraftRows,
  write: Omit<WordWrite, "draftRevision">,
  reviewer: string,
  expected: number | undefined,
) {
  const { request, db, now } = ctx;
  const word = (write.next ?? write.previous)!.word;
  if (write.previous?.revision !== expected) return conflict(request);
  const at = now().toISOString();
  const next = write.next && {
    ...write.next,
    seq:
      write.previous?.seq ??
      Math.max(0, ...rows.words.map((row) => row.seq)) + 1,
    updatedAt: at,
    updatedBy: reviewer,
  };
  const introduced = await introducedErrors(rows, withWord(rows, next, word));
  if (introduced.length) return issueResponse(request, introduced);
  const ok = await writeWord(
    db,
    { ...write, next, draftRevision: rows.draftRevision },
    reviewer,
    at,
  );
  if (!ok) return conflict(request);
  return auditDraftChange(
    ctx,
    rows.draftRevision,
    "artwork.vocabulary-edit",
    `word:${word}`,
    reviewer,
    { word },
  );
}

/** `fromCandidate` is true (the path word) or the candidate word itself. */
function candidateOf(body: Body, word: string): string | null | "invalid" {
  const value = body.fromCandidate;
  if (value === undefined || value === false) return null;
  const candidate = value === true ? word : value;
  return isCandidateWordShape(candidate) ? candidate : "invalid";
}

/** The synonym list and optional facets of a word write, or the 400. */
function parseWordFields(request: Request, body: Body) {
  const synonyms = stringList(body.synonyms ?? [], 24);
  const facets = body.facets;
  const unknownFacet =
    facets !== undefined &&
    (!Array.isArray(facets) ||
      facets.length > 3 ||
      facets.some(
        (f) => !(ARTWORK_VOCABULARY_FACETS as readonly string[]).includes(f),
      ));
  if (!synonyms || unknownFacet)
    return bad(request, "invalid-request", "Invalid request");
  const badSynonym = synonyms.find(
    (s) => !SYNONYM_PATTERN.test(s) || s.length < 2 || s.length > 40,
  );
  if (badSynonym !== undefined)
    return bad(
      request,
      "synonym-shape",
      `"${badSynonym}": use letters, spaces and hyphens only`,
    );
  return { synonyms, facets: facets as ArtworkVocabularyFacet[] | undefined };
}

function decideWordPut(
  request: Request,
  rows: DraftRows,
  word: string,
  fields: { synonyms: string[]; facets: ArtworkVocabularyFacet[] | undefined },
  candidate: string | null,
  reviewer: string,
  at: string,
): Omit<WordWrite, "draftRevision"> | Response {
  const { previous, base } = baseRecord(rows, word, at, reviewer);
  if (previous && previous.status !== "active")
    return bad(request, "word-not-active", `"${word}" is not active`);
  const bundled = bundledEntry(word);
  const merged = [
    ...new Set([...(bundled?.synonyms ?? []), ...fields.synonyms]),
  ];
  const next = {
    ...(base ?? newWord(word, {}, "admin", at, reviewer)),
    facets: fields.facets ?? base?.facets ?? [],
    synonyms: merged,
  };
  if (!bundled && next.facets.length === 0)
    return bad(request, "facet-count", `"${word}" needs a facet`);
  // A candidate is only marked added when this write really adds it.
  if (candidate && candidate !== word && !next.synonyms.includes(candidate))
    return bad(
      request,
      "candidate-not-added",
      `"${candidate}" is not this word or one of its synonyms`,
    );
  return {
    previous,
    next,
    action: previous || bundled ? "update" : "add",
    ...(candidate ? { candidate } : {}),
  };
}

async function putWord(ctx: Ctx, word: string, body: Body) {
  const { request, db, now } = ctx;
  const who = writer(request, body);
  if (who instanceof Response) return who;
  const fields = parseWordFields(request, body);
  if (fields instanceof Response) return fields;
  const candidate = candidateOf(body, word);
  if (candidate === "invalid")
    return bad(request, "invalid-request", "Invalid candidate word");
  const at = now().toISOString();
  return withDb(request, db, async (db) => {
    const rows = await readDraftRows(db);
    const write = decideWordPut(
      request,
      rows,
      word,
      fields,
      candidate,
      who.reviewer,
      at,
    );
    return write instanceof Response
      ? write
      : commitWord(ctx, rows, write, who.reviewer, who.expected);
  });
}

interface Edit {
  rows: DraftRows;
  previous: WordRecord | undefined;
  base: WordRecord | undefined;
}
type Decide = (edit: Edit) => Omit<WordWrite, "draftRevision"> | Response;

async function withDraftWrite(
  ctx: Ctx,
  body: Body,
  fn: (
    db: VocabularyDb,
    rows: DraftRows,
    reviewer: string,
    expected: number | undefined,
  ) => Promise<Response>,
): Promise<Response> {
  const who = writer(ctx.request, body);
  if (who instanceof Response) return who;
  return withDb(ctx.request, ctx.db, async (db) =>
    fn(db, await readDraftRows(db), who.reviewer, who.expected),
  );
}

/** Reads the draft, lets `decide` choose the write, and commits it. */
async function editWord(
  ctx: Ctx,
  word: string,
  body: Body,
  decide: Decide,
): Promise<Response> {
  return withDraftWrite(ctx, body, async (_db, rows, reviewer, expected) => {
    const { previous, base } = baseRecord(
      rows,
      word,
      ctx.now().toISOString(),
      reviewer,
    );
    const write = decide({ rows, previous, base });
    return write instanceof Response
      ? write
      : commitWord(ctx, rows, write, reviewer, expected);
  });
}

const notActive = (request: Request, word: string) =>
  bad(request, "unknown-word", `"${word}" is not an active word`);

function retireWord(ctx: Ctx, word: string, body: Body) {
  const { request } = ctx;
  return editWord(ctx, word, body, ({ rows, previous, base }) => {
    if (!base || base.status !== "active") return notActive(request, word);
    if (word in RULE_REQUIRED_WORDS)
      return bad(
        request,
        "rule-word-locked",
        `"${word}" is required by the matcher rules and cannot be retired`,
      );
    const count =
      artworkWordUsage(
        seedArtwork,
        rows.tags.map(toTagRow),
        rows.assets.map((row) => row.asset),
      ).get(word) ?? 0;
    if (count > 0 && body.confirmRemoveFrom !== count)
      return fail(
        request,
        `"${word}" is still tagged on ${count} assets; confirm the count to retire it`,
        400,
        { code: "retired-in-use", count },
      );
    return {
      previous,
      next: { ...base, status: "retired" },
      action: "retire",
    };
  });
}

function renameWord(ctx: Ctx, word: string, body: Body) {
  const { request } = ctx;
  const to = body.to;
  if (typeof to !== "string" || typeof body.keepAsSynonym !== "boolean")
    return bad(request, "invalid-request", "Invalid request");
  if (!wordShapeOk(to) || to === word)
    return bad(request, "word-shape", `"${to}" is not a valid new word`);
  if (word in RULE_REQUIRED_WORDS)
    return bad(
      request,
      "rule-word-locked",
      `"${word}" is required by the matcher rules and cannot be renamed`,
    );
  return editWord(ctx, word, body, ({ previous, base }) =>
    !base || base.status !== "active"
      ? notActive(request, word)
      : {
          previous,
          next: {
            ...base,
            status: "renamed",
            renamedTo: to,
            keepOldAsSynonym: body.keepAsSynonym as boolean,
          },
          action: "rename",
        },
  );
}

function reinstateWord(ctx: Ctx, word: string, body: Body) {
  const { request } = ctx;
  return editWord(ctx, word, body, ({ previous }) =>
    !previous || previous.status === "active"
      ? bad(request, "unknown-word", `"${word}" is not retired or renamed`)
      : {
          previous,
          next: { ...previous, status: "active", renamedTo: null },
          action: "reinstate",
        },
  );
}

function resetWord(ctx: Ctx, word: string, body: Body) {
  return editWord(ctx, word, body, ({ previous }) =>
    previous
      ? { previous, next: null, action: "reset" }
      : fail(ctx.request, "No operator row for this word", 404),
  );
}

function parseTags(body: Body): TagFields | null {
  const tags: Record<string, string[]> = {};
  for (const key of TAG_KEYS) {
    const raw = body[key];
    const optional = key === "demographicCues" || key === "featureCues";
    if (raw === undefined && optional) continue;
    const list = stringList(raw, TAG_LIMITS[key]);
    if (!list || list.some((w) => !wordShapeOk(w))) return null;
    tags[key] = list;
  }
  return tags as unknown as TagFields;
}

async function commitTags(
  ctx: Ctx,
  rows: DraftRows,
  assetId: string,
  version: number,
  next: TagFields | null,
  reviewer: string,
  expected: number | undefined,
) {
  const { request, db, now } = ctx;
  const previous = rows.tags.find(
    (row) => row.assetId === assetId && row.version === version,
  );
  if (next === null && !previous)
    return fail(request, "No tag override for this asset", 404);
  if (previous?.revision !== expected) return conflict(request);
  const at = now().toISOString();
  const record: TagRecord | null = next && {
    assetId,
    version,
    tags: next,
    revision: (previous?.revision ?? 0) + 1,
    updatedAt: at,
    updatedBy: reviewer,
  };
  const introduced = await introducedErrors(
    rows,
    withTags(rows, assetId, version, record),
  );
  if (introduced.length) return issueResponse(request, introduced);
  const written = await writeTags(
    db,
    { previous, assetId, version, next, draftRevision: rows.draftRevision },
    reviewer,
    at,
  );
  if (!written) return conflict(request);
  return auditDraftChange(
    ctx,
    rows.draftRevision,
    "artwork.tags-edit",
    `asset:${assetId}`,
    reviewer,
    { assetId, version },
  );
}

async function putTags(ctx: Ctx, assetId: string, body: Body) {
  const { request, db } = ctx;
  const who = writer(request, body);
  if (who instanceof Response) return who;
  const { reviewer, expected } = who;
  const tags = parseTags(body);
  const version = body.version;
  if (!tags || !Number.isInteger(version))
    return bad(request, "invalid-request", "Invalid tags");
  return withDb(request, db, async (db) => {
    const rows = await readDraftRows(db);
    const asset =
      seedArtwork.find((a) => a.id === assetId) ??
      rows.assets.find((row) => row.assetId === assetId)?.asset;
    if (!asset) return fail(request, "Unknown asset", 404);
    if (asset.version !== version)
      return bad(
        request,
        "stale-override",
        `Tags apply to version ${asset.version} of this asset`,
      );
    return commitTags(
      ctx,
      rows,
      assetId,
      asset.version,
      tags,
      reviewer,
      expected,
    );
  });
}

async function resetTags(ctx: Ctx, assetId: string, body: Body) {
  const { request, db } = ctx;
  const who = writer(request, body);
  if (who instanceof Response) return who;
  const { reviewer, expected } = who;
  const version = Number(new URL(request.url).searchParams.get("version"));
  if (!Number.isInteger(version) || version < 1)
    return bad(request, "invalid-request", "Invalid request");
  return withDb(request, db, async (db) =>
    commitTags(
      ctx,
      await readDraftRows(db),
      assetId,
      version,
      null,
      reviewer,
      expected,
    ),
  );
}

async function verifyR2Variants(
  request: Request,
  env: AdminArtworkEnv,
  asset: ArtworkAsset,
): Promise<Response | null> {
  if (!env.BUCKET || typeof env.BUCKET.head !== "function") {
    return fail(request, "Storage unavailable", 500);
  }
  for (const variant of ["preview", "display"] as const) {
    const entry = asset.variants[variant];
    const key = new URL(entry.url).pathname.slice(1);
    const head = await env.BUCKET.head(key);
    if (!head || head.size !== entry.bytes) {
      return bad(
        request,
        "variant-missing",
        `Published ${variant} file is missing or incomplete in R2`,
      );
    }
  }
  return null;
}

async function putAsset(ctx: Ctx, assetId: string, body: Body) {
  const { request, env, db, now } = ctx;
  const who = writer(request, body);
  if (who instanceof Response) return who;
  const { reviewer, expected } = who;
  const parsed = ArtworkAssetBaseSchema.safeParse(body.asset);
  if (!parsed.success)
    return bad(request, "invalid-request", "Invalid artwork entry");
  const asset = parsed.data;
  if (asset.id !== assetId)
    return bad(request, "invalid-request", "Asset id does not match URL");
  if (seedArtwork.some((a) => a.id === assetId))
    return bad(
      request,
      "asset-in-seed",
      `"${assetId}" is already in the bundled catalogue`,
    );
  if (expected !== undefined) return conflict(request);
  return withDb(request, db, async (db) => {
    const rows = await readDraftRows(db);
    if (rows.assets.some((row) => row.assetId === assetId))
      return bad(
        request,
        "asset-duplicate",
        `"${assetId}" is already in the draft`,
      );
    const at = now().toISOString();
    const record: AssetRecord = {
      assetId,
      asset,
      revision: 1,
      updatedAt: at,
      updatedBy: reviewer,
    };
    const introduced = await introducedErrors(
      rows,
      withAsset(rows, assetId, record),
    );
    if (introduced.length) return issueResponse(request, introduced);
    const variantError = await verifyR2Variants(request, env, asset);
    if (variantError) return variantError;
    const written = await writeAsset(
      db,
      {
        previous: undefined,
        assetId,
        next: asset,
        draftRevision: rows.draftRevision,
      },
      reviewer,
      at,
    );
    if (!written) return conflict(request);
    return auditDraftChange(
      ctx,
      rows.draftRevision,
      "artwork.asset-add",
      assetId,
      reviewer,
      { assetId },
    );
  });
}

async function deleteAsset(ctx: Ctx, assetId: string, body: Body) {
  const { request, now } = ctx;
  return withDraftWrite(ctx, body, async (db, rows, reviewer, expected) => {
    const previous = rows.assets.find((row) => row.assetId === assetId);
    if (!previous)
      return fail(request, "No added artwork with this id in the draft", 404);
    if (previous.revision !== expected) return conflict(request);
    const at = now().toISOString();
    const written = await writeAsset(
      db,
      { previous, assetId, next: null, draftRevision: rows.draftRevision },
      reviewer,
      at,
    );
    if (!written) return conflict(request);
    return auditDraftChange(
      ctx,
      rows.draftRevision,
      "artwork.asset-remove",
      assetId,
      reviewer,
      { assetId },
    );
  });
}

async function handleGet(ctx: Ctx) {
  const { request, env, db } = ctx;
  return withDb(request, db, async (db) => {
    const rows = await readDraftRows(db);
    const history = await listHistory(db);
    const next = Math.max(0, ...history.releases.map((r) => r.release)) + 1;
    const built = await buildDraft(rows, next);
    const usage = artworkWordUsage(
      seedArtwork,
      rows.tags.map(toTagRow),
      rows.assets.map((row) => row.asset),
    );
    const bundledWords = new Set(
      BUNDLED_ARTWORK_VOCABULARY.entries.map((e) => e.word),
    );
    return json(request, {
      draftRevision: rows.draftRevision,
      words: rows.words,
      tags: rows.tags,
      assets: rows.assets,
      entries: built.document.entries.map((entry) => ({
        ...entry,
        origin: bundledWords.has(entry.word) ? "bundled" : "admin",
        usage: usage.get(entry.word) ?? 0,
      })),
      retired: built.document.retired,
      document: built.document,
      fingerprint: built.document.fingerprint,
      issues: built.issues,
      valid: errorsOf(built.issues).length === 0,
      environments: await readEnvironmentStates(env, db),
      ...history,
    });
  });
}

type Route = (ctx: Ctx, body: Body) => Promise<Response>;

const WORD_ROUTES: Record<
  string,
  (ctx: Ctx, word: string, body: Body) => Promise<Response>
> = {
  "PUT:": putWord,
  "DELETE:": resetWord,
  "POST:rename": renameWord,
  "POST:retire": retireWord,
  "POST:reinstate": reinstateWord,
};

async function withBody(
  ctx: Ctx,
  route: Route,
  maximum: number = MAX_EDIT_BYTES,
) {
  const body = await readBody(ctx.request, maximum);
  return body instanceof Response ? body : route(ctx, body);
}

const methodNotAllowed = (request: Request) =>
  fail(request, "Method not allowed", 405);
const notFound = (request: Request) => fail(request, "Not found", 404);

function routeWords(ctx: Ctx, word: string, verb: string | undefined) {
  const { request } = ctx;
  if (!WORD_PATTERN.test(word) || word.length < 2 || word.length > 32)
    return bad(request, "word-shape", "Use letters and hyphens only");
  const route = WORD_ROUTES[`${request.method}:${verb ?? ""}`];
  return route
    ? withBody(ctx, (c, body) => route(c, word, body))
    : notFound(request);
}

function routeAssetResource(
  ctx: Ctx,
  assetId: string,
  onPut: (ctx: Ctx, body: Body) => Promise<Response>,
  onDelete: (ctx: Ctx, body: Body) => Promise<Response>,
  maxPutBytes: number = MAX_EDIT_BYTES,
) {
  const { request } = ctx;
  if (!ARTWORK_ID_PATTERN.test(assetId)) return notFound(request);
  if (request.method === "PUT") return withBody(ctx, onPut, maxPutBytes);
  if (request.method === "DELETE") return withBody(ctx, onDelete);
  return methodNotAllowed(request);
}

function routeTags(ctx: Ctx, assetId: string) {
  return routeAssetResource(
    ctx,
    assetId,
    (c, body) => putTags(c, assetId, body),
    (c, body) => resetTags(c, assetId, body),
  );
}

function routeAssets(ctx: Ctx, assetId: string) {
  return routeAssetResource(
    ctx,
    assetId,
    (c, body) => putAsset(c, assetId, body),
    (c, body) => deleteAsset(c, assetId, body),
    MAX_ASSET_BODY_BYTES,
  );
}

function routeDraftArea(
  ctx: Ctx,
  area: string | undefined,
  key: string | undefined,
  verb: string | undefined,
) {
  const { request } = ctx;
  const actions: Record<string, (ctx: Ctx) => Promise<Response>> = {
    publish: handlePublish,
    rollback: handleRollback,
  };
  if (area === undefined)
    return request.method === "GET"
      ? handleGet(ctx)
      : methodNotAllowed(request);
  if (Object.hasOwn(actions, area))
    return request.method === "POST"
      ? actions[area](ctx)
      : methodNotAllowed(request);
  if (key === undefined) return notFound(request);
  if (area === "words") return routeWords(ctx, key, verb);
  if (verb !== undefined) return notFound(request);
  if (area === "tags") return routeTags(ctx, key);
  if (area === "assets") return routeAssets(ctx, key);
  return notFound(request);
}

export function routeArtworkVocabulary(
  request: Request,
  env: AdminArtworkEnv,
  rest: string[],
  now: () => Date = () => new Date(),
): Promise<Response> | Response {
  const [area, key, verb] = rest;
  if (area === "snapshots" && key !== undefined && verb === undefined)
    return request.method === "GET"
      ? handleSnapshotRead(request, env, key)
      : methodNotAllowed(request);
  const db = vocabularyDb(env.ANSWER_AGGREGATES);
  if (!db) return fail(request, "Database unavailable", 500);
  return routeDraftArea({ request, env, db, now }, area, key, verb);
}
