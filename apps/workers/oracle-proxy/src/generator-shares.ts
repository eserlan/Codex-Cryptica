import {
  GENERATOR_SHARE_LIMITS,
  GeneratorShareCreateSchema,
  GeneratorShareSchema,
  GeneratorShareVisibilityPatchSchema,
  type GeneratorShare,
  type ShareModerationStatus,
} from "../../../../packages/schema/src/generator-share";
import { getCorsHeaders } from "./cors";
import type { Env } from "./env";
import {
  handleListPublicGeneratorShares,
  handlePublicGeneratorShareCounts,
  normalizeShareTitleSearch,
} from "./generator-shares-public";
import {
  authorizeManagementToken,
  generateShareId,
  getGeneratorShareKey,
  INITIAL_OPT_IN_MODERATION_STATUS,
  lookupActiveD1Share,
  publicShareResponse,
  randomSuffix,
  randomToken,
  readLegacyR2Share,
  recordD1View,
  shareJson,
  systemRandomBytes,
  tokenFromRequest,
  type ExecutionContextLike,
  type GeneratorShareEnv,
} from "./generator-shares-storage";
import { guardPublishAccess } from "./rate-limiting";
import { hashOwnerToken as hashToken } from "./template-directory-shared";

export { getGeneratorShareKey, normalizeShareTitleSearch };

interface GeneratorShareDependencies {
  randomBytes?: (length: number) => Uint8Array;
}

/** POST /api/generator-shares — creates an explicit, immutable share in D1. */
export async function handleCreateGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  deps: GeneratorShareDependencies = {},
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) {
    return shareJson(
      request,
      { error: { message: "Share storage is not configured" } },
      500,
    );
  }

  let share: GeneratorShare;
  let managementToken: string;
  let isPublic: boolean;
  let moderationStatus: ShareModerationStatus;
  try {
    const randomBytes = deps.randomBytes ?? systemRandomBytes;
    const payload = GeneratorShareCreateSchema.parse(await request.json());
    isPublic = Boolean(payload.isPublic);
    moderationStatus = isPublic ? INITIAL_OPT_IN_MODERATION_STATUS : "none";
    const shareId = generateShareId(
      payload.generatorId,
      payload.title,
      randomSuffix(randomBytes),
    );
    managementToken = randomToken(randomBytes);
    share = GeneratorShareSchema.parse({
      shareId,
      generatorId: payload.generatorId,
      title: payload.title,
      content: payload.content,
      metadata: payload.metadata,
      createdAt: new Date().toISOString(),
      isPublic,
      moderationStatus,
    });
    const serialised = JSON.stringify(share);
    const bytes = new TextEncoder().encode(serialised).byteLength;
    if (bytes > GENERATOR_SHARE_LIMITS.maxPayloadBytes) {
      return shareJson(
        request,
        { error: { message: "This result is too large to share." } },
        413,
      );
    }
  } catch {
    return shareJson(
      request,
      { error: { message: "Invalid share payload" } },
      400,
    );
  }

  try {
    const managementTokenHash = await hashToken(managementToken);
    await db
      .prepare(
        `INSERT INTO generator_shares (
          share_id,
          generator_id,
          title,
          title_search,
          content,
          metadata_json,
          theme,
          management_token_hash,
          created_at,
          view_count,
          is_public,
          moderation_status
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11)`,
      )
      .bind(
        share.shareId,
        share.generatorId,
        share.title,
        normalizeShareTitleSearch(share.title),
        share.content,
        JSON.stringify(share.metadata),
        share.metadata.theme ?? null,
        managementTokenHash,
        share.createdAt,
        isPublic ? 1 : 0,
        moderationStatus,
      )
      .run();
  } catch {
    return shareJson(
      request,
      { error: { message: "Share storage is unavailable" } },
      500,
    );
  }

  return shareJson(request, { share, managementToken }, 201);
}

/** GET /api/generator-shares/:shareId — public read-only snapshot (D1 first, R2 fallback). */
export async function handleGetGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  shareId: string,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  const d1 = await lookupActiveD1Share(request, env, shareId);
  if (d1.kind === "response") return d1.response;
  if (d1.kind === "active") {
    await recordD1View(request, d1.db, shareId, ctx);
    return publicShareResponse(d1.share);
  }

  const legacy = await readLegacyR2Share(env, shareId);
  if (!legacy) {
    return shareJson(request, { error: { message: "Share not found" } }, 404);
  }
  return publicShareResponse(legacy.share);
}

