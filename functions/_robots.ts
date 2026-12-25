/**
 * Host-aware `X-Robots-Tag` policy for Cloudflare Pages edge middleware (#6377).
 *
 * Ensures only the canonical production apex host (`codexcryptica.com`) serves
 * indexable responses from the shared build artefact, while staging, preview,
 * `www`, and any other host receive `X-Robots-Tag: noindex, nofollow`.
 */

export const PRODUCTION_INDEXABLE_HOSTS = new Set(["codexcryptica.com"]);

const DROPPED_DIRECTIVES = new Set([
  "index",
  "follow",
  "all",
  "none",
  "noindex",
  "nofollow",
]);

const NULL_BODY_STATUSES = new Set([103, 204, 205, 304]);

/**
 * Returns true only when `requestUrl` resolves to an explicitly allowlisted
 * canonical production host. Fails closed (`false`) on malformed URLs.
 */
export function isProductionIndexableHost(requestUrl: string): boolean {
  try {
    const host = new URL(requestUrl).hostname.toLowerCase().replace(/\.$/, "");
    return PRODUCTION_INDEXABLE_HOSTS.has(host);
  } catch {
    return false;
  }
}

/**
 * Enforces `noindex, nofollow` while preserving any non-conflicting stricter
 * directives (such as `noarchive`, `nosnippet`, `max-snippet:0`) in order.
 */
export function mergeNonProdRobotsHeader(existing: string | null): string {
  const preserved: string[] = [];
  const seen = new Set<string>();

  if (existing) {
    for (const rawToken of existing.split(",")) {
      const token = rawToken.trim();
      if (!token) continue;
      const normalized = token.toLowerCase();
      if (DROPPED_DIRECTIVES.has(normalized) || seen.has(normalized)) continue;
      seen.add(normalized);
      preserved.push(token);
    }
  }

  return ["noindex", "nofollow", ...preserved].join(", ");
}

/**
 * Applies non-production `X-Robots-Tag` enforcement at the edge.
 * Production apex responses are returned untouched without allocating.
 */
export function applyHostRobotsPolicy(
  requestUrl: string,
  response: Response,
): Response {
  if (isProductionIndexableHost(requestUrl)) {
    return response;
  }

  if (response.status === 101) {
    return response;
  }

  try {
    const headers = new Headers(response.headers);
    headers.set(
      "x-robots-tag",
      mergeNonProdRobotsHeader(headers.get("x-robots-tag")),
    );
    const body = NULL_BODY_STATUSES.has(response.status) ? null : response.body;
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return response;
  }
}
