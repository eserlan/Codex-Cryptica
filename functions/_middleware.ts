/**
 * Cloudflare Pages Middleware for AI Crawler & Fetcher Observability (#2864).
 *
 * Intercepts incoming requests at the Cloudflare edge to record verified crawler
 * activity and user-triggered prompt fetches by content cluster.
 *
 * Runs fail-silent: any error inside the middleware is caught and ignored so public
 * page delivery is never blocked or delayed.
 */

import {
  collectCrawlerTelemetry,
  isPotentialAiAgent,
  ROUTE_CLUSTER_ASSET_PATH,
  RouteClusterLoader,
  type PathClusterMetadata,
} from "../apps/web/src/lib/seo/crawler-observability/edge";
import { applyHostRobotsPolicy } from "./_robots";

interface AssetsBinding {
  fetch(input: Request | string): Promise<Response>;
}

interface Env {
  ASSETS?: AssetsBinding;
  AI_CRAWLER_ANALYTICS?: {
    writeDataPoint(point: unknown): void;
  };
}

type PagesFunction<TEnv = unknown> = (context: {
  request: Request;
  env: TEnv;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
}) => Promise<Response>;

/** Hands the work to `waitUntil`, or awaits it when the platform has none. */
async function runInBackground(
  context: Parameters<PagesFunction>[0],
  work: Promise<unknown>,
): Promise<void> {
  if (typeof context.waitUntil === "function") {
    context.waitUntil(work);
  } else {
    await work;
  }
}

/**
 * Builds the middleware with its own route-cluster loader. The runtime uses the
 * single `onRequest` below (one loader per isolate); tests build a fresh one.
 */
export function createOnRequest(): PagesFunction<Env> {
  // The route-cluster map is a build asset, so it is fetched lazily inside the
  // telemetry promise and never delays a response. The binding and origin are
  // read per request because the loader outlives them.
  let activeAssets: AssetsBinding | undefined;
  let activeOrigin = "";

  const routeClusterLoader = new RouteClusterLoader({
    fetchAsset: (signal) => {
      if (!activeAssets) return Promise.reject(new Error("no ASSETS binding"));
      return activeAssets.fetch(
        new Request(new URL(ROUTE_CLUSTER_ASSET_PATH, activeOrigin), {
          signal,
        }),
      );
    },
    now: () => Date.now(),
  });

  /**
   * Points the loader at this request's ASSETS binding and returns a cluster
   * resolver, or undefined when there is no binding (local dev), so the event
   * is recorded with empty clusters.
   */
  function clusterResolverFor(
    env: Env,
    requestUrl: string,
  ): ((url: string) => Promise<PathClusterMetadata>) | undefined {
    if (!env.ASSETS) return undefined;
    activeAssets = env.ASSETS;
    activeOrigin = new URL(requestUrl).origin;
    return (url) => routeClusterLoader.resolve(url);
  }

  return async (context) => {
    const { request, env } = context;

    // 1. Process the origin response and enforce host-aware X-Robots-Tag (#6377)
    const response = await context.next();
    const finalResponse = applyHostRobotsPolicy(request.url, response);

    // 2. Fast pre-check: if not potentially an AI agent, skip telemetry immediately
    const userAgent = request.headers.get("user-agent");
    if (!isPotentialAiAgent(userAgent)) {
      return finalResponse;
    }

    // 3. Capture incoming request context
    const clientIp = request.headers.get("cf-connecting-ip");
    const cf = (request as unknown as { cf?: Record<string, unknown> }).cf;

    // 4. Record telemetry asynchronously without blocking response streaming
    try {
      const recordPromise = collectCrawlerTelemetry(
        request.url,
        userAgent,
        finalResponse.status,
        finalResponse.headers,
        {
          clientIp,
          cf,
          analyticsEngine: env.AI_CRAWLER_ANALYTICS,
          resolveClusters: clusterResolverFor(env, request.url),
        },
      );

      await runInBackground(
        context,
        recordPromise.catch(() => {}),
      );
    } catch {
      // Fail-silent: never break response delivery
    }

    return finalResponse;
  };
}

export const onRequest = createOnRequest();
