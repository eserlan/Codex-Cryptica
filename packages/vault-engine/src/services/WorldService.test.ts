import { describe, expect, it, vi } from "vitest";
import { WorldServiceImplementation } from "./WorldService";

const createGraphEntitiesMock = ({
  tagRecords = [],
  labelRecords = [],
  recentRecords = [],
}: {
  tagRecords?: any[];
  labelRecords?: any[];
  recentRecords?: any[];
} = {}) => ({
  where: vi.fn((index: string) => {
    if (index === "tags") {
      return {
        equals: vi.fn().mockReturnValue({
          and: vi.fn().mockReturnValue({
            toArray: vi.fn().mockResolvedValue(tagRecords),
          }),
        }),
      };
    }

    if (index === "labels") {
      return {
        equals: vi.fn().mockReturnValue({
          and: vi.fn().mockReturnValue({
            toArray: vi.fn().mockResolvedValue(labelRecords),
          }),
        }),
      };
    }

    if (index === "[vaultId+lastModified]") {
      return {
        between: vi.fn().mockReturnValue({
          reverse: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              toArray: vi.fn().mockResolvedValue(recentRecords),
            }),
          }),
        }),
      };
    }

    throw new Error(`Unexpected graphEntities index: ${index}`);
  }),
  orderBy: vi.fn(),
});