/** PATCH /api/generator-shares/:shareId — updates public gallery opt-in using the creator token. */
async function handlePatchGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  shareId: string,
): Promise<Response> {
  if (!env.ANSWER_AGGREGATES) {
    return shareJson(
      request,
      { error: { message: "Share storage is not configured" } },
      500,
    );
  }

  const d1 = await lookupActiveD1Share(request, env, shareId);
  if (d1.kind === "response") return d1.response;
  if (d1.kind !== "active") {
    return shareJson(request, { error: { message: "Share not found" } }, 404);
  }

  const authError = await authorizeManagementToken(
    request,
    tokenFromRequest(request),
    d1.managementTokenHash,
  );
  if (authError) return authError;

  let isPublic: boolean;
  try {
    isPublic = GeneratorShareVisibilityPatchSchema.parse(
      await request.json(),
    ).isPublic;
  } catch {
    return shareJson(
      request,
      { error: { message: "Invalid visibility payload" } },
      400,
    );
  }

  const targetNonHiddenStatus: ShareModerationStatus = isPublic
    ? INITIAL_OPT_IN_MODERATION_STATUS
    : "none";

  // Atomically preserve admin-hidden moderation_status at SQL update time so
  // concurrent moderation between read and write cannot be overwritten.
  const updateRes = (await d1.db
    .prepare(
      `UPDATE generator_shares
       SET is_public = ?1,
           moderation_status = CASE
             WHEN moderation_status = 'hidden' THEN 'hidden'
             ELSE ?2
           END
       WHERE share_id = ?3 AND revoked_at IS NULL`,
    )
    .bind(isPublic ? 1 : 0, targetNonHiddenStatus, shareId)
    .run()) as { meta?: { changes?: number } } | undefined;

  if (updateRes?.meta?.changes === 0) {
    return shareJson(request, { error: { message: "Share not found" } }, 404);
  }

  const { results } = await d1.db
    .prepare(
      `SELECT is_public, moderation_status
       FROM generator_shares
       WHERE share_id = ?1 AND revoked_at IS NULL
       LIMIT 1`,
    )
    .bind(shareId)
    .all<{ is_public: number; moderation_status: ShareModerationStatus }>();

  const committed = results[0];
  if (!committed) {
    return shareJson(request, { error: { message: "Share not found" } }, 404);
  }

  return shareJson(request, {
    shareId,
    isPublic: Boolean(committed.is_public),
    moderationStatus: committed.moderation_status ?? "none",
  });
}

/** DELETE /api/generator-shares/:shareId — revokes a share with its private token. */
export async function handleDeleteGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  shareId: string,
): Promise<Response> {
  if (!env.ANSWER_AGGREGATES && !env.BUCKET) {
    return shareJson(
      request,
      { error: { message: "Share storage is not configured" } },
      500,
    );
  }

  const token = tokenFromRequest(request);
  const d1 = await lookupActiveD1Share(request, env, shareId);
  if (d1.kind === "response") return d1.response;
  if (d1.kind === "active") {
    const authError = await authorizeManagementToken(
      request,
      token,
      d1.managementTokenHash,
    );
    if (authError) return authError;
    await d1.db
      .prepare(
        `UPDATE generator_shares
       SET revoked_at = ?1
       WHERE share_id = ?2 AND revoked_at IS NULL`,
      )
      .bind(new Date().toISOString(), shareId)
      .run();
    return shareJson(request, { revoked: true });
  }

  const legacy = await readLegacyR2Share(env, shareId);
  if (!legacy) {
    return shareJson(request, { error: { message: "Share not found" } }, 404);
  }
  const authError = await authorizeManagementToken(
    request,
    token,
    legacy.managementTokenHash,
  );
  if (authError) return authError;
  await env.BUCKET.delete(getGeneratorShareKey(shareId));
  return shareJson(request, { revoked: true });
}

function methodNotAllowedResponse(request: Request, env: Env): Response {
  return new Response("Method not allowed", {
    status: 405,
    headers: getCorsHeaders(request.headers, env),
  });
}

function dispatchShareItemRequest(
  request: Request,
  env: Env,
  shareId: string,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  if (request.method === "GET") {
    return handleGetGeneratorShare(request, env, shareId, ctx);
  }
  if (request.method === "PATCH") {
    return handlePatchGeneratorShare(request, env, shareId);
  }
  if (request.method === "DELETE") {
    return handleDeleteGeneratorShare(request, env, shareId);
  }
  return Promise.resolve(methodNotAllowedResponse(request, env));
}

function dispatchShareCollectionRequest(
  request: Request,
  env: Env,
  pathname: string,
  ctx?: ExecutionContextLike,
): Promise<Response> | null {
  if (pathname === "/api/generator-shares") {
    return request.method === "POST"
      ? handleCreateGeneratorShare(request, env)
      : Promise.resolve(methodNotAllowedResponse(request, env));
  }
  // Match literal public endpoints before splitting :shareId ("public" matches the slug regex).
  if (pathname === "/api/generator-shares/public/counts") {
    return request.method === "GET"
      ? handlePublicGeneratorShareCounts(request, env, ctx)
      : Promise.resolve(methodNotAllowedResponse(request, env));
  }
  if (pathname === "/api/generator-shares/public") {
    return request.method === "GET"
      ? handleListPublicGeneratorShares(request, env)
      : Promise.resolve(methodNotAllowedResponse(request, env));
  }
  return null;
}

export async function handleGeneratorSharesRoute(
  request: Request,
  env: Env,
  pathname: string,
  ctx?: ExecutionContextLike,
): Promise<Response | null> {
  if (
    pathname !== "/api/generator-shares" &&
    !pathname.startsWith("/api/generator-shares/")
  ) {
    return null;
  }
  const isPublicRead =
    pathname.startsWith("/api/generator-shares/") && request.method === "GET";
  const guardResponse = await guardPublishAccess(
    request,
    env,
    pathname,
    isPublicRead,
  );
  if (guardResponse) return guardResponse;

  const collectionResponse = dispatchShareCollectionRequest(
    request,
    env,
    pathname,
    ctx,
  );
  if (collectionResponse) return collectionResponse;

  const parts = pathname.split("/");
  const shareId = parts.length === 4 ? parts[3] : undefined;
  if (!shareId || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(shareId)) {
    return new Response("Not found", { status: 404 });
  }
  return dispatchShareItemRequest(request, env, shareId, ctx);
}
