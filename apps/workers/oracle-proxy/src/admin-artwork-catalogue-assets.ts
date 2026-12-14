import {
  artworkAssetProblem,
  compileArtworkVocabulary,
  withArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import type { AdminAuditAction } from "../../../../packages/schema/src/admin-moderation";
import { appendAuditEntry } from "./admin-audit";
import type { AdminArtworkEnv } from "./admin-artwork";
import {
  bad,
  buildDraft,
  conflict,
  fail,
  introducedErrors,
  issueResponse,
  readBody,
  seedArtwork,
  withAsset,
  withDb,
  writer,
  type Body,
  type Ctx,
} from "./admin-artwork-vocabulary-draft";
import {
  readDraftRows,
  writeAsset,
  type AssetRecord,
  type AssetSource,
  type AssetWrite,
  type DraftRows,
} from "./admin-artwork-vocabulary-store";
import { json } from "./cloud-backup-http";

/**
 * Editable catalogue entries in D1 under /api/admin/artwork/vocabulary/assets/{id}.
 * The router has checked the admin token.
 *
 *   PUT    /assets/{id}             add an entry, or update alt/genres/crop in place (with expectedRevision)
 *   POST   /assets/{id}/withdraw    mark an entry withdrawn in the next release
 *   POST   /assets/{id}/reinstate   clear withdrawn on an entry in the next release
 *   DELETE /assets/{id}             take an entry out of the draft (published releases keep it)
 */

/** One entry, with a prompt of up to 4,000 characters, fits easily. */
const MAX_ASSET_BODY_BYTES = 16 * 1024;
const ASSET_ORIGIN = "https://assets.codexcryptica.com/";
const VARIANTS = ["preview", "display"] as const;

type ArtworkAsset = (typeof seedArtwork)[number];

const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function assetOf(body: Body, assetId: string): ArtworkAsset | null {
  const asset = body.asset;
  return asset &&
    typeof asset === "object" &&
    !Array.isArray(asset) &&
    (asset as { id?: unknown }).id === assetId
    ? (asset as ArtworkAsset)
    : null;
}

function immutableFieldsChanged(
  previous: ArtworkAsset,
  next: ArtworkAsset,
): boolean {
  return (
    previous.id !== next.id ||
    previous.version !== next.version ||
    previous.type !== next.type ||
    previous.origin !== next.origin ||
    !sameJson(previous.provenance, next.provenance) ||
    !sameJson(previous.review, next.review) ||
    Boolean(previous.withdrawn) !== Boolean(next.withdrawn)
  );
}

/**
 * Each variant must name an object the studio uploaded for this id, and the
 * object must be in R2 with the recorded size. Returns the problem, or null.
 */
async function missingVariant(
  env: AdminArtworkEnv,
  asset: ArtworkAsset,
): Promise<string | null> {
  for (const name of VARIANTS) {
    const variant = asset.variants?.[name];
    const url = typeof variant?.url === "string" ? variant.url : "";
    const key = url.startsWith(ASSET_ORIGIN)
      ? url.slice(ASSET_ORIGIN.length)
      : "";
    if (!key.startsWith(`adventure-artwork/${asset.id}-${name}-`))
      return `The ${name} image does not belong to ${asset.id}`;
    const object = await env.BUCKET.head(key);
    if (!object || object.size !== variant.bytes)
      return `The ${name} image has not been published`;
  }
  return null;
}

/** Whether the entry is valid under the vocabulary the draft would publish. */
async function entryProblem(
  rows: DraftRows,
  asset: ArtworkAsset,
): Promise<string | null> {
  const built = await buildDraft(rows, 0);
  return withArtworkVocabulary(compileArtworkVocabulary(built.document), () =>
    artworkAssetProblem(asset),
  );
}

function defaultAuditAction(
  previous: AssetRecord | undefined,
  next: ArtworkAsset | null,
): AdminAuditAction {
  if (!next) return "artwork.catalogue-remove";
  return previous ? "artwork.catalogue-update" : "artwork.catalogue-add";
}

function buildNextRecord(
  assetId: string,
  previous: AssetRecord | undefined,
  next: ArtworkAsset | null,
  source: AssetSource,
  at: string,
  reviewer: string,
): AssetRecord | null {
  if (!next) return null;
  return {
    assetId,
    version: next.version,
    asset: next,
    source,
    revision: (previous?.revision ?? 0) + 1,
    updatedAt: at,
    updatedBy: reviewer,
  };
}

async function commitAsset(
  ctx: Ctx,
  rows: DraftRows,
  assetId: string,
  previous: AssetRecord | undefined,
  next: ArtworkAsset | null,
  reviewer: string,
  options: {
    source?: AssetSource;
    action?: AssetWrite["action"];
    auditAction?: AdminAuditAction;
  } = {},
) {
  const { request, env, db, now } = ctx;
  const at = now().toISOString();
  const source = options.source ?? previous?.source ?? "studio";
  const record = buildNextRecord(assetId, previous, next, source, at, reviewer);
  const introduced = await introducedErrors(
    rows,
    withAsset(rows, assetId, record),
  );
  if (introduced.length) return issueResponse(request, introduced);
  const written = await writeAsset(
    db,
    {
      previous,
      assetId,
      next,
      source,
      action: options.action,
      draftRevision: rows.draftRevision,
    },
    reviewer,
    at,
  );
  if (!written) return conflict(request);
  const audited = await appendAuditEntry(env, {
    action: options.auditAction ?? defaultAuditAction(previous, next),
    target: { kind: "artwork", id: `asset:${assetId}` },
    actor: reviewer,
  });
  return json(request, {
    assetId,
    ...(record ? { revision: record.revision } : {}),
    draftRevision: rows.draftRevision + 1,
    ...(audited ? {} : { auditFailed: true }),
  });
}

/** Reads the draft and the row for this id, then runs `edit` inside `withDb`. */
function editDraftAsset(
  ctx: Ctx,
  assetId: string,
  edit: (
    rows: DraftRows,
    previous: AssetRecord | undefined,
  ) => Promise<Response>,
) {
  return withDb(ctx.request, ctx.db, async (db) => {
    const rows = await readDraftRows(db);
    return edit(
      rows,
      rows.assets.find((row) => row.assetId === assetId),
    );
  });
}

/** Checks writer + optimistic revision on an existing draft asset before editing. */
function editExistingDraftAsset(
  ctx: Ctx,
  assetId: string,
  body: Body,
  edit: (
    rows: DraftRows,
    previous: AssetRecord,
    reviewer: string,
  ) => Promise<Response>,
) {
  const { request } = ctx;
  const who = writer(request, body);
  if (who instanceof Response) return who;
  return editDraftAsset(ctx, assetId, async (rows, previous) => {
    if (!previous) return fail(request, "Not in the draft", 404);
    if (previous.revision !== who.expected) return conflict(request);
    return edit(rows, previous, who.reviewer);
  });
}

function isIdempotentPut(
  previous: AssetRecord | undefined,
  asset: ArtworkAsset,
  expected: number | undefined,
): previous is AssetRecord {
  if (!previous || !sameJson(previous.asset, asset)) return false;
  return expected === undefined || previous.revision === expected;
}

function validatePutRevision(
  request: Request,
  previous: AssetRecord | undefined,
  assetId: string,
  expected: number | undefined,
): Response | null {
  if (!previous) return expected === undefined ? null : conflict(request);
  if (expected === undefined) {
    return bad(
      request,
      "asset-exists",
      `"${assetId}" is already in the draft; remove it first`,
    );
  }
  return previous.revision === expected ? null : conflict(request);
}

function validatePutState(
  request: Request,
  rows: DraftRows,
  previous: AssetRecord | undefined,
  assetId: string,
  asset: ArtworkAsset,
  expected: number | undefined,
): Response | null {
  if (!rows.seedImported && seedArtwork.some((a) => a.id === assetId)) {
    return bad(
      request,
      "asset-exists",
      `"${assetId}" is already in the bundled catalogue`,
    );
  }
  if (isIdempotentPut(previous, asset, expected)) {
    return json(request, {
      assetId,
      revision: previous.revision,
      draftRevision: rows.draftRevision,
      unchanged: true,
    });
  }
  const revisionError = validatePutRevision(
    request,
    previous,
    assetId,
    expected,
  );
  if (revisionError) return revisionError;
  if (previous && immutableFieldsChanged(previous.asset, asset)) {
    return bad(
      request,
      "immutable-field",
      "Provenance, identity, review, and withdrawal status cannot be edited in place",
    );
  }
  return null;
}

async function applyPutAsset(
  ctx: Ctx,
  rows: DraftRows,
  previous: AssetRecord | undefined,
  assetId: string,
  asset: ArtworkAsset,
  who: { reviewer: string; expected?: number },
): Promise<Response> {
  const { request, env } = ctx;
  const early = validatePutState(
    request,
    rows,
    previous,
    assetId,
    asset,
    who.expected,
  );
  if (early) return early;
  const problem = await entryProblem(rows, asset);
  if (problem) return bad(request, "asset-invalid", `${assetId}: ${problem}`);
  if (!previous || !sameJson(previous.asset.variants, asset.variants)) {
    const missing = await missingVariant(env, asset);
    if (missing) return bad(request, "asset-missing", missing);
  }
  return commitAsset(ctx, rows, assetId, previous, asset, who.reviewer, {
    action: previous ? "update" : "add",
    auditAction: previous
      ? "artwork.catalogue-update"
      : "artwork.catalogue-add",
  });
}

async function putAsset(ctx: Ctx, assetId: string, body: Body) {
  const { request } = ctx;
  const who = writer(request, body);
  if (who instanceof Response) return who;
  const asset = assetOf(body, assetId);
  if (!asset) return bad(request, "invalid-request", "Invalid artwork entry");
  return editDraftAsset(ctx, assetId, (rows, previous) =>
    applyPutAsset(ctx, rows, previous, assetId, asset, who),
  );
}

async function applyWithdrawalToggle(
  ctx: Ctx,
  rows: DraftRows,
  previous: AssetRecord,
  reviewer: string,
  withdrawing: boolean,
): Promise<Response> {
  const { request } = ctx;
  const { assetId } = previous;
  const currentlyWithdrawn = Boolean(previous.asset.withdrawn);
  if (withdrawing === currentlyWithdrawn) {
    return bad(
      request,
      withdrawing ? "already-withdrawn" : "not-withdrawn",
      withdrawing
        ? `"${assetId}" is already withdrawn`
        : `"${assetId}" is not withdrawn`,
    );
  }
  const next: ArtworkAsset = { ...previous.asset };
  if (withdrawing) next.withdrawn = true;
  else delete next.withdrawn;
  const problem = await entryProblem(rows, next);
  if (problem) return bad(request, "asset-invalid", `${assetId}: ${problem}`);
  return commitAsset(ctx, rows, assetId, previous, next, reviewer, {
    action: withdrawing ? "retire" : "reinstate",
    auditAction: withdrawing
      ? "artwork.catalogue-withdraw"
      : "artwork.catalogue-reinstate",
  });
}

function toggleWithdrawal(
  ctx: Ctx,
  assetId: string,
  body: Body,
  withdrawing: boolean,
) {
  return editExistingDraftAsset(
    ctx,
    assetId,
    body,
    (rows, previous, reviewer) =>
      applyWithdrawalToggle(ctx, rows, previous, reviewer, withdrawing),
  );
}

function deleteAsset(ctx: Ctx, assetId: string, body: Body) {
  return editExistingDraftAsset(
    ctx,
    assetId,
    body,
    (rows, previous, reviewer) =>
      commitAsset(ctx, rows, assetId, previous, null, reviewer, {
        action: "reset",
        auditAction: "artwork.catalogue-remove",
      }),
  );
}

type AssetHandler = (c: Ctx, id: string, b: Body) => Promise<Response>;

function selectAssetHandler(
  method: string,
  verb?: string,
): AssetHandler | "not-found" | "method-not-allowed" {
  if (verb === undefined) {
    if (method === "PUT") return putAsset;
    if (method === "DELETE") return deleteAsset;
    return "method-not-allowed";
  }
  if (verb === "withdraw" || verb === "reinstate") {
    return method === "POST"
      ? (c, id, b) => toggleWithdrawal(c, id, b, verb === "withdraw")
      : "method-not-allowed";
  }
  return "not-found";
}

/** PUT/DELETE `/assets/{id}` and POST `/assets/{id}/withdraw|reinstate`. */
export async function routeCatalogueAsset(
  ctx: Ctx,
  assetId: string,
  verb?: string,
): Promise<Response> {
  const { request } = ctx;
  const handler = selectAssetHandler(request.method, verb);
  if (handler === "not-found") return fail(request, "Not found", 404);
  if (handler === "method-not-allowed")
    return fail(request, "Method not allowed", 405);
  const body = await readBody(request, MAX_ASSET_BODY_BYTES);
  return body instanceof Response ? body : handler(ctx, assetId, body);
}
