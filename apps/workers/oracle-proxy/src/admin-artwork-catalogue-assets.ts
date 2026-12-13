import {
  artworkAssetProblem,
  compileArtworkVocabulary,
  withArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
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
  type DraftRows,
} from "./admin-artwork-vocabulary-store";
import { json } from "./cloud-backup-http";

/**
 * Catalogue entries the artwork studio adds to the next vocabulary release,
 * under /api/admin/artwork/vocabulary/assets/{id}. The router has checked the
 * admin token.
 *
 *   PUT    /assets/{id}   add one entry; both variant objects must be in R2
 *   DELETE /assets/{id}   take it out of the draft (published releases keep it)
 *
 * An entry is never edited in place: remove it and add it again. Tags are
 * edited with the tag routes, like any seed asset.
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

async function commitAsset(
  ctx: Ctx,
  rows: DraftRows,
  assetId: string,
  previous: AssetRecord | undefined,
  next: ArtworkAsset | null,
  reviewer: string,
) {
  const { request, env, db, now } = ctx;
  const at = now().toISOString();
  const record: AssetRecord | null = next && {
    assetId,
    version: next.version,
    asset: next,
    revision: 1,
    updatedAt: at,
    updatedBy: reviewer,
  };
  const introduced = await introducedErrors(
    rows,
    withAsset(rows, assetId, record),
  );
  if (introduced.length) return issueResponse(request, introduced);
  const written = await writeAsset(
    db,
    { previous, assetId, next, draftRevision: rows.draftRevision },
    reviewer,
    at,
  );
  if (!written) return conflict(request);
  const audited = await appendAuditEntry(env, {
    action: next ? "artwork.catalogue-add" : "artwork.catalogue-remove",
    target: { kind: "artwork", id: `asset:${assetId}` },
    actor: reviewer,
  });
  return json(request, {
    assetId,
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

async function putAsset(ctx: Ctx, assetId: string, body: Body) {
  const { request, env } = ctx;
  const who = writer(request, body);
  if (who instanceof Response) return who;
  const asset = assetOf(body, assetId);
  if (!asset) return bad(request, "invalid-request", "Invalid artwork entry");
  if (seedArtwork.some((a) => a.id === assetId))
    return bad(
      request,
      "asset-exists",
      `"${assetId}" is already in the bundled catalogue`,
    );
  return editDraftAsset(ctx, assetId, async (rows, previous) => {
    // A retry of the same entry succeeds without writing again.
    if (previous && sameJson(previous.asset, asset))
      return json(request, {
        assetId,
        draftRevision: rows.draftRevision,
        unchanged: true,
      });
    if (previous)
      return bad(
        request,
        "asset-exists",
        `"${assetId}" is already in the draft; remove it first`,
      );
    const problem = await entryProblem(rows, asset);
    if (problem) return bad(request, "asset-invalid", `${assetId}: ${problem}`);
    const missing = await missingVariant(env, asset);
    if (missing) return bad(request, "asset-missing", missing);
    return commitAsset(ctx, rows, assetId, undefined, asset, who.reviewer);
  });
}

async function deleteAsset(ctx: Ctx, assetId: string, body: Body) {
  const { request } = ctx;
  const who = writer(request, body);
  if (who instanceof Response) return who;
  return editDraftAsset(ctx, assetId, async (rows, previous) => {
    if (!previous) return fail(request, "Not in the draft", 404);
    if (previous.revision !== who.expected) return conflict(request);
    return commitAsset(ctx, rows, assetId, previous, null, who.reviewer);
  });
}

/** PUT or DELETE one draft asset. The id shape is checked by the caller. */
export async function routeCatalogueAsset(
  ctx: Ctx,
  assetId: string,
): Promise<Response> {
  const { request } = ctx;
  const handler =
    request.method === "PUT"
      ? putAsset
      : request.method === "DELETE"
        ? deleteAsset
        : null;
  if (!handler) return fail(request, "Method not allowed", 405);
  const body = await readBody(request, MAX_ASSET_BODY_BYTES);
  return body instanceof Response ? body : handler(ctx, assetId, body);
}
