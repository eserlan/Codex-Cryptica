/**
 * Edge-only entry for the Cloudflare Pages Function (#2864 follow-up).
 *
 * Re-exports only modules that never reach the discovery registry, so the
 * Function bundle stays small. Bun callers keep using `./index`.
 */

export { isPotentialAiAgent } from "./agent-taxonomy";
export { collectCrawlerTelemetry } from "./collector";
export { RouteClusterLoader } from "./route-cluster-loader";
export { ROUTE_CLUSTER_ASSET_PATH } from "./route-cluster-asset";
export type { PathClusterMetadata } from "./route-path";
