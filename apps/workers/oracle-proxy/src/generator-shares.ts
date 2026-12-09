import {
  GENERATOR_SHARE_LIMITS,
  GeneratorShareCreateSchema,
  GeneratorShareSchema,
  type GeneratorShare,
} from "../../../../packages/schema/src/generator-share";
import {
  hashOwnerToken as hashToken,
  readJson,
} from "./template-directory-shared";
import { getCorsHeaders, isOriginAllowed } from "./cors";
import { enforcePublishRateLimit } from "./rate-limiting";
import type { Env } from "./env";

interface GeneratorShareEnv {
  BUCKET?: any;
}

interface GeneratorShareDependencies {
  randomBytes?: (length: number) => Uint8Array;
}

const PREFIX = "generator-shares/";
// Revocation must take effect for the next request. A public response cache
// could otherwise continue serving a deleted snapshot after the R2 object is
// gone.
const CACHE_CONTROL = "no-store";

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

function tokenFromRequest(request: Request): string | null {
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

function generateShareId(
  generatorId: string,
  title: string,
  randomSuffix: string,
): string {
  const generatorSlug = generatorId.replace("/", "-");
  const titleSlug = slugify(title) || "result";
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

async function readShare(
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

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

/** POST /api/generator-shares — creates an explicit, immutable share. */
export async function handleCreateGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  deps: GeneratorShareDependencies = {},
): Promise<Response> {
  if (!env.BUCKET) {
    return json(
      request,
      { error: { message: "Share storage is not configured" } },
      500,
    );
  }

  try {
    const randomBytes = deps.randomBytes ?? systemRandomBytes;
    const payload = GeneratorShareCreateSchema.parse(await request.json());
    const shareId = generateShareId(
      payload.generatorId,
      payload.title,
      randomSuffix(randomBytes),
    );
    const managementToken = randomToken(randomBytes);
    const share = GeneratorShareSchema.parse({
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

    await env.BUCKET.put(getGeneratorShareKey(shareId), serialised, {
      httpMetadata: {
        contentType: "application/json",
        cacheControl: CACHE_CONTROL,
      },
      customMetadata: { managementTokenHash: await hashToken(managementToken) },
    });

    return json(request, { share, managementToken }, 201);
  } catch {
    return json(request, { error: { message: "Invalid share payload" } }, 400);
  }
}

/** GET /api/generator-shares/:shareId — public read-only snapshot. */
export async function handleGetGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  shareId: string,
): Promise<Response> {
  const result = await readShare(env, shareId);
  if (!result)
    return json(request, { error: { message: "Share not found" } }, 404);
  return new Response(JSON.stringify(result.share), {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json",
      "Cache-Control": CACHE_CONTROL,
      "X-Robots-Tag": "noindex, follow",
    },
  });
}

/** DELETE /api/generator-shares/:shareId — revokes a share with its private token. */
export async function handleDeleteGeneratorShare(
  request: Request,
  env: GeneratorShareEnv,
  shareId: string,
): Promise<Response> {
  if (!env.BUCKET)
    return json(
      request,
      { error: { message: "Share storage is not configured" } },
      500,
    );
  const result = await readShare(env, shareId);
  if (!result)
    return json(request, { error: { message: "Share not found" } }, 404);
  const token = tokenFromRequest(request);
  if (
    !token ||
    !constantTimeEqual(result.managementTokenHash, await hashToken(token))
  ) {
    return json(
      request,
      { error: { message: "Invalid management token" } },
      401,
    );
  }
  await env.BUCKET.delete(getGeneratorShareKey(shareId));
  return json(request, { revoked: true });
}

export async function handleGeneratorSharesRoute(
  request: Request,
  env: Env,
  pathname: string,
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

  const shareId = pathname.split("/")[3];
  if (!shareId || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(shareId)) {
    return new Response("Not found", { status: 404 });
  }
  if (request.method === "GET")
    return handleGetGeneratorShare(request, env, shareId);
  if (request.method === "DELETE")
    return handleDeleteGeneratorShare(request, env, shareId);
  return new Response("Method not allowed", {
    status: 405,
    headers: getCorsHeaders(request.headers, env),
  });
}
