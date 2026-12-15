import {
  GENERATOR_SHARE_LIMITS,
  GeneratorShareCreateSchema,
  GeneratorShareSchema,
  type GeneratorShare,
} from "../../../../packages/schema/src/generator-share";
import type { D1DatabaseLike } from "./answer-aggregates";
import { getCorsHeaders, isOriginAllowed } from "./cors";
import type { Env } from "./env";
import { enforcePublishRateLimit } from "./rate-limiting";
import {
  hashOwnerToken as hashToken,
  readJson,
} from "./template-directory-shared";

interface GeneratorShareEnv {
  BUCKET?: any;
  ANSWER_AGGREGATES?: D1DatabaseLike;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

interface GeneratorShareDependencies {
  randomBytes?: (length: number) => Uint8Array;
}

interface GeneratorShareRow {
  share_id: string;
  generator_id: string;
  title: string;
  content: string;
  metadata_json: string;
  created_at: string;
  revoked_at: string | null;
  management_token_hash: string;
}

const PREFIX = "generator-shares/";
// Revocation must take effect for the next request. A public response cache
// could otherwise continue serving a deleted or revoked snapshot.
const CACHE_CONTROL = "no-store";
const OG_PREVIEW_HEADER = "X-Codex-Share-Og";

export function getGeneratorShareKey(shareId: string): string {
  return `${PREFIX}${shareId}.json`;
}

function json(request: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": request.headers.get("Origin") || "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Content-Type": "application/json",
    },
  });
}

function publicShareResponse(share: GeneratorShare): Response {
  return new Response(JSON.stringify(share), {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json",
      "Cache-Control": CACHE_CONTROL,
      "X-Robots-Tag": "noindex, follow",
    },
  });
}

function tokenFromRequest(request: Request): string | null {
  const value = request.headers.get("Authorization");
  if (!value) return null;
  return value.startsWith("Bearer ") ? value.slice(7).trim() : value.trim();
}

