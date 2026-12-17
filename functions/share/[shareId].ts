/**
 * Cloudflare Pages Function for `/share/:shareId` Open Graph & Twitter metadata (#5966).
 *
 * Reads immutable public share snapshots from R2 (`env.BUCKET`) — or falls back
 * to the `oracle-proxy` worker API (sending `X-Codex-Share-Og: 1` so preview
 * fetches do not inflate D1 view counts) when no R2 binding is present or R2
 * misses — and rewrites `<head>` social tags before returning the static SPA
 * fallback HTML.
 *
 * Fail-open: any missing snapshot, timeout, malformed JSON, or upstream error
 * preserves the origin response untouched (with `no-store` and `noindex`).
 */

import {
  injectShareOgIntoHtml,
  resolveShareOgMetadata,
  type ShareOgInput,
} from "../../packages/schema/src/generator-share-og";
import { MAX_GENERATOR_SHARE_ID_LENGTH } from "../../packages/schema/src/generator-share";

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

async function loadShareSnapshot(
  shareId: string,
  env: Env,
  fetcher: typeof fetch,
  proxyOrigin: string,
): Promise<ShareOgInput | null> {
  if (env.BUCKET) {
    try {
      const object = await env.BUCKET.get(`${SHARE_KEY_PREFIX}${shareId}.json`);
      if (object) {
        return parseShareSnapshot(JSON.parse(await object.text()));
      }
    } catch {
      // Fall through to oracle-proxy D1 lookup on R2 error or miss.
    }
  }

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
    if (!res.ok) return null;
    return parseShareSnapshot(await res.json());
  } catch {
    return null;
  }
}

function withShareHeaders(
  base: Response,
  body: string | ReadableStream<Uint8Array> | null,
  bodyChanged: boolean,
): Response {
  const headers = new Headers(base.headers);
  if (bodyChanged) {
    headers.delete("content-length");
    headers.delete("etag");
  }
  headers.set("cache-control", "no-store");
  headers.set("x-robots-tag", "noindex, follow");
  return new Response(body, {
    status: base.status,
    statusText: base.statusText,
    headers,
  });
}

function isHtmlOkResponse(response: Response): boolean {
  const contentType = response.headers.get("content-type") ?? "";
  return (
    response.status === 200 && contentType.toLowerCase().includes("text/html")
  );
}

async function handleShareHtmlGet(
  context: ShareRouteContext,
  shareId: string,
  response: Response,
  fetcher: typeof fetch,
  proxyOrigin: string,
): Promise<Response> {
  const share = await loadShareSnapshot(
    shareId,
    context.env,
    fetcher,
    proxyOrigin,
  );
  if (!share) {
    return withShareHeaders(response, response.body, false);
  }

  let html: string;
  try {
    html = await response.text();
  } catch {
    return withShareHeaders(response, response.body, false);
  }

  try {
    const origin = new URL(context.request.url).origin;
    const ogMeta = resolveShareOgMetadata(share, origin);
    const updated = injectShareOgIntoHtml(html, ogMeta);
    return withShareHeaders(response, updated, updated !== html);
  } catch {
    return withShareHeaders(response, html, false);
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
    const shareId = extractShareId(context);
    if (!shareId || !isHtmlOkResponse(response)) return response;

    const method = context.request.method.toUpperCase();
    if (method === "HEAD") {
      return withShareHeaders(response, null, false);
    }
    if (method !== "GET") {
      return response;
    }

    return handleShareHtmlGet(context, shareId, response, fetcher, proxyOrigin);
  };
}

export const onRequest = createOnRequest();
