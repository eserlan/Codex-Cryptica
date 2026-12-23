import { describe, expect, it, vi } from "vitest";
import {
  GeneratorShareService,
  createPublicShareCountsCache,
  publicShareCountsCache,
} from "./GeneratorShareService";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

const share = {
  shareId: "npc-mara-venn-a1b2c3",
  generatorId: "npc",
  title: "Mara Venn",
  content: "# Mara Venn\n\nA guide.",
  metadata: { generatorPath: "/generators/npc", description: "A guide." },
  createdAt: "2026-09-13T12:00:00.000Z",
};

describe("GeneratorShareService", () => {
  it("creates a share, stores its private token, and returns a public URL", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ share, managementToken: "private-token" }),
        {
          status: 201,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    const service = new GeneratorShareService({
      fetch: fetcher,
      baseUrl: "https://proxy.example",
      storage: storage(),
    });

    const result = await service.create({
      generatorId: "npc",
      title: share.title,
      content: share.content,
      metadata: share.metadata,
    });

    expect(result.url).toBe(
      "https://codexcryptica.com/share/npc-mara-venn-a1b2c3",
    );
    expect(fetcher).toHaveBeenCalledWith(
      "https://proxy.example/api/generator-shares",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("surfaces a server failure without pretending a share exists", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Too large" } }), {
        status: 413,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const service = new GeneratorShareService({
      fetch: fetcher,
      baseUrl: "https://proxy.example",
      storage: storage(),
    });

    await expect(
      service.create({
        generatorId: "npc",
        title: share.title,
        content: share.content,
        metadata: share.metadata,
      }),
    ).rejects.toThrow("Too large");
  });

  it("cleans up the remote share when its management token cannot be stored", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ share, managementToken: "private-token" }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const blockedStorage = {
      ...storage(),
      setItem: () => {
        throw new Error("storage blocked");
      },
    };
    const service = new GeneratorShareService({
      fetch: fetcher,
      baseUrl: "https://proxy.example",
      storage: blockedStorage,
    });

    await expect(
      service.create({
        generatorId: "npc",
        title: share.title,
        content: share.content,
        metadata: share.metadata,
      }),
    ).rejects.toThrow("management token");
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      `https://proxy.example/api/generator-shares/${share.shareId}`,
      {
        method: "DELETE",
        headers: { Authorization: "Bearer private-token" },
      },
    );
  });

  it("revokes a locally managed share and removes the token", async () => {
    const store = storage();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ share, managementToken: "private-token" }),
          {
            status: 201,
          },
        ),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const service = new GeneratorShareService({
      fetch: fetcher,
      baseUrl: "https://proxy.example",
      storage: store,
    });
    await service.create({
      generatorId: "npc",
      title: share.title,
      content: share.content,
      metadata: share.metadata,
    });
    expect(service.hasManagementToken(share.shareId)).toBe(true);
    await service.revoke(share.shareId);
    expect(service.hasManagementToken(share.shareId)).toBe(false);
    expect(fetcher.mock.calls[1][1]).toEqual({
      method: "DELETE",
      headers: { Authorization: "Bearer private-token" },
    });
  });

  it("passes isPublic on create and toggles visibility via PATCH with the management token", async () => {
    const store = storage();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            share: { ...share, isPublic: true, moderationStatus: "approved" },
            managementToken: "private-token",
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            shareId: share.shareId,
            isPublic: false,
            moderationStatus: "none",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: "Invalid management token" } }),
          { status: 401 },
        ),
      );
    const service = new GeneratorShareService({
      fetch: fetcher,
      baseUrl: "https://proxy.example",
      storage: store,
    });

    await service.create({
      generatorId: "npc",
      title: share.title,
      content: share.content,
      metadata: share.metadata,
      isPublic: true,
    });
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({
      isPublic: true,
    });

    const toggled = await service.updateVisibility(share.shareId, false);
    expect(toggled).toEqual({
      shareId: share.shareId,
      isPublic: false,
      moderationStatus: "none",
    });
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      `https://proxy.example/api/generator-shares/${share.shareId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer private-token",
        },
        body: JSON.stringify({ isPublic: false }),
      },
    );

    await expect(service.updateVisibility(share.shareId, true)).rejects.toThrow(
      "Invalid management token",
    );
    await expect(
      service.updateVisibility("unmanaged-share-123", true),
    ).rejects.toThrow(/cannot be updated on this device/i);
  });

  it("lists public shares with encoded filters and rejects invalid responses", async () => {
    const galleryItem = {
      shareId: share.shareId,
      generatorId: "npc",
      title: share.title,
      createdAt: share.createdAt,
      viewCount: 3,
      featured: false,
      metadata: share.metadata,
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [galleryItem], cursor: "c1" }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(new Response("Server error", { status: 500 }));
    const service = new GeneratorShareService({
      fetch: fetcher,
      baseUrl: "https://proxy.example",
      storage: storage(),
    });

    const page = await service.listPublic({
      generatorId: "npc",
      theme: "fantasy",
      q: "Mara",
      cursor: "0|2026-09-13T12:00:00.000Z|npc-1",
      limit: 12,
    });
    expect(page).toEqual({ items: [galleryItem], cursor: "c1" });
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      "https://proxy.example/api/generator-shares/public?generatorId=npc&theme=fantasy&q=Mara&cursor=0%7C2026-09-13T12%3A00%3A00.000Z%7Cnpc-1&limit=12",
    );

    await expect(service.listPublic()).rejects.toThrow(
      /Could not load shared results/i,
    );
  });

  it("loads and validates public generator counts", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ counts: { npc: 4, tavern: 2 } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(new Response("Server error", { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ counts: { npc: -1 } }), { status: 200 }),
      );
    const service = new GeneratorShareService({
      fetch: fetcher,
      baseUrl: "https://proxy.example",
      storage: storage(),
    });

    await expect(service.getPublicGeneratorCounts()).resolves.toEqual({
      npc: 4,
      tavern: 2,
    });
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      "https://proxy.example/api/generator-shares/public/counts",
    );
    await expect(service.getPublicGeneratorCounts()).rejects.toThrow(
      /Could not load public share counts/i,
    );
    await expect(service.getPublicGeneratorCounts()).rejects.toThrow();
  });

  it("deduplicates in-flight counts requests, caches for 5 minutes, and backs off 60s on failure", async () => {
    let nowMs = 1_000;
    let resolveFirst!: (value: Record<string, number>) => void;
    const getCounts = vi
      .fn<() => Promise<Record<string, number>>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce({ npc: 9 });

    const cache = createPublicShareCountsCache(
      { getPublicGeneratorCounts: getCounts },
      { ttlMs: 300_000, errorTtlMs: 60_000, now: () => nowMs },
    );

    // Concurrent calls share a single in-flight request
    const p1 = cache.get();
    const p2 = cache.get();
    expect(getCounts).toHaveBeenCalledTimes(1);
    resolveFirst({ npc: 3 });
    expect(await Promise.all([p1, p2])).toEqual([{ npc: 3 }, { npc: 3 }]);

    // Within 5-minute TTL -> cached value reused
    nowMs += 299_999;
    expect(await cache.get()).toEqual({ npc: 3 });
    expect(getCounts).toHaveBeenCalledTimes(1);

    // After 5-minute TTL -> refetches and hits failure -> caches {} for 60s
    nowMs += 1;
    expect(await cache.get()).toEqual({});
    expect(getCounts).toHaveBeenCalledTimes(2);

    nowMs += 59_999;
    expect(await cache.get()).toEqual({});
    expect(getCounts).toHaveBeenCalledTimes(2);

    // After 60-second error backoff -> refetches and succeeds
    nowMs += 1;
    expect(await cache.get()).toEqual({ npc: 9 });
    expect(getCounts).toHaveBeenCalledTimes(3);
    expect(publicShareCountsCache).toBeDefined();
  });
});
