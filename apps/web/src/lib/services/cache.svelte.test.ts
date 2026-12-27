import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock Svelte 5 $state
vi.stubGlobal("$state", {
  snapshot: vi.fn((x) => x),
});

vi.mock("../utils/entity-db", () => ({
  entityDb: {
    graphEntities: {
      where: vi.fn().mockReturnThis(),
      equals: vi.fn().mockReturnThis(),
      toArray: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue(null),
      first: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    },
    entityContent: {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      where: vi.fn().mockReturnThis(),
      equals: vi.fn().mockReturnThis(),
      first: vi.fn().mockResolvedValue(null),
      toArray: vi.fn().mockResolvedValue([]),
      offset: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      count: vi.fn().mockResolvedValue(0),
    },
    searchIndex: {
      delete: vi.fn().mockResolvedValue(undefined),
    },
    transaction: vi.fn().mockImplementation((_mode, _stores, task) => task()),
  },
}));

vi.mock("../stores/debug.svelte", () => ({
  debugStore: {
    log: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

import { CacheService } from "./cache.svelte";
import { entityDb } from "../utils/entity-db";
import { debugStore } from "../stores/debug.svelte";

describe("CacheService", () => {
  let service: CacheService;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("$state", {
      snapshot: vi.fn((x) => x),
    });
    service = new CacheService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("preloadVault", () => {
    it("reports preload duration using the injected measurement clock", async () => {
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValue([]);
      const measureClock = {
        now: vi.fn().mockReturnValueOnce(100).mockReturnValueOnce(112.34),
      };
      const measuredService = new CacheService(measureClock);

      await measuredService.preloadVault("v1");

      expect(measureClock.now).toHaveBeenCalledTimes(2);
      expect(debugStore.log).toHaveBeenCalledWith(
        "[CacheService] Preloaded 0 graph entities in 12.34ms",
      );
    });

    it("should load entities into memory", async () => {
      const mockRecord = {
        vaultId: "v1",
        filePath: "f1.md",
        id: "e1",
        title: "E1",
        lastModified: 100,
      };
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValue([mockRecord]);

      await service.preloadVault("v1");

      const hit = await service.get("v1:f1.md");
      expect(hit?.entity.title).toBe("E1");
    });

    it("does not wait for full content rows during warm preload", async () => {
      const mockRecord = {
        vaultId: "v1",
        filePath: "f1.md",
        id: "e1",
        title: "E1",
        contentPreview: "A bounded preview",
        contentPreviewVersion: 1,
        lastModified: 100,
      };
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValue([mockRecord]);
      vi.mocked(entityDb.entityContent.toArray).mockImplementation(
        () => new Promise(() => {}) as any,
      );

      const result = await service.preloadVault("v1");

      expect(result.get("v1:f1.md")?.entity.content).toBe("A bounded preview");
      expect(result.get("v1:f1.md")?.entity.contentLoaded).toBe(false);
    });

    it("backfills legacy previews in a retryable batch", async () => {
      const graphRecord = {
        vaultId: "v1",
        filePath: "f1.md",
        id: "e1",
        title: "E1",
        lastModified: 100,
      };
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValue([
        graphRecord,
      ]);
      vi.mocked(entityDb.entityContent.toArray)
        .mockResolvedValueOnce([
          {
            vaultId: "v1",
            entityId: "e1",
            content: "Legacy body",
            lore: "Hidden lore",
          },
        ])
        .mockResolvedValueOnce([]);
      vi.mocked(entityDb.graphEntities.get).mockResolvedValue(graphRecord);

      await service.preloadVault("v1");
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(entityDb.graphEntities.put).toHaveBeenCalledWith(
        expect.objectContaining({
          contentPreview: "Legacy body",
          contentPreviewVersion: 1,
        }),
      );
    });
  });

  describe("preloadVault reuse", () => {
    const record = (id: string) => ({
      vaultId: "v1",
      filePath: `${id}.md`,
      id,
      title: id,
      lastModified: 100,
    });
    const reads = () => vi.mocked(entityDb.graphEntities.toArray);

    beforeEach(() => {
      reads().mockClear();
      reads().mockResolvedValue([record("e1")] as any);
    });

    it("hands back the snapshot it already holds, without reading the table again", async () => {
      const first = await service.preloadVault("v1");
      const again = await service.preloadVault("v1", { reuse: true });

      expect(again).toBe(first);
      expect(reads()).toHaveBeenCalledTimes(1);
    });

    it("still reads the table again when reuse is not requested (negative)", async () => {
      await service.preloadVault("v1");
      await service.preloadVault("v1");

      expect(reads()).toHaveBeenCalledTimes(2);
    });

    it("does not reuse another vault's snapshot (negative)", async () => {
      await service.preloadVault("v1");
      await service.preloadVault("v2", { reuse: true });

      expect(reads()).toHaveBeenCalledTimes(2);
    });

    it("reads again once the snapshot has been invalidated (negative)", async () => {
      await service.preloadVault("v1");
      service.invalidatePreload();
      await service.preloadVault("v1", { reuse: true });

      expect(reads()).toHaveBeenCalledTimes(2);
    });

    it("reads when nothing has been preloaded yet", async () => {
      const map = await service.preloadVault("v1", { reuse: true });

      expect(reads()).toHaveBeenCalledTimes(1);
      expect(map.size).toBe(1);
    });

    it("includes a write made after the first preload, as it stays current", async () => {
      await service.preloadVault("v1");
      await service.set("v1:e2.md", 200, {
        id: "e2",
        title: "Written later",
      } as any);

      const again = await service.preloadVault("v1", { reuse: true });

      expect(again.get("v1:e2.md")?.entity.title).toBe("Written later");
      expect(reads()).toHaveBeenCalledTimes(1);
    });
  });

  describe("set", () => {
    it("should update in-memory cache if active", async () => {
      await service.preloadVault("v1");
      const entity = {
        id: "e1",
        title: "Cached",
        type: "npc",
        tags: [],
        labels: [],
        connections: [],
        content: "C",
        lore: "L",
      } as any;

      await service.set("v1:f1.md", 400, entity);

      const hit = await service.get("v1:f1.md");
      expect(hit).toBeDefined();
      expect(hit?.entity.title).toBe("Cached");
    });

    it("should preserve soundBite fields during cache operations", async () => {
      await service.preloadVault("v1");
      const entity = {
        id: "e1",
        title: "Emese Kovács",
        type: "character",
        tags: [],
        labels: [],
        connections: [],
        content: "",
        soundBite: {
          transcript: "They think they can break me...",
          audioFile: "audio/emese-kov-cs_soundbite.wav",
          voiceMode: "entity",
          voiceProfile: {
            gender: "female",
            ageRange: "young-adult",
            accent: "Rugged frontier with a lilt",
            tone: "Defiant",
          },
          generatedAt: 1779719690500,
        },
      } as any;

      await service.set("v1:f1.md", 400, entity);

      const hit = await service.get("v1:f1.md");
      expect(hit).toBeDefined();
      expect(hit?.entity.soundBite).toEqual(entity.soundBite);
    });

    it("should preserve parent, visibility, temporal, and other fields during cache operations", async () => {
      await service.preloadVault("v1");
      const entity = {
        id: "e1",
        title: "Emese Kovács",
        type: "character",
        tags: [],
        labels: [],
        connections: [],
        content: "",
        parent: "parent-id",
        date: { precision: "year", year: 2026, calendarRevision: 1 },
        start_date: { precision: "year", year: 2025, calendarRevision: 1 },
        end_date: { precision: "year", year: 2027, calendarRevision: 1 },
        visibility: "hidden",
        discoverySource: "search",
        lastUpdated: 12345678,
      } as any;

      await service.set("v1:f1.md", 400, entity);

      const hit = await service.get("v1:f1.md");
      expect(hit).toBeDefined();
      expect(hit?.entity.parent).toBe("parent-id");
      expect(hit?.entity.date).toEqual(entity.date);
      expect(hit?.entity.start_date).toEqual(entity.start_date);
      expect(hit?.entity.end_date).toEqual(entity.end_date);
      expect(hit?.entity.visibility).toBe("hidden");
      expect(hit?.entity.discoverySource).toBe("search");
      expect(hit?.entity.lastUpdated).toBe(12345678);
    });
  });

  describe("remove", () => {
    it("should remove entity from DB and in-memory cache", async () => {
      // 1. Setup in-memory cache
      const mockRecord = {
        vaultId: "v1",
        filePath: "f1.md",
        id: "e1",
        title: "E1",
        lastModified: 100,
      };
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValue([mockRecord]);
      await service.preloadVault("v1");

      // Verify it's there
      expect(await service.get("v1:f1.md")).toBeDefined();

      // 2. Remove it
      await service.remove("v1:f1.md");

      // 3. Verify it's gone from memory
      expect(await service.get("v1:f1.md")).toBeNull();

      // 4. Verify DB was called
      expect(entityDb.graphEntities.delete).toHaveBeenCalled();
      expect(entityDb.entityContent.delete).toHaveBeenCalledWith(["v1", "e1"]);
    });

    it("should handle removal without entityId from preloaded hit", async () => {
      await service.remove("v1:f1.md");
      expect(entityDb.graphEntities.delete).toHaveBeenCalled();
      // entityContent.delete shouldn't be called if entityId not found in memory
      expect(entityDb.entityContent.delete).not.toHaveBeenCalled();
    });
  });

  describe("clearVault", () => {
    it("should delete all records for vault", async () => {
      await service.clearVault("v1");
      expect(entityDb.transaction).toHaveBeenCalled();
      expect(entityDb.searchIndex.delete).toHaveBeenCalledWith("v1");
    });
  });

  describe("getEntityContent", () => {
    it("should load content from DB", async () => {
      vi.mocked(entityDb.entityContent.get).mockResolvedValue({
        content: "C",
        lore: "L",
      });
      const result = await service.getEntityContent("v1", "e1");
      expect(result).toEqual({ content: "C", lore: "L" });
    });
  });

  describe("isVaultContentEmpty", () => {
    it("should return true if count is 0", async () => {
      vi.mocked(entityDb.entityContent.count).mockResolvedValue(0);
      expect(await service.isVaultContentEmpty("v1")).toBe(true);
    });
  });

  describe("get with preload guard", () => {
    it("returns null directly from memory on miss when the requested vault is preloaded", async () => {
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValue([
        {
          vaultId: "v1",
          filePath: "present.md",
          id: "e1",
          title: "Present",
          lastModified: 100,
        },
      ]);
      await service.preloadVault("v1");
      vi.mocked(entityDb.graphEntities.where).mockClear();
      vi.mocked(entityDb.graphEntities.first).mockClear();

      const miss = await service.get("v1:missing.md");

      expect(miss).toBeNull();
      expect(entityDb.graphEntities.where).not.toHaveBeenCalled();
      expect(entityDb.graphEntities.first).not.toHaveBeenCalled();
    });

    it("falls through to Dexie when a different vault is preloaded", async () => {
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValue([
        {
          vaultId: "v1",
          filePath: "a.md",
          id: "e1",
          title: "V1 A",
          lastModified: 100,
        },
      ]);
      await service.preloadVault("v1");
      vi.mocked(entityDb.graphEntities.first).mockResolvedValueOnce({
        vaultId: "v2",
        filePath: "a.md",
        id: "e2",
        title: "V2 A",
        lastModified: 200,
      });

      const hit = await service.get("v2:a.md");

      expect(hit?.entity.title).toBe("V2 A");
      expect(entityDb.graphEntities.where).toHaveBeenCalledWith(
        "[vaultId+filePath]",
      );
      expect(entityDb.graphEntities.equals).toHaveBeenCalledWith([
        "v2",
        "a.md",
      ]);
      expect(entityDb.graphEntities.first).toHaveBeenCalledTimes(1);
    });
  });

  describe("getVaultEntries", () => {
    it("reuses the preloaded snapshot for the matching vault without querying Dexie or calling preloadVault", async () => {
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValue([
        {
          vaultId: "v1",
          filePath: "chars/hero.md",
          id: "hero",
          title: "Hero",
          lastModified: 100,
        },
      ]);
      await service.preloadVault("v1");
      // Inject a mismatched-prefix key into preloaded to ensure prefix filtering holds
      (service as any).preloaded.set("v2:other.md", {
        lastModified: 50,
        entity: { id: "other", title: "Other" },
      });

      const preloadSpy = vi.spyOn(service, "preloadVault");
      vi.mocked(entityDb.graphEntities.toArray).mockClear();

      const entries = await service.getVaultEntries("v1");

      expect(preloadSpy).not.toHaveBeenCalled();
      expect(entityDb.graphEntities.toArray).not.toHaveBeenCalled();
      expect(Array.from(entries.keys())).toEqual(["chars/hero.md"]);
      expect(entries.get("chars/hero.md")?.entity.title).toBe("Hero");
      expect(entries.get("chars/hero.md")?.entity._path).toEqual([
        "chars",
        "hero.md",
      ]);
    });

    it("issues one bulk Dexie read when not preloaded and does not mutate this.preloaded", async () => {
      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValueOnce([
        {
          vaultId: "v1",
          filePath: "a.md",
          id: "e1",
          title: "V1",
          lastModified: 100,
        },
      ]);
      await service.preloadVault("v1");

      vi.mocked(entityDb.graphEntities.toArray).mockResolvedValueOnce([
        {
          vaultId: "v2",
          filePath: "b.md",
          id: "e2",
          title: "V2",
          lastModified: 200,
        },
      ]);

      const entries = await service.getVaultEntries("v2");

      expect(entityDb.graphEntities.where).toHaveBeenLastCalledWith("vaultId");
      expect(entityDb.graphEntities.equals).toHaveBeenLastCalledWith("v2");
      expect(entries.get("b.md")?.entity.title).toBe("V2");
      expect(service.getPreloadedEntities("v2")).toEqual([]);
      expect(service.getPreloadedEntities("v1").map((e) => e.id)).toEqual([
        "e1",
      ]);
    });

    it("propagates Dexie errors instead of swallowing them", async () => {
      vi.mocked(entityDb.graphEntities.toArray).mockRejectedValueOnce(
        new Error("Dexie read error"),
      );

      await expect(service.getVaultEntries("v1")).rejects.toThrow(
        "Dexie read error",
      );
    });
  });
});
