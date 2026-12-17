import {
  MAX_GENERATOR_SHARE_ID_LENGTH,
  GeneratorShareSchema,
  type GeneratorShare,
  type ShareModerationStatus,
} from "../../../../packages/schema/src/generator-share";
import type { D1DatabaseLike } from "./answer-aggregates";
import {
  hashOwnerToken as hashToken,
  readJson,
} from "./template-directory-shared";

export interface GeneratorShareEnv {
  BUCKET?: any;
  ANSWER_AGGREGATES?: D1DatabaseLike;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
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
  is_public?: number;
  moderation_status?: ShareModerationStatus;
}

const PREFIX = "generator-shares/";
// Revocation must take effect for the next request. A public response cache
// could otherwise continue serving a deleted or revoked snapshot.
const CACHE_CONTROL = "no-store";
const OG_PREVIEW_HEADER = "X-Codex-Share-Og";

// Locked Decision #1b: Opt-in shares enter the public gallery immediately.
export const INITIAL_OPT_IN_MODERATION_STATUS: ShareModerationStatus =
  "approved";

export function getGeneratorShareKey(shareId: string): string {
  return `${PREFIX}${shareId}.json`;
}

export function shareJson(request: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": request.headers.get("Origin") || "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "Content-Type": "application/json",
    },
  });
}

export function publicShareResponse(share: GeneratorShare): Response {
  return new Response(JSON.stringify(share), {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json",
      "Cache-Control": CACHE_CONTROL,
      "X-Robots-Tag": "noindex, follow",
    },
  });
}

export function tokenFromRequest(request: Request): string | null {
  const value = request.headers.get("Authorization");
  if (!value) return null;
  return value.startsWith("Bearer ") ? value.slice(7).trim() : value.trim();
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

export function generateShareId(
  generatorId: string,
  title: string,
  randomSuffixValue: string,
): string {
  const generatorSlug = generatorId.replace("/", "-");
  const rawTitleSlug = slugify(title) || "result";
  const reserved = generatorSlug.length + randomSuffixValue.length + 2;
  const maxTitleLen = Math.max(1, MAX_GENERATOR_SHARE_ID_LENGTH - reserved);
  const titleSlug =
    rawTitleSlug.slice(0, maxTitleLen).replace(/-+$/, "") || "r";
  return [generatorSlug, titleSlug, randomSuffixValue].join("-");
}

export function systemRandomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function randomSuffix(
  randomBytes: (length: number) => Uint8Array,
): string {
  const bytes = randomBytes(3);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomToken(
  randomBytes: (length: number) => Uint8Array,
): string {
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
      isPublic: boolean;
      moderationStatus: ShareModerationStatus;
    }
> {
  const { results } = await db
    .prepare(
      `SELECT share_id, generator_id, title, content, metadata_json, created_at, revoked_at, management_token_hash, is_public, moderation_status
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
    const isPublic =
      row.is_public !== undefined ? Boolean(row.is_public) : false;
    const moderationStatus: ShareModerationStatus =
      row.moderation_status ??
      (isPublic ? INITIAL_OPT_IN_MODERATION_STATUS : "none");
    const share = GeneratorShareSchema.parse({
      shareId: row.share_id,
      generatorId: row.generator_id,
      title: row.title,
      content: row.content,
      metadata: JSON.parse(row.metadata_json),
      createdAt: row.created_at,
      isPublic,
      moderationStatus,
    });
    return {
      status: "active",
      share,
      managementTokenHash: row.management_token_hash,
      isPublic,
      moderationStatus,
    };
  } catch {
    return { status: "missing" };
  }
}

export async function lookupActiveD1Share(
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
      isPublic: boolean;
      moderationStatus: ShareModerationStatus;
    }
> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) return { kind: "missing" };
  const result = await readD1Share(db, shareId);
  if (result.status === "revoked") {
    return {
      kind: "response",
      response: shareJson(
        request,
        { error: { message: "Share not found" } },
        404,
      ),
    };
  }
  if (result.status === "active") {
    return {
      kind: "active",
      db,
      share: result.share,
      managementTokenHash: result.managementTokenHash,
      isPublic: result.isPublic,
      moderationStatus: result.moderationStatus,
    };
  }
  return { kind: "missing" };
}

export async function readLegacyR2Share(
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

export async function recordD1View(
  request: Request,
  db: D1DatabaseLike,
  shareId: string,
  ctx?: ExecutionContextLike,
): Promise<void> {
  if (
    request.headers.get(OG_PREVIEW_HEADER) === "1" ||
    new URL(request.url).searchParams.get("preview") === "1"
  ) {
    return;
  }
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

export async function authorizeManagementToken(
  request: Request,
  token: string | null,
  expectedHash: string,
): Promise<Response | null> {
  if (!token || !constantTimeEqual(expectedHash, await hashToken(token))) {
    return shareJson(
      request,
      { error: { message: "Invalid management token" } },
      401,
    );
  }
  return null;
}
