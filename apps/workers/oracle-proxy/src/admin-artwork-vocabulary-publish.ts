import {
  compileArtworkVocabulary,
  fitsCatalogue,
  parseArtworkVocabulary,
  type ArtworkVocabularyDocument,
} from "@codex/adventure-artwork-engine/vocabulary";
import { appendAuditEntry } from "./admin-audit";
import type { AdminArtworkEnv } from "./admin-artwork";
import {
  ARTWORK_MATCHER_VERSION,
  BUNDLED_ARTWORK_VOCABULARY,
  bad,
  buildDraft,
  conflict,
  errorsOf,
  fail,
  issueResponse,
  parseReviewer,
  readBody,
  seedArtwork,
  withDb,
  type Body,
  type Ctx,
} from "./admin-artwork-vocabulary-draft";
import {
  insertEvent,
  insertRelease,
  nextReleaseNumber,
  readDraftRows,
  releaseByFingerprint,
  releaseByNumber,
  wasLiveIn,
  type ReleaseRecord,
  type VocabularyDb,
  type VocabularyEnvironment,
} from "./admin-artwork-vocabulary-store";
import {
  MAX_RECENT,
  VOCABULARY_PREFIX,
  isFingerprint,
  parsePointer,
  type Pointer,
} from "./artwork-vocabulary";
import { json } from "./cloud-backup-http";

/**
 * Publish, promote and roll back vocabulary releases (#5884).
 *
 * A snapshot is content-addressed and written only if absent, so it is never
 * overwritten. The R2 pointer move is the commit point: a failed snapshot or
 * release write answers 500 before it, and a failed event or audit write after
 * it answers 200 with `historyFailed` or `auditFailed`.
 */

const MAX_ACTION_BYTES = 1024;
const GRACE_MS = 7 * 86_400_000;
const ENVIRONMENTS: readonly VocabularyEnvironment[] = ["staging", "prod"];

const snapshotKey = (fingerprint: string) =>
  `${VOCABULARY_PREFIX}snapshots/${fingerprint}.json`;
const pointerKey = (environment: VocabularyEnvironment) =>
  `${VOCABULARY_PREFIX}active-${environment}.json`;

interface StoredPointer {
  pointer: Pointer | null;
  etag: string | undefined;
}

async function readPointer(
  env: AdminArtworkEnv,
  environment: VocabularyEnvironment,
): Promise<StoredPointer> {
  const object = await env.BUCKET.get(pointerKey(environment));
  if (!object) return { pointer: null, etag: undefined };
  try {
    return {
      pointer: parsePointer(JSON.parse(await object.text())),
      etag: object.etag,
    };
  } catch {
    return { pointer: null, etag: object.etag };
  }
}

/** A published release: schema, rules, release rule and fingerprint, or null. */
async function loadDocument(
  env: AdminArtworkEnv,
  fingerprint: string,
): Promise<ArtworkVocabularyDocument | null> {
  const object = await env.BUCKET.get(snapshotKey(fingerprint));
  if (!object) return null;
  try {
    const parsed = await parseArtworkVocabulary(
      JSON.parse(await object.text()),
      {
        baseline: BUNDLED_ARTWORK_VOCABULARY,
      },
    );
    return parsed.ok && parsed.document.fingerprint === fingerprint
      ? parsed.document
      : null;
  } catch {
    return null;
  }
}

const fitsSeed = (document: ArtworkVocabularyDocument) =>
  fitsCatalogue(seedArtwork, compileArtworkVocabulary(document));

/** What each environment serves, and whether it still fits this Worker's seed. */
export async function readEnvironmentStates(
  env: AdminArtworkEnv,
  db: VocabularyDb,
) {
  return Promise.all(
    ENVIRONMENTS.map(async (environment) => {
      const { pointer } = await readPointer(env, environment);
      const fingerprint = pointer?.fingerprint ?? null;
      const document = fingerprint
        ? await loadDocument(env, fingerprint)
        : null;
      const release = fingerprint
        ? ((await releaseByFingerprint(db, fingerprint))?.release ?? null)
        : null;
      return {
        environment,
        fingerprint,
        release,
        bundled: fingerprint === null,
        recent: pointer?.recent ?? [],
        healthy: fingerprint === null || (!!document && fitsSeed(document)),
      };
    }),
  );
}

