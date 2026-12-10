/**
 * Build-time route-to-cluster asset: contract, serialiser, guard and lookup.
 * Pure and dependency-free (no registry, no zod) so it is safe in the Pages
 * Function bundle.
 */

import { normalizePath, type PathClusterMetadata } from "./route-path";

export const ROUTE_CLUSTER_ASSET_PATH = "/_internal/route-clusters.json";
const ASSET_VERSION = 1;

/** Deterministic JSON: sorted keys, no timestamp, so equal trees match byte for byte. */
export function serialiseRouteClusterMap(
  map: Map<string, PathClusterMetadata>,
): string {
  const routes: Record<string, PathClusterMetadata> = {};
  for (const key of [...map.keys()].sort()) {
    const value = map.get(key)!;
    routes[key] = {
      primaryContentCluster: value.primaryContentCluster,
      contentClusters: [...value.contentClusters],
    };
  }
  return `${JSON.stringify({ version: ASSET_VERSION, routes }, null, 2)}\n`;
}

function isEntry(value: unknown): value is PathClusterMetadata {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const { primaryContentCluster, contentClusters } = value as Record<
    string,
    unknown
  >;
  return (
    (primaryContentCluster === null ||
      typeof primaryContentCluster === "string") &&
    Array.isArray(contentClusters) &&
    contentClusters.every((c) => typeof c === "string")
  );
}

/** Returns null unless the whole file is valid; never half-loads. */
export function parseRouteClusterAsset(
  raw: unknown,
): Map<string, PathClusterMetadata> | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const { version, routes } = raw as Record<string, unknown>;
  if (version !== ASSET_VERSION) return null;
  if (typeof routes !== "object" || routes === null || Array.isArray(routes)) {
    return null;
  }

  const map = new Map<string, PathClusterMetadata>();
  for (const [path, entry] of Object.entries(routes)) {
    if (!isEntry(entry)) return null;
    map.set(path, {
      primaryContentCluster: entry.primaryContentCluster,
      contentClusters: [...entry.contentClusters],
    });
  }
  return map;
}

export function lookupPathCluster(
  map: Map<string, PathClusterMetadata>,
  rawPathOrUrl: string,
): PathClusterMetadata {
  return (
    map.get(normalizePath(rawPathOrUrl)) ?? {
      primaryContentCluster: null,
      contentClusters: [],
    }
  );
}
