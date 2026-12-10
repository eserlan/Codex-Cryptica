/**
 * Emits the route-to-cluster map as a static build asset for the Cloudflare
 * Pages Function (`functions/_middleware.ts`). Runs after `vite build`, which
 * clears `build/`, so the file ships with every deploy of that directory.
 *
 * Fails loudly on an empty map: a silent empty file would only show up later
 * as unclustered crawler data.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRouteClusterMap } from "../src/lib/seo/crawler-observability/cluster-mapping";
import {
  ROUTE_CLUSTER_ASSET_PATH,
  serialiseRouteClusterMap,
} from "../src/lib/seo/crawler-observability/route-cluster-asset";
import type { PathClusterMetadata } from "../src/lib/seo/crawler-observability/route-path";

const DEFAULT_OUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../build",
);

export function emitRouteClusterMap(
  outDir: string = DEFAULT_OUT_DIR,
  buildMap: () => Map<string, PathClusterMetadata> = buildRouteClusterMap,
): { file: string; count: number } {
  const map = buildMap();
  if (map.size === 0) {
    throw new Error("Route cluster map is empty; refusing to emit it.");
  }
  const file = path.join(outDir, ROUTE_CLUSTER_ASSET_PATH);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, serialiseRouteClusterMap(map));
  return { file, count: map.size };
}

if (import.meta.main) {
  const { file, count } = emitRouteClusterMap();
  console.log(`Wrote ${count} route clusters to ${file}`);
}