export function normalizeShareTitleSearch(value: string): string {
  return value.normalize("NFC").toLowerCase();
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const MAX_SHARE_ID_LENGTH = 256;

function generateShareId(
  generatorId: string,
  title: string,
  randomSuffix: string,
): string {
  const generatorSlug = generatorId.replace("/", "-");
  const rawTitleSlug = slugify(title) || "result";
  const reserved = generatorSlug.length + randomSuffix.length + 2;
  const maxTitleLen = Math.max(1, MAX_SHARE_ID_LENGTH - reserved);
  const titleSlug =
    rawTitleSlug.slice(0, maxTitleLen).replace(/-+$/, "") || "r";
  return [generatorSlug, titleSlug, randomSuffix].join("-");
}

function systemRandomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

function randomSuffix(randomBytes: (length: number) => Uint8Array): string {
  const bytes = randomBytes(3);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomToken(randomBytes: (length: number) => Uint8Array): string {
  const bytes = randomBytes(32);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function readD1Share(
  db: D1DatabaseLike,
  shareId: string,
): Promise<
  | { status: "missing" }
  | { status: "revoked" }
  | {
      status: "active";
      share: GeneratorShare;
      managementTokenHash: string;
    }
> {
  const { results } = await db
    .prepare(
      `SELECT share_id, generator_id, title, content, metadata_json, created_at, revoked_at, management_token_hash
       FROM generator_shares
       WHERE share_id = ?1
       LIMIT 1`,
    )
    .bind(shareId)
    .all<GeneratorShareRow>();
  const row = results[0];
  if (!row) return { status: "missing" };
  if (row.revoked_at !== null && row.revoked_at !== undefined) {
    return { status: "revoked" };
  }
  try {
    const share = GeneratorShareSchema.parse({
      shareId: row.share_id,
      generatorId: row.generator_id,
      title: row.title,
      content: row.content,
      metadata: JSON.parse(row.metadata_json),
      createdAt: row.created_at,
    });
    return {
      status: "active",
      share,
      managementTokenHash: row.management_token_hash,
    };
  } catch {
    return { status: "missing" };
  }
}

async function readLegacyR2Share(
  env: GeneratorShareEnv,
  shareId: string,
): Promise<{ share: GeneratorShare; managementTokenHash: string } | null> {
  const object = await env.BUCKET?.get(getGeneratorShareKey(shareId));
  if (!object) return null;
  try {
    const share = GeneratorShareSchema.parse(await readJson(object));
    const managementTokenHash = object.customMetadata?.managementTokenHash;
    if (typeof managementTokenHash !== "string") return null;
    return { share, managementTokenHash };
  } catch {
    return null;
  }
}

async function recordD1View(
  request: Request,
  db: D1DatabaseLike,
  shareId: string,
  ctx?: ExecutionContextLike,
): Promise<void> {
  if (request.headers.get(OG_PREVIEW_HEADER) === "1") return;
  const update = db
    .prepare(
      `UPDATE generator_shares
       SET view_count = view_count + 1, last_viewed_at = ?1
       WHERE share_id = ?2 AND revoked_at IS NULL`,
    )
    .bind(new Date().toISOString(), shareId)
    .run()
    .catch((error) => {
      console.warn("[generator-shares] Failed to increment view count", error);
    });
  if (ctx?.waitUntil) {
    ctx.waitUntil(update);
  } else {
    await update;
  }
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function authorizeManagementToken(
  request: Request,
  token: string | null,
  expectedHash: string,
): Promise<Response | null> {
  if (!token || !constantTimeEqual(expectedHash, await hashToken(token))) {
    return json(
      request,
      { error: { message: "Invalid management token" } },
      401,
    );
  }
  return null;
}

/** POST /api/generator-shares — creates an explicit, immutable share in D1. */
export async function handleCreateGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  deps: GeneratorShareDependencies = {},
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) {
    return json(
      request,
      { error: { message: "Share storage is not configured" } },
      500,
    );
  }

  let share: GeneratorShare;
  let managementToken: string;
  try {
    const randomBytes = deps.randomBytes ?? systemRandomBytes;
    const payload = GeneratorShareCreateSchema.parse(await request.json());
    const shareId = generateShareId(
      payload.generatorId,
      payload.title,
      randomSuffix(randomBytes),
    );
    managementToken = randomToken(randomBytes);
    share = GeneratorShareSchema.parse({
      shareId,
      ...payload,
      createdAt: new Date().toISOString(),
    });
    const serialised = JSON.stringify(share);
    const bytes = new TextEncoder().encode(serialised).byteLength;
    if (bytes > GENERATOR_SHARE_LIMITS.maxPayloadBytes) {
      return json(
        request,
        { error: { message: "This result is too large to share." } },
        413,
      );
    }
  } catch {
    return json(request, { error: { message: "Invalid share payload" } }, 400);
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
          view_count
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0)`,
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
      )
      .run();
  } catch {
    return json(
      request,
      { error: { message: "Share storage is unavailable" } },
      500,
    );
  }

  return json(request, { share, managementToken }, 201);
}

async function lookupActiveD1Share(
  request: Request,
  env: GeneratorShareEnv,
  shareId: string,
): Promise<
  | { kind: "missing" }
  | { kind: "response"; response: Response }
  | {
      kind: "active";
      db: D1DatabaseLike;
      share: GeneratorShare;
      managementTokenHash: string;
    }
> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) return { kind: "missing" };
  const result = await readD1Share(db, shareId);
  if (result.status === "revoked") {
    return {
      kind: "response",
      response: json(request, { error: { message: "Share not found" } }, 404),
    };
  }
  if (result.status === "active") {
    return {
      kind: "active",
      db,
      share: result.share,
      managementTokenHash: result.managementTokenHash,
    };
  }
  return { kind: "missing" };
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
    return json(request, { error: { message: "Share not found" } }, 404);
  }
  return publicShareResponse(legacy.share);
}

/** DELETE /api/generator-shares/:shareId — revokes a share with its private token. */
export async function handleDeleteGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  shareId: string,
): Promise<Response> {
  if (!env.ANSWER_AGGREGATES && !env.BUCKET) {
    return json(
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
    return json(request, { revoked: true });
  }

  const legacy = await readLegacyR2Share(env, shareId);
  if (!legacy) {
    return json(request, { error: { message: "Share not found" } }, 404);
  }
  const authError = await authorizeManagementToken(
    request,
    token,
    legacy.managementTokenHash,
  );
  if (authError) return authError;
  await env.BUCKET.delete(getGeneratorShareKey(shareId));
  return json(request, { revoked: true });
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
  const origin = request.headers.get("Origin") || "";
  const isPublicRead =
    pathname.startsWith("/api/generator-shares/") && request.method === "GET";
  if (!isPublicRead && !isOriginAllowed(origin, env)) {
    return new Response("Forbidden", {
      status: 403,
      headers: getCorsHeaders(request.headers, env),
    });
  }
  const rateLimitResponse = await enforcePublishRateLimit(
    request,
    env,
    pathname,
  );
  if (rateLimitResponse) return rateLimitResponse;

  if (pathname === "/api/generator-shares") {
    if (request.method === "POST")
      return handleCreateGeneratorShare(request, env);
    return new Response("Method not allowed", {
      status: 405,
      headers: getCorsHeaders(request.headers, env),
    });
  }

  const parts = pathname.split("/");
  const shareId = parts.length === 4 ? parts[3] : undefined;
  if (!shareId || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(shareId)) {
    return new Response("Not found", { status: 404 });
  }
  if (request.method === "GET")
    return handleGetGeneratorShare(request, env, shareId, ctx);
  if (request.method === "DELETE")
    return handleDeleteGeneratorShare(request, env, shareId);
  return new Response("Method not allowed", {
    status: 405,
    headers: getCorsHeaders(request.headers, env),
  });
}
