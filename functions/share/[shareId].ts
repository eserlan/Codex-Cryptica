/**
 * Cloudflare Pages Function for `/share/:shareId` Open Graph & Twitter metadata (#5966).
 *
 * Queries the D1-first `oracle-proxy` worker API (sending `X-Codex-Share-Og: 1`
 * so preview fetches do not inflate D1 view counts) so active/revoked status
 * is authoritative, falling back to direct R2 (`env.BUCKET`) only if the proxy
 * errors, and rewrites `<head>` social tags before returning the static SPA
 * fallback HTML.
 *
 * Fail-open: any missing snapshot, timeout, malformed JSON, or upstream error
 * preserves the origin response untouched (with `no-store` and `noindex`).
 */

import {
  MAX_GENERATOR_SHARE_ID_LENGTH,
  injectShareOgIntoHtml,
  resolveShareOgMetadata,
  type ShareOgInput,
} from "../../packages/schema/src/generator-share-og";

interface R2ObjectBodyLike {
  text(): Promise<string>;
}

interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
}

interface Env {
  BUCKET?: R2BucketLike;
}

interface ShareRouteContext {
  request: Request;
  env: Env;
  params?: { shareId?: string | string[] };
  next: () => Promise<Response>;
}

export type SharePagesFunction = (
  context: ShareRouteContext,
) => Promise<Response>;

const SHARE_KEY_PREFIX = "generator-shares/";
const SAFE_SHARE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const PROXY_ORIGIN = "https://oracle-proxy.espen-erlandsen.workers.dev";
const PROXY_TIMEOUT_MS = 1500;

function extractShareId(context: ShareRouteContext): string | null {
  const param = context.params?.shareId;
  const candidate = Array.isArray(param) ? param[0] : param;
  if (
    typeof candidate !== "string" ||
    candidate.length === 0 ||
    candidate.length > MAX_GENERATOR_SHARE_ID_LENGTH ||
    candidate.toLowerCase() === "public" ||
    !SAFE_SHARE_ID.test(candidate)
  ) {
    return null;
  }
  return candidate;
}

function parseShareSnapshot(raw: unknown): ShareOgInput | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (
    typeof record.shareId !== "string" ||
    typeof record.generatorId !== "string" ||
    typeof record.title !== "string"
  ) {
    return null;
  }
  const rawMetadata = record.metadata;
  const metadata =
    rawMetadata && typeof rawMetadata === "object"
      ? (rawMetadata as ShareOgInput["metadata"])
      : undefined;
  return {
    shareId: record.shareId,
    generatorId: record.generatorId,
    title: record.title,
    createdAt:
      typeof record.createdAt === "string" ? record.createdAt : undefined,
    metadata,
  };
}

type ShareLoadResult =
  | { kind: "found"; share: ShareOgInput }
  | { kind: "not-found" }
  | { kind: "error" };

async function loadShareFromBucket(
  shareId: string,
  bucket?: R2BucketLike,
): Promise<ShareOgInput | null> {
  if (!bucket) return null;
  try {
    const object = await bucket.get(`${SHARE_KEY_PREFIX}${shareId}.json`);
    if (!object) return null;
    return parseShareSnapshot(JSON.parse(await object.text()));
  } catch {
    return null;
  }
}

async function loadShareFromProxy(
  shareId: string,
  fetcher: typeof fetch,
  proxyOrigin: string,
): Promise<ShareLoadResult> {
  try {
    const timeoutSignal =
      typeof AbortSignal !== "undefined" &&
      typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(PROXY_TIMEOUT_MS)
        : undefined;
    const res = await fetcher(
      `${proxyOrigin}/api/generator-shares/${encodeURIComponent(shareId)}`,
      {
        headers: {
          Accept: "application/json",
          "X-Codex-Share-Og": "1",
        },
        ...(timeoutSignal ? { signal: timeoutSignal } : {}),
      },
    );
    if (res.status === 404 || res.status === 410) {
      return { kind: "not-found" };
    }
    if (!res.ok) return { kind: "error" };
    const parsed = parseShareSnapshot(await res.json());
    return parsed ? { kind: "found", share: parsed } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

async function loadShareSnapshot(
  shareId: string,
  env: Env,
  fetcher: typeof fetch,
  proxyOrigin: string,
): Promise<ShareLoadResult> {
  const fromProxy = await loadShareFromProxy(shareId, fetcher, proxyOrigin);
  if (fromProxy.kind !== "error") return fromProxy;
  const fromBucket = await loadShareFromBucket(shareId, env.BUCKET);
  if (fromBucket) return { kind: "found", share: fromBucket };
  return fromProxy;
}

function withShareHeaders(
  base: Response,
  body: string | ReadableStream<Uint8Array> | null,
  bodyChanged: boolean,
  status: number,
): Response {
  const headers = new Headers(base.headers);
  if (bodyChanged) {
    headers.delete("content-length");
    headers.delete("etag");
  }
  headers.set("cache-control", "no-store");
  headers.set("x-robots-tag", "noindex, follow");
  return new Response(body, {
    status,
    headers,
  });
}

function isHtmlShellResponse(response: Response): boolean {
  const contentType = response.headers.get("content-type") ?? "";
  return (
    (response.status === 200 || response.status === 404) &&
    contentType.toLowerCase().includes("text/html")
  );
}

async function handleShareHtmlRequest(
  context: ShareRouteContext,
  shareId: string,
  method: "GET" | "HEAD",
  response: Response,
  fetcher: typeof fetch,
  proxyOrigin: string,
): Promise<Response> {
  const result = await loadShareSnapshot(
    shareId,
    context.env,
    fetcher,
    proxyOrigin,
  );
  if (result.kind === "not-found") {
    return withShareHeaders(
      response,
      method === "HEAD" ? null : response.body,
      false,
      404,
    );
  }
  if (result.kind === "error") {
    return withShareHeaders(
      response,
      method === "HEAD" ? null : response.body,
      false,
      200,
    );
  }
  if (method === "HEAD") {
    return withShareHeaders(response, null, true, 200);
  }

  let html: string;
  try {
    html = await response.text();
  } catch {
    return withShareHeaders(response, response.body, false, 200);
  }

  try {
    const origin = new URL(context.request.url).origin;
    const ogMeta = resolveShareOgMetadata(result.share, origin);
    const updated = injectShareOgIntoHtml(html, ogMeta);
    return withShareHeaders(response, updated, updated !== html, 200);
  } catch {
    return withShareHeaders(response, html, false, 200);
  }
}

export function createOnRequest(deps?: {
  fetch?: typeof fetch;
  proxyOrigin?: string;
}): SharePagesFunction {
  const fetcher = deps?.fetch ?? fetch;
  const proxyOrigin = deps?.proxyOrigin ?? PROXY_ORIGIN;

  return async (context) => {
    const response = await context.next();
    if (!isHtmlShellResponse(response)) return response;

    const method = context.request.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      return response;
    }

    const shareId = extractShareId(context);
    if (!shareId) {
      return withShareHeaders(
        response,
        method === "HEAD" ? null : response.body,
        false,
        404,
      );
    }

    return handleShareHtmlRequest(
      context,
      shareId,
      method,
      response,
      fetcher,
      proxyOrigin,
    );
  };
}

export const onRequest = createOnRequest();