/** The pointer after a move: the replaced release stays accepted for 7 days. */
function movedPointer(
  current: Pointer | null,
  target: string | null,
  now: Date,
) {
  const kept: { fingerprint: string; acceptUntil: string }[] = [];
  const add = (fingerprint: string, acceptUntil: string) => {
    if (
      fingerprint !== target &&
      !kept.some((k) => k.fingerprint === fingerprint)
    )
      kept.push({ fingerprint, acceptUntil });
  };
  if (current?.fingerprint)
    add(current.fingerprint, new Date(now.getTime() + GRACE_MS).toISOString());
  for (const entry of current?.recent ?? [])
    if (now.getTime() < Date.parse(entry.acceptUntil))
      add(entry.fingerprint, entry.acceptUntil);
  const recent = kept.slice(0, MAX_RECENT);
  return target
    ? {
        fingerprint: target,
        ...(recent[0] ? { previous: recent[0] } : {}),
        recent,
      }
    : { bundled: true, recent };
}

async function swapPointer(
  env: AdminArtworkEnv,
  environment: VocabularyEnvironment,
  stored: StoredPointer,
  next: object,
): Promise<boolean> {
  const saved = await env.BUCKET.put(
    pointerKey(environment),
    JSON.stringify(next),
    {
      httpMetadata: { contentType: "application/json" },
      onlyIf: stored.etag
        ? { etagMatches: stored.etag }
        : { etagDoesNotMatch: "*" },
    },
  );
  return Boolean(saved);
}

interface Action {
  environment: VocabularyEnvironment;
  reviewer: string;
  expectedPointer: string | null;
  body: Body;
}

function parseAction(request: Request, body: Body): Action | Response {
  const reviewer = parseReviewer(body.reviewer);
  const environment = body.environment as VocabularyEnvironment;
  const expected = body.expectedPointer;
  if (!reviewer) return bad(request, "reviewer", "Enter a reviewer name");
  if (
    !ENVIRONMENTS.includes(environment) ||
    !("expectedPointer" in body) ||
    !(expected === null || isFingerprint(expected))
  )
    return bad(request, "invalid-request", "Invalid request");
  return { environment, reviewer, expectedPointer: expected, body };
}

/** Moves the pointer, then records the event and the audit entry. */
async function movePointer(
  ctx: Ctx,
  action: Action,
  stored: StoredPointer,
  target: { fingerprint: string | null; release: number | null },
  kind: "publish" | "rollback",
) {
  const { request, env, db, now } = ctx;
  const { environment, reviewer } = action;
  const at = now();
  const next = movedPointer(stored.pointer, target.fingerprint, at);
  if (!(await swapPointer(env, environment, stored, next)))
    return conflict(request);
  const replaced = stored.pointer?.fingerprint ?? null;
  let historyFailed = false;
  try {
    await insertEvent(
      db,
      {
        environment,
        action: kind,
        release: target.release,
        replacedFingerprint: replaced,
      },
      reviewer,
      at.toISOString(),
    );
  } catch (error) {
    console.warn("[artwork-vocabulary] event not recorded", error);
    historyFailed = true;
  }
  const label =
    target.release === null ? "bundled" : `release:${target.release}`;
  const audited = await appendAuditEntry(env, {
    action:
      kind === "publish"
        ? "artwork.release-publish"
        : "artwork.release-rollback",
    target: { kind: "artwork", id: `${label}@${environment}` },
    actor: reviewer,
  });
  return json(request, {
    environment,
    release: target.release,
    fingerprint: target.fingerprint,
    replacedFingerprint: replaced,
    ...(historyFailed ? { historyFailed: true } : {}),
    ...(audited ? {} : { auditFailed: true }),
  });
}

function unchanged(
  request: Request,
  environment: VocabularyEnvironment,
  fingerprint: string | null,
  release: number | null,
) {
  return json(request, { environment, release, fingerprint, unchanged: true });
}

/** The document and release number to publish, from the draft or a release. */
async function resolveSource(ctx: Ctx, action: Action) {
  const { request, env, db } = ctx;
  const { environment, body } = action;
  const source = body.source;
  if (environment === "prod" && source === "draft")
    return bad(
      request,
      "not-on-staging",
      "Production only takes a release that was live on staging first",
    );
  if (source === "draft") return resolveDraft(ctx, body);
  if (!Number.isInteger(source) || (source as number) < 1)
    return bad(request, "invalid-request", "Invalid source");
  const row = await releaseByNumber(db, source as number);
  if (!row) return fail(request, "Unknown release", 404);
  if (environment === "prod" && !(await wasLiveIn(db, "staging", row.release)))
    return bad(
      request,
      "not-on-staging",
      `Release ${row.release} has not been live on staging`,
    );
  const document = await loadDocument(env, row.fingerprint);
  if (!document || !fitsSeed(document))
    return bad(request, "catalogue-invalid", "This release cannot be served");
  return { release: row.release, document, write: false };
}

async function resolveDraft(ctx: Ctx, body: Body) {
  const { request, db } = ctx;
  const rows = await readDraftRows(db);
  const expected = body.expectedDraftRevision;
  if (expected !== undefined && expected !== rows.draftRevision)
    return conflict(request);
  const next = await nextReleaseNumber(db);
  const built = await buildDraft(rows, next);
  const errors = errorsOf(built.issues);
  if (errors.length) return issueResponse(request, errors);
  const existing = await releaseByFingerprint(db, built.document.fingerprint);
  const release = existing?.release ?? next;
  return {
    release,
    document: { ...built.document, label: `admin-r${release}` },
    write: true,
  };
}

