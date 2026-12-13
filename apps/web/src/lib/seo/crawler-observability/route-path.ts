/**
 * Path normalisation shared by the edge entry and the Bun reporting code.
 * Deliberately dependency-free so the Pages Function bundle stays small.
 */

export interface PathClusterMetadata {
  primaryContentCluster: string | null;
  contentClusters: string[];
}

/**
 * Normalise a pathname for route matching:
 * - ensures root-relative leading slash
 * - removes query strings and fragments
 * - removes trailing slash (except for `/`)
 * - lowercases
 */
export function normalizePath(rawPathOrUrl: string): string {
  if (!rawPathOrUrl) return "/";

  let pathname: string;
  try {
    if (rawPathOrUrl.includes("://")) {
      pathname = new URL(rawPathOrUrl).pathname;
    } else {
      // Split on '?' or '#' if relative
      const [pathOnly] = rawPathOrUrl.split(/[?#]/);
      pathname = pathOnly || "/";
    }
  } catch {
    pathname = rawPathOrUrl.split(/[?#]/)[0] || "/";
  }

  const trimmed = pathname.trim().toLowerCase();
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const noTrailing = withLeading.replace(/\/+$/, "");
  return noTrailing || "/";
}
