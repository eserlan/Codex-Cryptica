import { describe, expect, it, vi } from "vitest";
import { RouteClusterLoader } from "./route-cluster-loader";
import { serialiseRouteClusterMap } from "./route-cluster-asset";

const HEIST = {
  primaryContentCluster: "heist",
  contentClusters: ["heist"],
};
const EMPTY = { primaryContentCluster: null, contentClusters: [] };
const URL_ = "https://codexcryptica.com/answers/heist";

const goodBody = () =>
  serialiseRouteClusterMap(new Map([["/answers/heist", HEIST]]));
const ok = (body = goodBody()) => new Response(body, { status: 200 });

function make(
  fetchAsset: (signal?: AbortSignal) => Promise<Response>,
  opts: { timeoutMs?: number; retryAfterMs?: number } = {},
) {
  let clock = 0;
  const fetchSpy = vi.fn(fetchAsset);
  const loader = new RouteClusterLoader({
    fetchAsset: fetchSpy,
    now: () => clock,
    ...opts,
  });
  return { loader, fetchSpy, advance: (ms: number) => (clock += ms) };
}

describe("RouteClusterLoader", () => {
  it("loads once and serves later calls from memory", async () => {
    const { loader, fetchSpy } = make(async () => ok());
    expect(await loader.resolve(URL_)).toEqual(HEIST);
    expect(await loader.resolve(URL_)).toEqual(HEIST);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("shares one fetch between concurrent calls", async () => {
    const { loader, fetchSpy } = make(async () => ok());
    const results = await Promise.all([
      loader.resolve(URL_),
      loader.resolve(URL_),
      loader.resolve(URL_),
    ]);
    expect(results).toEqual([HEIST, HEIST, HEIST]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("returns empty metadata for a path that is not in the map", async () => {
    const { loader } = make(async () => ok());
    expect(await loader.resolve("https://codexcryptica.com/other")).toEqual(
      EMPTY,
    );
  });

  it("returns empty on 404 and does not refetch before the retry window", async () => {
    const { loader, fetchSpy, advance } = make(
      async () => new Response("missing", { status: 404 }),
      { retryAfterMs: 60_000 },
    );
    expect(await loader.resolve(URL_)).toEqual(EMPTY);
    advance(59_999);
    expect(await loader.resolve(URL_)).toEqual(EMPTY);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("retries after the window and recovers", async () => {
    let healthy = false;
    const { loader, fetchSpy, advance } = make(async () =>
      healthy ? ok() : new Response("x", { status: 404 }),
    );
    expect(await loader.resolve(URL_)).toEqual(EMPTY);
    healthy = true;
    advance(60_000);
    expect(await loader.resolve(URL_)).toEqual(HEIST);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("returns empty for malformed JSON", async () => {
    const { loader } = make(async () => ok("<html>not json"));
    expect(await loader.resolve(URL_)).toEqual(EMPTY);
  });

  it("returns empty for JSON of the wrong shape", async () => {
    const { loader } = make(async () => ok(JSON.stringify({ version: 9 })));
    expect(await loader.resolve(URL_)).toEqual(EMPTY);
  });

  it("returns empty when the fetch throws", async () => {
    const { loader } = make(async () => {
      throw new Error("boom");
    });
    expect(await loader.resolve(URL_)).toEqual(EMPTY);
  });

  it("returns empty when the fetch never settles, via the timeout", async () => {
    const { loader } = make(() => new Promise<Response>(() => {}), {
      timeoutMs: 20,
    });
    expect(await loader.resolve(URL_)).toEqual(EMPTY);
  });

  it("passes an abort signal to the fetcher", async () => {
    const { loader, fetchSpy } = make(async () => ok());
    await loader.resolve(URL_);
    expect(fetchSpy.mock.calls[0][0]).toBeInstanceOf(AbortSignal);
  });
});
