/**
 * Cloudflare Pages Function for `/shares` public gallery SSR HTML (#6235).
 *
 * Fetches the live public gallery page from `oracle-proxy`, injects crawler-
 * readable share links/titles/summaries and hydration JSON into `build/shares.html`,
 * and serves `Cache-Control: no-store` so withdrawn/unlisted shares disappear
 * immediately while keeping bare `/shares` `index, follow` and parameterised
 * `/shares?...` views `noindex, follow`.
 *
 * Fail-open: upstream errors still return HTTP 200 with valid head metadata,
 * an unavailable notice in `[data-shares-ssr]`, no hydration JSON, and `no-store`.
 */

import {
  MAX_GALLERY_RAW_ITEMS,
  SHARES_GALLERY_CANONICAL,
  injectSharesGalleryIntoHtml,
  isSafeShareId,
  type SharesGalleryHeadMeta,
  type SharesGalleryQuery,
  type SharesGalleryRawItem,
} from "../packages/schema/src/shares-gallery-html";

interface SharesRouteContext {
  request: Request;
  env: Record<string, unknown>;
  next: () => Promise<Response>;
}

export type SharesPagesFunction = (
  context: SharesRouteContext,
) => Promise<Response>;

const PROXY_ORIGIN = "https://oracle-proxy.espen-erlandsen.workers.dev";
const PROXY_TIMEOUT_MS = 1500;
const DEFAULT_GALLERY_LIMIT = 24;

const GALLERY_HEAD_BASE = {
  title: "Public Share Gallery | Codex Cryptica",
  description:
    "Browse generator results shared by the Codex Cryptica community.",
  canonicalUrl: SHARES_GALLERY_CANONICAL,
  image: "https://assets.codexcryptica.com/screenshots/feature-connect.jpg",
  imageAlt: "Codex Cryptica public share gallery",
  imageWidth: 1600,
  imageHeight: 1000,
} as const;

type GalleryLoadResult =
  | { kind: "ok"; items: SharesGalleryRawItem[]; cursor: string | null }
  | { kind: "error" };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function hasRewriteableHtml(response: Response): boolean {
  const isShellStatus = response.status === 200 || response.status === 404;
  if (!isShellStatus) return false;
  const contentType = response.headers.get("content-type") ?? "";
  return contentType.toLowerCase().includes("text/html");
}

function parseGalleryItem(raw: unknown): SharesGalleryRawItem | null {
  if (!isPlainRecord(raw)) return null;
  if (
    typeof raw.shareId !== "string" ||
    !isSafeShareId(raw.shareId) ||
    !isNonEmptyString(raw.generatorId) ||
    !isNonEmptyString(raw.title)
  ) {
    return null;
  }
  const hasValidPrimitives =
    typeof raw.createdAt === "string" &&
    typeof raw.viewCount === "number" &&
    Number.isFinite(raw.viewCount) &&
    typeof raw.featured === "boolean";
  if (!hasValidPrimitives || !isPlainRecord(raw.metadata)) return null;
  if (typeof raw.metadata.generatorPath !== "string") return null;

  return {
    shareId: raw.shareId,
    generatorId: raw.generatorId,
    title: raw.title,
    createdAt: raw.createdAt as string,
    viewCount: raw.viewCount as number,
    featured: raw.featured as boolean,
    metadata: raw.metadata as SharesGalleryRawItem["metadata"],
  };
}

function parseCursorValue(rawCursor: unknown): string | null | undefined {
  if (rawCursor === null || rawCursor === undefined) return null;
  return typeof rawCursor === "string" ? rawCursor : undefined;
}

function parseGalleryResponse(raw: unknown): GalleryLoadResult {
  if (!isPlainRecord(raw) || !Array.isArray(raw.items)) {
    return { kind: "error" };
  }
  const cursor = parseCursorValue(raw.cursor);
  if (cursor === undefined) return { kind: "error" };

  const items: SharesGalleryRawItem[] = [];
  for (const candidate of raw.items) {
    const parsed = parseGalleryItem(candidate);
    if (!parsed) continue;
    items.push(parsed);
    if (items.length >= MAX_GALLERY_RAW_ITEMS) break;
  }

  return { kind: "ok", items, cursor };
}

