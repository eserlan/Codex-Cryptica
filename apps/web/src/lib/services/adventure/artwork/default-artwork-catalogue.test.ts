import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeCatalogueVersion,
  parseCatalogue,
} from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";

const resolve = vi.hoisted(() => vi.fn());
vi.mock("./artwork-catalogue-loader", () => ({
  artworkCatalogueLoader: { resolve },
}));

afterEach(() => {
  resolve.mockReset();
  vi.resetModules();
});

const guard = seedArtwork.find((a) => a.id === "npc-fantasy-guard-03")!;

async function load() {
  const { defaultArtworkCatalogue } =
    await import("./default-artwork-catalogue");
  return defaultArtworkCatalogue;
}

describe("default artwork catalogue (#5977)", () => {
  it("loads remote assets from artworkCatalogueLoader and computes readiness", async () => {
    const newPortrait = {
      ...structuredClone(guard),
      id: "npc-fantasy-farmer-99",
      primaryCues: ["human", "farmer"],
      alt: "A human farmer.",
    };
    resolve.mockResolvedValue({
      source: "remote",
      assets: [...seedArtwork, newPortrait],
    });
    const catalogue = await load();
    const assets = await catalogue.get();
    expect(assets).toHaveLength(seedArtwork.length + 1);
    const ready = await catalogue.readiness();
    expect(ready?.status).toBe("ready");
    if (ready?.status === "ready") {
      expect(ready.publicAssetIds.has("npc-fantasy-farmer-99")).toBe(true);
      expect(ready.catalogueVersion).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it("uses seedArtwork readiness when loader falls back offline", async () => {
    resolve.mockResolvedValue({
      source: "seed",
      assets: seedArtwork,
    });
    const catalogue = await load();
    const ready = await catalogue.readiness();
    const expectedVersion = await computeCatalogueVersion(
      parseCatalogue(seedArtwork),
    );
    expect(ready?.status).toBe("ready");
    if (ready?.status === "ready") {
      expect(ready.catalogueVersion).toBe(expectedVersion);
      expect(ready.publicAssetIds.size).toBe(seedArtwork.length);
    }
  });

  it("forwards remote aliases from artworkCatalogueLoader into getAliases and readiness (#5991)", async () => {
    resolve.mockResolvedValue({
      source: "remote",
      assets: seedArtwork,
      aliases: { watchman: "guard" },
    });
    const catalogue = await load();
    expect(await catalogue.getAliases()).toEqual({ watchman: "guard" });
    const ready = await catalogue.readiness();
    const baseVersion = await computeCatalogueVersion(
      parseCatalogue(seedArtwork),
    );
    expect(ready?.status).toBe("ready");
    if (ready?.status === "ready") {
      expect(ready.catalogueVersion).not.toBe(baseVersion);
    }
  });
});