async function writeSnapshot(
  ctx: Ctx,
  document: ArtworkVocabularyDocument,
): Promise<void> {
  // Immutable: written only when absent, so a repeat can never replace content.
  await ctx.env.BUCKET.put(
    snapshotKey(document.fingerprint),
    JSON.stringify(document),
    {
      httpMetadata: { contentType: "application/json" },
      onlyIf: { etagDoesNotMatch: "*" },
    },
  );
}

/** POST .../publish */
export async function handlePublish(ctx: Ctx): Promise<Response> {
  const { request, env, db, now } = ctx;
  const body = await readBody(request, MAX_ACTION_BYTES);
  if (body instanceof Response) return body;
  const action = parseAction(request, body);
  if (action instanceof Response) return action;
  return withDb(request, db, async () => {
    const stored = await readPointer(env, action.environment);
    if ((stored.pointer?.fingerprint ?? null) !== action.expectedPointer)
      return conflict(request);
    const source = await resolveSource(ctx, action);
    if (source instanceof Response) return source;
    const { document, release } = source;
    if (stored.pointer?.fingerprint === document.fingerprint)
      return unchanged(
        request,
        action.environment,
        document.fingerprint,
        release,
      );
    try {
      if (source.write) await writeSnapshot(ctx, document);
    } catch (error) {
      console.warn("[artwork-vocabulary] snapshot not written", error);
      return fail(request, "Snapshot not saved", 500);
    }
    const record: Omit<ReleaseRecord, "createdAt" | "createdBy"> = {
      release,
      fingerprint: document.fingerprint,
      matcherVersion: ARTWORK_MATCHER_VERSION,
      wordCount: document.entries.length,
      overrideCount:
        document.schemaVersion === 2 ? document.assetTags.length : 0,
    };
    const stamp = now().toISOString();
    const stored2 = await insertRelease(db, record, action.reviewer, stamp);
    return movePointer(
      ctx,
      action,
      stored,
      { fingerprint: document.fingerprint, release: stored2.release },
      "publish",
    );
  });
}

/** POST .../rollback */
export async function handleRollback(ctx: Ctx): Promise<Response> {
  const { request, env, db } = ctx;
  const body = await readBody(request, MAX_ACTION_BYTES);
  if (body instanceof Response) return body;
  const action = parseAction(request, body);
  if (action instanceof Response) return action;
  const target = body.release;
  if (
    target !== "bundled" &&
    !(Number.isInteger(target) && (target as number) > 0)
  )
    return bad(request, "invalid-request", "Invalid release");
  return withDb(request, db, async () => {
    const stored = await readPointer(env, action.environment);
    const current = stored.pointer?.fingerprint ?? null;
    if (current !== action.expectedPointer) return conflict(request);
    if (target === "bundled") {
      if (current === null && stored.pointer?.bundled)
        return unchanged(request, action.environment, null, null);
      return movePointer(
        ctx,
        action,
        stored,
        { fingerprint: null, release: null },
        "rollback",
      );
    }
    const row = await releaseByNumber(db, target as number);
    if (!row) return fail(request, "Unknown release", 404);
    if (!(await wasLiveIn(db, action.environment, row.release)))
      return bad(
        request,
        "not-previously-live",
        `Release ${row.release} was never live in ${action.environment}`,
      );
    const document = await loadDocument(env, row.fingerprint);
    if (!document || !fitsSeed(document))
      return bad(request, "catalogue-invalid", "This release cannot be served");
    if (current === row.fingerprint)
      return unchanged(request, action.environment, current, row.release);
    return movePointer(
      ctx,
      action,
      stored,
      { fingerprint: row.fingerprint, release: row.release },
      "rollback",
    );
  });
}

/** GET .../snapshots/{fingerprint}: any stored snapshot, for diffs and replay. */
export async function handleSnapshotRead(
  request: Request,
  env: AdminArtworkEnv,
  fingerprint: string,
): Promise<Response> {
  if (!isFingerprint(fingerprint))
    return bad(request, "invalid-request", "Invalid fingerprint");
  try {
    const object = await env.BUCKET.get(snapshotKey(fingerprint));
    const parsed = object
      ? await parseArtworkVocabulary(JSON.parse(await object.text()))
      : null;
    return parsed?.ok && parsed.document.fingerprint === fingerprint
      ? json(request, parsed.document)
      : fail(request, "Not found", 404);
  } catch {
    return fail(request, "Snapshot unavailable", 500);
  }
}