function buildUpstreamGalleryUrl(url: URL, proxyOrigin: string): string {
  const params = new URLSearchParams();
  const mappings: Array<[string, string]> = [
    ["generator", "generatorId"],
    ["theme", "theme"],
    ["q", "q"],
    ["cursor", "cursor"],
  ];
  for (const [sourceKey, targetKey] of mappings) {
    const value = url.searchParams.get(sourceKey)?.trim();
    if (value) params.set(targetKey, value);
  }
  params.set("limit", String(DEFAULT_GALLERY_LIMIT));
  return `${proxyOrigin}/api/generator-shares/public?${params.toString()}`;
}

function getAbortTimeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(PROXY_TIMEOUT_MS)
    : undefined;
}

async function fetchPublicGallery(
  url: URL,
  fetcher: typeof fetch,
  proxyOrigin: string,
): Promise<GalleryLoadResult> {
  try {
    const signal = getAbortTimeoutSignal();
    const response = await fetcher(buildUpstreamGalleryUrl(url, proxyOrigin), {
      headers: { Accept: "application/json" },
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) return { kind: "error" };
    return parseGalleryResponse(await response.json());
  } catch {
    return { kind: "error" };
  }
}

function buildHeadMeta(robots: string): SharesGalleryHeadMeta {
  return { ...GALLERY_HEAD_BASE, robots };
}

function withGalleryHeaders(
  base: Response,
  body: string | null,
  bodyChanged: boolean,
  robots: string,
  cacheControl: string,
): Response {
  const headers = new Headers(base.headers);
  if (bodyChanged) {
    headers.delete("content-length");
    headers.delete("etag");
  }
  headers.set("cache-control", cacheControl);
  headers.set("x-robots-tag", robots);
  return new Response(body, { status: 200, headers });
}

function readGalleryQuery(url: URL): SharesGalleryQuery {
  return {
    generator: url.searchParams.get("generator")?.trim() ?? "",
    theme: url.searchParams.get("theme")?.trim() ?? "",
    q: url.searchParams.get("q")?.trim() ?? "",
  };
}

function injectOrKeepHtml(
  html: string,
  result: GalleryLoadResult,
  url: URL,
  robots: string,
  isFiltered: boolean,
): { body: string; changed: boolean; ok: boolean } {
  try {
    const updated = injectSharesGalleryIntoHtml(html, {
      items: result.kind === "ok" ? result.items : [],
      cursor: result.kind === "ok" ? result.cursor : null,
      query: readGalleryQuery(url),
      head: buildHeadMeta(robots),
      isFiltered,
      unavailable: result.kind === "error",
    });
    return { body: updated, changed: updated !== html, ok: true };
  } catch {
    return { body: html, changed: false, ok: false };
  }
}

async function handleSharesRequest(
  context: SharesRouteContext,
  fetcher: typeof fetch,
  proxyOrigin: string,
): Promise<Response> {
  const method = context.request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return context.next();

  const url = new URL(context.request.url);
  const isFiltered = [...url.searchParams.keys()].length > 0;
  const robots = isFiltered ? "noindex, follow" : "index, follow";

  const response = await context.next();
  if (!hasRewriteableHtml(response)) return response;

  if (method === "HEAD") {
    return withGalleryHeaders(response, null, true, robots, "no-store");
  }

  const result = await fetchPublicGallery(url, fetcher, proxyOrigin);

  let html: string;
  try {
    html = await response.text();
  } catch {
    return withGalleryHeaders(response, null, false, robots, "no-store");
  }

  const injected = injectOrKeepHtml(html, result, url, robots, isFiltered);
  return withGalleryHeaders(
    response,
    injected.body,
    injected.changed,
    robots,
    "no-store",
  );
}

/** Creates the `/shares` Pages Function handler with injectable dependencies for tests. */
export function createOnRequest(deps?: {
  fetch?: typeof fetch;
  proxyOrigin?: string;
}): SharesPagesFunction {
  const fetcher = deps?.fetch ?? fetch;
  const proxyOrigin = deps?.proxyOrigin ?? PROXY_ORIGIN;
  return (context) => handleSharesRequest(context, fetcher, proxyOrigin);
}

export const onRequest = createOnRequest();
