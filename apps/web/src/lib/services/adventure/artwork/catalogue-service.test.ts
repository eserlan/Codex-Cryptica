import {
  computeCatalogueVersion,
  parseCatalogue,
} from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { describe, expect, it, vi } from "vitest";
import { ArtworkCatalogueService } from "./catalogue-service";
describe("artwork catalogue service", () => {
  it("shares concurrent metadata loading and caches validated data", async () => {
    const load = vi.fn(async () => []);
    const service = new ArtworkCatalogueService(load);
    expect(service.peek()).toBeNull();
    expect(await Promise.all([service.get(), service.get()])).toEqual([[], []]);
    expect(await service.get()).toEqual([]);
    expect(load).toHaveBeenCalledOnce();
    expect(service.peek()).toEqual([]);
  });
  it("returns no catalogue for invalid metadata and permits a later retry", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce([{ id: "invalid" }])
      .mockResolvedValueOnce([]);
    const service = new ArtworkCatalogueService(load);
    expect(await service.get()).toBeNull();
    expect(service.peek()).toBeNull();
    expect(await service.get()).toEqual([]);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

it("treats synchronous loader errors as retryable failures", async () => {
  const service = new ArtworkCatalogueService(() => {
    throw new Error("unavailable");
  });
  await expect(service.get()).resolves.toBeNull();
});

describe("readiness", () => {
  it("fingerprints the seed even when the effective assets differ", async () => {
    const effective = seedArtwork.map((asset) => ({
      ...asset,
      alt: asset.alt,
    }));
    effective[0] = { ...effective[0]!, excludes: [] };
    const service = new ArtworkCatalogueService(async () => ({
      assets: effective,
      fingerprintAssets: seedArtwork,
    }));
    const [plainVersion, ready] = [
      await computeCatalogueVersion(parseCatalogue(seedArtwork)),
      await service.readiness(),
    ];
    if (ready?.status !== "ready") throw new Error("not ready");
    expect(ready.catalogueVersion).toBe(plainVersion);
    expect((await service.get())?.length).toBe(seedArtwork.length);
  });

  it("hashes the assets themselves for a bare array and is null when unavailable", async () => {
    const bare = new ArtworkCatalogueService(async () => seedArtwork);
    const plainVersion = await computeCatalogueVersion(
      parseCatalogue(seedArtwork),
    );
    const ready = await bare.readiness();
    expect(
      ready?.status === "ready"
        ? ready.catalogueVersion === plainVersion
        : false,
    ).toBe(true);
    const failing = new ArtworkCatalogueService(async () => [{ id: "x" }]);
    expect(await failing.readiness()).toBeNull();
  });

  it("uses an explicit catalogueVersion when provided by a full-catalogue release", async () => {
    const releaseFp = "a".repeat(64);
    const service = new ArtworkCatalogueService(async () => ({
      assets: seedArtwork,
      catalogueVersion: releaseFp,
    }));
    const ready = await service.readiness();
    if (ready?.status !== "ready") throw new Error("not ready");
    expect(ready.catalogueVersion).toBe(releaseFp);
  });

  it("exposes peekAliases/getAliases and changes readiness catalogueVersion when aliases change (#5991)", async () => {
    const bare = new ArtworkCatalogueService(async () => ({
      assets: seedArtwork,
    }));
    expect(bare.peekAliases()).toBeNull();
    expect(await bare.getAliases()).toEqual({});
    expect(bare.peekAliases()).toEqual({});
    const baseReady = await bare.readiness();

    const withAliases = new ArtworkCatalogueService(async () => ({
      assets: seedArtwork,
      aliases: { warrior: "fighter", bad: "fantasy" },
    }));
    expect(await withAliases.getAliases()).toEqual({ warrior: "fighter" });
    expect(withAliases.peekAliases()).toEqual({ warrior: "fighter" });
    const aliasReady = await withAliases.readiness();

    if (baseReady?.status !== "ready" || aliasReady?.status !== "ready") {
      throw new Error("not ready");
    }
    expect(aliasReady.catalogueVersion).not.toBe(baseReady.catalogueVersion);
  });
});