describe("WorldServiceImplementation", () => {
  it("returns vault metadata with fallbacks", async () => {
    const get = vi.fn().mockResolvedValue({
      id: "vault-1",
      name: "Moonfall",
      tagline: "A world hanging by moonlight",
      description: "A dark world",
      coverImage: "cover.webp",
      lastModified: 123,
    });
    const put = vi.fn().mockResolvedValue(undefined);
    const service = new WorldServiceImplementation({
      db: {
        vaultMetadata: { get, put } as any,
        graphEntities: { where: vi.fn() } as any,
        entityContent: { get: vi.fn() } as any,
      },
    });

    await expect(service.getMetadata("vault-1")).resolves.toEqual({
      id: "vault-1",
      name: "Moonfall",
      tagline: "A world hanging by moonlight",
      description: "A dark world",
      coverImage: "cover.webp",
    });
    expect(get).toHaveBeenCalledWith("vault-1");
  });

  it("returns an empty name when vault metadata is missing", async () => {
    const get = vi.fn().mockResolvedValue(undefined);
    const service = new WorldServiceImplementation({
      db: {
        vaultMetadata: { get, put: vi.fn() } as any,
        graphEntities: createGraphEntitiesMock() as any,
        entityContent: { get: vi.fn() } as any,
      },
    });

    await expect(service.getMetadata("vault-1")).resolves.toEqual({
      id: "vault-1",
      name: "",
      tagline: undefined,
      description: undefined,
      coverImage: undefined,
    });
  });

  it("updates vault metadata while preserving existing fields", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({
        id: "vault-1",
        name: "Old name",
        tagline: "Old tagline",
        description: "Old description",
        coverImage: "old.webp",
        lastModified: 10,
      })
      .mockResolvedValueOnce({
        id: "vault-1",
        name: "Old name",
        tagline: "Old tagline",
        description: "Old description",
        coverImage: "old.webp",
        lastModified: 10,
      });
    const put = vi.fn().mockResolvedValue(undefined);
    const service = new WorldServiceImplementation({
      clock: { now: () => 1000 },
      db: {
        vaultMetadata: { get, put } as any,
        graphEntities: createGraphEntitiesMock() as any,
        entityContent: { get: vi.fn() } as any,
      },
    });

    await service.updateMetadata("vault-1", { description: "New" });

    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "vault-1",
        name: "Old name",
        tagline: "Old tagline",
        description: "New",
        coverImage: "old.webp",
        lastModified: 1000,
      }),
    );
  });

  it("selects the most recently modified frontpage entity from tag and label indexes", async () => {
    const records = [
      {
        id: "older",
        title: "Older",
        type: "npc",
        tags: ["frontpage"],
        lastModified: 10,
      },
      {
        id: "newer",
        title: "Newer",
        type: "location",
        labels: ["frontpage"],
        lastModified: 20,
      },
    ];
    const service = new WorldServiceImplementation({
      db: {
        vaultMetadata: { get: vi.fn(), put: vi.fn() } as any,
        graphEntities: createGraphEntitiesMock({
          tagRecords: [records[0]],
          labelRecords: [records[1]],
        }) as any,
        entityContent: {
          get: vi.fn().mockResolvedValue({ content: "Front page body" }),
        } as any,
      },
    });

    await expect(service.getFrontPageEntity("vault-1")).resolves.toEqual({
      id: "newer",
      content: "Front page body",
      chronicle: "Front page body",
      image: undefined,
      thumbnail: undefined,
    });
  });

  it("returns recent activity cards from graph data and entity content", async () => {
    const service = new WorldServiceImplementation({
      db: {
        vaultMetadata: { get: vi.fn(), put: vi.fn() } as any,
        graphEntities: createGraphEntitiesMock({
          tagRecords: [
            {
              id: "front",
              title: "Front",
              type: "npc",
              labels: ["frontpage"],
              filePath: "front.md",
              lastModified: 3,
            },
          ],
          recentRecords: [
            {
              id: "b",
              title: "B",
              type: "location",
              tags: ["location"],
              filePath: "b.md",
              lastModified: 2,
            },
            {
              id: "a",
              title: "A",
              type: "npc",
              tags: ["npc"],
              filePath: "a.md",
              lastModified: 1,
            },
          ],
        }) as any,
        entityContent: {
          get: vi
            .fn()
            .mockResolvedValueOnce({ content: "Front content." })
            .mockResolvedValueOnce({ content: "First content paragraph." })
            .mockResolvedValueOnce({ content: "Second content paragraph." }),
        } as any,
      },
    });

    const result = await service.getRecentActivity("vault-1", 3);

    expect(result).toEqual([
      expect.objectContaining({
        id: "front",
        path: "front.md",
        type: "npc",
        labels: ["frontpage"],
        lastModified: 3,
      }),
      expect.objectContaining({
        id: "b",
        title: "B",
        path: "b.md",
        type: "location",
        tags: ["location"],
        lastModified: 2,
      }),
      expect.objectContaining({
        id: "a",
        title: "A",
        path: "a.md",
        type: "npc",
        tags: ["npc"],
        lastModified: 1,
      }),
    ]);
    expect(result[0].excerpt.length).toBeGreaterThan(0);
  });

  it("truncates correctly when the limit is less than the number of pinned records", async () => {
    const service = new WorldServiceImplementation({
      db: {
        vaultMetadata: { get: vi.fn(), put: vi.fn() } as any,
        graphEntities: createGraphEntitiesMock({
          tagRecords: [
            {
              id: "front1",
              title: "Front 1",
              type: "npc",
              lastModified: 3,
              labels: ["frontpage"],
            },
            {
              id: "front2",
              title: "Front 2",
              type: "npc",
              lastModified: 5,
              labels: ["frontpage"],
            },
          ],
          recentRecords: [
            { id: "new", title: "New", type: "location", lastModified: 6 },
          ],
        }) as any,
        entityContent: {
          get: vi.fn().mockResolvedValue({ content: "body" }),
        } as any,
      },
    });

    const result = await service.getRecentActivity("vault-1", 1);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("front2");
  });

  it("skips recent candidates that are already pinned", async () => {
    const service = new WorldServiceImplementation({
      db: {
        vaultMetadata: { get: vi.fn(), put: vi.fn() } as any,
        graphEntities: createGraphEntitiesMock({
          tagRecords: [
            {
              id: "pinned1",
              title: "Pinned 1",
              type: "npc",
              lastModified: 3,
              labels: ["frontpage"],
            },
          ],
          recentRecords: [
            // Pinned record appears in recent as well
            { id: "pinned1", title: "Pinned 1", type: "npc", lastModified: 3 },
            {
              id: "unpinned1",
              title: "Unpinned 1",
              type: "location",
              lastModified: 1,
            },
          ],
        }) as any,
        entityContent: {
          get: vi.fn().mockResolvedValue({ content: "body" }),
        } as any,
      },
    });

    const result = await service.getRecentActivity("vault-1", 5);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("pinned1");
    expect(result[1].id).toBe("unpinned1");
  });

  describe("generateWorldBriefing", () => {
    it("uses generateWorldBriefingWithTools when tool calling is wired and persists metadata", async () => {
      const put = vi.fn().mockResolvedValue(undefined);
      const get = vi.fn().mockResolvedValue({
        id: "vault-1",
        name: "Moonfall",
        lastModified: 10,
      });
      const generateResponse = vi.fn();
      const generateToolTurn = vi.fn();
      const generateWorldBriefingWithTools = vi
        .fn()
        .mockResolvedValue("  Three paragraphs grounded in vault hubs.  ");

      const service = new WorldServiceImplementation({
        clock: { now: () => 500 },
        db: {
          vaultMetadata: { get, put } as any,
          graphEntities: createGraphEntitiesMock() as any,
          entityContent: { get: vi.fn() } as any,
        },
        getApiKey: () => "key-1",
        getSummaryModel: () => "gemini-3.5-flash-lite",
        getSummaryGenerator: () => ({
          generateResponse,
          generateToolTurn,
        }),
        generateWorldBriefingWithTools,
      });

      const controller = new AbortController();
      const result = await service.generateWorldBriefing(
        "vault-1",
        "Briefing prompt",
        { signal: controller.signal },
      );

      expect(result).toBe("Three paragraphs grounded in vault hubs.");
      expect(generateWorldBriefingWithTools).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: "key-1",
          modelName: "gemini-3.5-flash-lite",
          promptBase: "Briefing prompt",
          vaultId: "vault-1",
          signal: controller.signal,
          generateToolTurn: expect.any(Function),
        }),
      );
      expect(generateResponse).not.toHaveBeenCalled();
      expect(put).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "vault-1",
          description: "Three paragraphs grounded in vault hubs.",
          lastModified: 500,
        }),
      );
    });

    it("falls back to generateResponse when generateWorldBriefingWithTools returns null", async () => {
      const put = vi.fn().mockResolvedValue(undefined);
      const generateResponse = vi.fn(
        async (_k, _q, _h, _c, _m, onUpdate: (partial: string) => void) => {
          onUpdate("Fallback briefing prose.");
        },
      );
      const service = new WorldServiceImplementation({
        db: {
          vaultMetadata: {
            get: vi.fn().mockResolvedValue({ id: "vault-1" }),
            put,
          } as any,
          graphEntities: createGraphEntitiesMock() as any,
          entityContent: { get: vi.fn() } as any,
        },
        getSummaryGenerator: () => ({
          generateResponse,
          generateToolTurn: vi.fn(),
        }),
        generateWorldBriefingWithTools: vi.fn().mockResolvedValue(null),
      });

      const result = await service.generateWorldBriefing(
        "vault-1",
        "Briefing prompt",
      );

      expect(result).toBe("Fallback briefing prose.");
      expect(generateResponse).toHaveBeenCalledTimes(1);
      expect(put).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "vault-1",
          description: "Fallback briefing prose.",
        }),
      );
    });

    it("aborts cleanly before or during generation without saving metadata", async () => {
      const put = vi.fn().mockResolvedValue(undefined);
      const controller = new AbortController();
      const generateWorldBriefingWithTools = vi.fn(async () => {
        controller.abort();
        return "Stale output that must not be saved";
      });
      const service = new WorldServiceImplementation({
        db: {
          vaultMetadata: { get: vi.fn(), put } as any,
          graphEntities: createGraphEntitiesMock() as any,
          entityContent: { get: vi.fn() } as any,
        },
        getSummaryGenerator: () => ({
          generateResponse: vi.fn(),
          generateToolTurn: vi.fn(),
        }),
        generateWorldBriefingWithTools,
      });

      await expect(
        service.generateWorldBriefing("vault-1", "Prompt", {
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(put).not.toHaveBeenCalled();

      await expect(
        service.generateWorldBriefing("vault-1", "Prompt", {
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(generateWorldBriefingWithTools).toHaveBeenCalledTimes(1);
      expect(put).not.toHaveBeenCalled();
    });
  });
});
