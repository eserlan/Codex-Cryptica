import { describe, expect, it, vi } from "vitest";
import { GeneratorShareService } from "./GeneratorShareService";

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
});
