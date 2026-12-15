import { describe, expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { ArtworkCatalogueLoader } from "./artwork-catalogue-loader";

describe("ArtworkCatalogueLoader (#5977)", () => {
  it("fetches GET /api/artwork-catalogue with omit credentials & no-referrer and memoizes per session", async () => {
    const npcSeed = seedArtwork.find((a) => a.type === "npc")!;
    const customAsset = {
      ...structuredClone(npcSeed),
      id: "studio-farmer-01",
      primaryCues: ["human", "farmer"],
    };
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchFn = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        return new Response(
          JSON.stringify({ ok: true, count: 1, assets: [customAsset] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    ) as unknown as typeof fetch;

    const loader = new ArtworkCatalogueLoader({
      fetchFn,
      url: () => "https://proxy.test/",
    });

    const first = await loader.resolve();
    const second = await loader.resolve();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://proxy.test/api/artwork-catalogue");
    expect(calls[0]?.init?.credentials).toBe("omit");
    expect(calls[0]?.init?.referrerPolicy).toBe("no-referrer");
    expect(first.source).toBe("remote");
    expect(first.assets[0]?.id).toBe("studio-farmer-01");
    expect(second).toBe(first);
  });

  it("falls back to bundled seedArtwork on non-200, invalid JSON, empty assets, or timeout", async () => {
    const loader500 = new ArtworkCatalogueLoader({
      url: () => "https://proxy.test",
      fetchFn: (async () =>
        new Response("nope", { status: 500 })) as typeof fetch,
    });
    expect(await loader500.resolve()).toEqual({
      source: "seed",
      assets: seedArtwork,
    });

    const loaderInvalid = new ArtworkCatalogueLoader({
      url: () => "https://proxy.test",
      fetchFn: (async () =>
        new Response(JSON.stringify({ assets: [{ invalid: true }] }), {
          status: 200,
        })) as typeof fetch,
    });
    expect((await loaderInvalid.resolve()).source).toBe("seed");

    const loaderEmpty = new ArtworkCatalogueLoader({
      url: () => "https://proxy.test",
      fetchFn: (async () =>
        new Response(JSON.stringify({ assets: [] }), {
          status: 200,
        })) as typeof fetch,
    });
    expect((await loaderEmpty.resolve()).source).toBe("seed");

    const loaderTimeout = new ArtworkCatalogueLoader({
      url: () => "https://proxy.test",
      timeoutMs: 10,
      fetchFn: ((_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        })) as typeof fetch,
    });
    expect((await loaderTimeout.resolve()).source).toBe("seed");
  });

  it("retains valid runtime aliases from remote catalogue and filters invalid entries (#5991)", async () => {
    const npcSeed = seedArtwork.find((a) => a.type === "npc")!;
    const loader = new ArtworkCatalogueLoader({
      url: () => "https://proxy.test",
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            ok: true,
            count: 1,
            assets: [npcSeed],
            aliases: {
              warrior: "fighter",
              "Bad Key": "guard",
              same: "same",
              meta: "table-card",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )) as typeof fetch,
    });

    const resolved = await loader.resolve();
    expect(resolved.source).toBe("remote");
    expect(resolved.aliases).toEqual({ warrior: "fighter" });
  });

  it("retains valid remote assets when one remote entry fails schema validation", async () => {
    const npcSeed = seedArtwork.find((a) => a.type === "npc")!;
    const validRemote = {
      ...structuredClone(npcSeed),
      id: "npc-fantasy-merchant-05",
      primaryCues: ["merchant"],
      demographicCues: undefined,
    };
    const invalidRemote = {
      ...structuredClone(npcSeed),
      id: "npc-fantasy-half-orc-scarred-warrior-01",
      primaryCues: ["half-orc", "scarred", "warrior"],
      featureCues: undefined,
    };

    const loader = new ArtworkCatalogueLoader({
      url: () => "https://proxy.test",
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            ok: true,
            count: 2,
            assets: [validRemote, invalidRemote],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )) as typeof fetch,
    });

    const resolved = await loader.resolve();
    expect(resolved.source).toBe("remote");
    expect(resolved.assets.map((asset) => asset.id)).toEqual([
      "npc-fantasy-merchant-05",
    ]);
  });
});
