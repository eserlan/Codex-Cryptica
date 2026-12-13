/**
 * Loads the build-time route-cluster asset once per isolate (#2864 follow-up).
 *
 * Dependencies are injected so the loader can be tested without a runtime.
 * It never throws: any failure yields empty metadata and is remembered until
 * the retry window passes.
 */

import {
  lookupPathCluster,
  parseRouteClusterAsset,
} from "./route-cluster-asset";
import type { PathClusterMetadata } from "./route-path";

export interface RouteClusterLoaderDeps {
  fetchAsset: (signal?: AbortSignal) => Promise<Response>;
  now: () => number;
  retryAfterMs?: number;
  timeoutMs?: number;
}

type ClusterMap = Map<string, PathClusterMetadata>;

export class RouteClusterLoader {
  private readonly fetchAsset: RouteClusterLoaderDeps["fetchAsset"];
  private readonly now: () => number;
  private readonly retryAfterMs: number;
  private readonly timeoutMs: number;

  private map: ClusterMap | null = null;
  private inFlight: Promise<ClusterMap | null> | null = null;
  private retryAt = 0;

  constructor(deps: RouteClusterLoaderDeps) {
    this.fetchAsset = deps.fetchAsset;
    this.now = deps.now;
    this.retryAfterMs = deps.retryAfterMs ?? 60_000;
    this.timeoutMs = deps.timeoutMs ?? 2_000;
  }

  async resolve(requestUrl: string): Promise<PathClusterMetadata> {
    try {
      const map = await this.load();
      if (map) return lookupPathCluster(map, requestUrl);
    } catch {
      // fall through to empty metadata
    }
    return { primaryContentCluster: null, contentClusters: [] };
  }

  private load(): Promise<ClusterMap | null> {
    if (this.map) return Promise.resolve(this.map);
    if (this.inFlight) return this.inFlight;
    if (this.now() < this.retryAt) return Promise.resolve(null);

    const attempt = this.fetchOnce().then((map) => {
      this.inFlight = null;
      if (map) {
        this.map = map;
      } else {
        this.retryAt = this.now() + this.retryAfterMs;
      }
      return map;
    });
    this.inFlight = attempt;
    return attempt;
  }

  private async fetchOnce(): Promise<ClusterMap | null> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(null);
      }, this.timeoutMs);
    });

    const read = (async () => {
      try {
        const response = await this.fetchAsset(controller.signal);
        if (!response.ok) return null;
        return parseRouteClusterAsset(await response.json());
      } catch {
        return null;
      }
    })();

    try {
      return await Promise.race([read, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
