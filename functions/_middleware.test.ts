import { describe, expect, it, vi } from "vitest";
import { serialiseRouteClusterMap } from "../apps/web/src/lib/seo/crawler-observability/route-cluster-asset";
import { onRequest } from "./_middleware";

function makeContext(overrides: {
  userAgent?: string | null;
  cfIp?: string | null;
  writeDataPoint?: (point: unknown) => void;
  waitUntil?: ((promise: Promise<unknown>) => void) | null;
}) {
  const headers = new Headers();
  if (overrides.userAgent) headers.set("user-agent", overrides.userAgent);
  if (overrides.cfIp) headers.set("cf-connecting-ip", overrides.cfIp);

  const request = new Request("https://codexcryptica.com/answers/example", {
    headers,
  });

  const response = new Response("ok", {
    status: 200,
    headers: { "cf-cache-status": "HIT" },
  });

  const next = vi.fn().mockResolvedValue(response);
  const waitUntil =
    overrides.waitUntil === null ? undefined : (overrides.waitUntil ?? vi.fn());

  return {
    context: {
      request,
      env: {
        AI_CRAWLER_ANALYTICS: overrides.writeDataPoint
          ? { writeDataPoint: overrides.writeDataPoint }
          : undefined,
      },
      next,
      waitUntil: waitUntil as unknown as (p: Promise<unknown>) => void,
    },
    next,
  };
}

describe("functions/_middleware onRequest", () => {
  it("skips telemetry entirely for ordinary human traffic", async () => {
    const writeDataPoint = vi.fn();
    const { context, next } = makeContext({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari/605",
      writeDataPoint,
    });

    const response = await onRequest(context as never);

    expect(response.status).toBe(200);
    expect(next).toHaveBeenCalledTimes(1);
    expect(writeDataPoint).not.toHaveBeenCalled();
  });

  it("schedules telemetry via waitUntil for a recognised AI agent without delaying the response", async () => {
    const writeDataPoint = vi.fn();
    const waitUntil = vi.fn();
    const { context } = makeContext({
      userAgent:
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
      cfIp: "104.210.140.130",
      writeDataPoint,
      waitUntil,
    });

    const response = await onRequest(context as never);

    expect(response.status).toBe(200);
    expect(waitUntil).toHaveBeenCalledTimes(1);

    // The response is returned without awaiting telemetry directly; the
    // caller is responsible for keeping the worker alive via waitUntil.
    await waitUntil.mock.calls[0][0];
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
  });

  it("awaits telemetry inline when the platform provides no waitUntil", async () => {
    const writeDataPoint = vi.fn();
    const { context } = makeContext({
      userAgent:
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
      cfIp: "104.210.140.130",
      writeDataPoint,
      waitUntil: null,
    });

    const response = await onRequest(context as never);

    expect(response.status).toBe(200);
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
  });

  it("still returns the origin response if telemetry recording throws", async () => {
    const { context } = makeContext({
      userAgent:
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
      cfIp: "104.210.140.130",
      writeDataPoint: () => {
        throw new Error("analytics engine unavailable");
      },
      waitUntil: null,
    });

    const response = await onRequest(context as never);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });
});

describe("functions/_middleware route-cluster asset", () => {
  const AI_UA =
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot";
  const HEIST_PATH = "/answers/how-do-you-run-a-heist-in-a-tabletop-rpg";
  const goodAsset = () =>
    serialiseRouteClusterMap(
      new Map([
        [
          HEIST_PATH,
          { primaryContentCluster: "heist", contentClusters: ["heist"] },
        ],
      ]),
    );

  // A distinct module URL per test gives each one a fresh per-isolate loader
  // (works under both vitest and bun test).
  let isolateCount = 0;
  async function run(opts: {
    userAgent: string;
    assets?: { fetch: (input: Request | string) => Promise<Response> } | null;
  }) {
    const { onRequest } = (await import(
      `./_middleware?isolate=${++isolateCount}`
    )) as typeof import("./_middleware");
    const writeDataPoint = vi.fn();
    const waitUntil = vi.fn();
    const origin = new Response("ok", { status: 200 });
    const next = vi.fn().mockResolvedValue(origin);
    const context = {
      request: new Request(`https://codexcryptica.com${HEIST_PATH}`, {
        headers: { "user-agent": opts.userAgent },
      }),
      env: {
        AI_CRAWLER_ANALYTICS: { writeDataPoint },
        ...(opts.assets === null ? {} : { ASSETS: opts.assets }),
      },
      next,
      waitUntil,
    };
    const response = await onRequest(context as never);
    return { response, origin, writeDataPoint, waitUntil };
  }

  // Blob 2 of the data point is the primary cluster ("none" when unclustered).
  const recordedCluster = (writeDataPoint: ReturnType<typeof vi.fn>) =>
    writeDataPoint.mock.calls[0][0].blobs[2] as string;

  it("records the cluster from the asset without delaying the response", async () => {
    const fetchAsset = vi.fn().mockResolvedValue(new Response(goodAsset()));
    const { response, origin, writeDataPoint, waitUntil } = await run({
      userAgent: AI_UA,
      assets: { fetch: fetchAsset },
    });

    expect(response).toBe(origin);
    await waitUntil.mock.calls[0][0];
    expect(fetchAsset).toHaveBeenCalledTimes(1);
    const requested = fetchAsset.mock.calls[0][0] as Request;
    expect(new URL(requested.url).pathname).toBe(
      "/_internal/route-clusters.json",
    );
    expect(requested.headers.get("user-agent")).toBeNull();
    expect(recordedCluster(writeDataPoint)).toBe("heist");
  });

  it.each([
    ["a 404", () => Promise.resolve(new Response("nope", { status: 404 }))],
    ["malformed JSON", () => Promise.resolve(new Response("{not json"))],
    ["a throwing fetch", () => Promise.reject(new Error("down"))],
  ])("still records the event with %s", async (_name, fetchImpl) => {
    const { response, origin, writeDataPoint, waitUntil } = await run({
      userAgent: AI_UA,
      assets: { fetch: vi.fn(fetchImpl) },
    });

    expect(response).toBe(origin);
    await waitUntil.mock.calls[0][0];
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
    expect(recordedCluster(writeDataPoint)).toBe("none");
  });

  it("returns the response immediately when the asset fetch never settles", async () => {
    const { response, origin, waitUntil } = await run({
      userAgent: AI_UA,
      assets: { fetch: () => new Promise<Response>(() => {}) },
    });

    expect(response).toBe(origin);
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });

  it("never touches ASSETS for human traffic", async () => {
    const fetchAsset = vi.fn();
    const { writeDataPoint, waitUntil } = await run({
      userAgent: "Mozilla/5.0 (Macintosh) Safari/605",
      assets: { fetch: fetchAsset },
    });

    expect(waitUntil).not.toHaveBeenCalled();
    expect(fetchAsset).not.toHaveBeenCalled();
    expect(writeDataPoint).not.toHaveBeenCalled();
  });

  it("records without clusters when there is no ASSETS binding", async () => {
    const { writeDataPoint, waitUntil } = await run({
      userAgent: AI_UA,
      assets: null,
    });

    await waitUntil.mock.calls[0][0];
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
    expect(recordedCluster(writeDataPoint)).toBe("none");
  });
});
