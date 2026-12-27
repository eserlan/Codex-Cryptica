import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { VaultRepository } from "./repository.svelte";
import type { IFileIOAdapter } from "./repository.svelte";

describe("VaultRepository", () => {
  let repository: VaultRepository;
  let mockAdapter: ReturnType<typeof vi.mocked<IFileIOAdapter>>;

  beforeEach(() => {
    mockAdapter = {
      walkDirectory: vi.fn(),
      readFileAsText: vi.fn(),
      writeEntityFile: vi.fn().mockResolvedValue(undefined),
      getCachedEntity: vi.fn().mockResolvedValue(null),
      setCachedEntity: vi.fn().mockResolvedValue(undefined),
      parseMarkdown: vi.fn(),
    } as any;

    repository = new VaultRepository(mockAdapter);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should initialize empty entities", () => {
    expect(repository.entities).toEqual({});
  });

  it("should load files and populate entities", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockFiles = [
      {
        path: ["test1.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
      {
        path: ["test2.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 200 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.readFileAsText.mockResolvedValue("mock content");
    mockAdapter.parseMarkdown
      .mockReturnValueOnce({ id: "e1", title: "Entity 1" } as any)
      .mockReturnValueOnce({ id: "e2", title: "Entity 2" } as any);

    const onProgress = vi.fn();
    const result = await repository.loadFiles(
      "vault-1",
      mockHandle,
      onProgress,
    );

    expect(result).toHaveProperty("e1");
    expect(result).toHaveProperty("e2");
    expect(repository.entities).toEqual(result);
    expect(onProgress).toHaveBeenCalled();
  });

  it("should exclude files under reserved internal directories (#2735)", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockFiles = [
      {
        path: ["test1.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
      {
        path: ["_tables", "barrowmaze-random-rumour-table.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
      {
        path: ["_decks", "some-deck.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
      {
        path: ["files", "uuid-upload.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.readFileAsText.mockResolvedValue("mock content");
    mockAdapter.parseMarkdown.mockReturnValue({
      id: "e1",
      title: "Entity 1",
    } as any);

    const result = await repository.loadFiles("vault-1", mockHandle);

    expect(Object.keys(result)).toEqual(["e1"]);
    expect(mockAdapter.readFileAsText).toHaveBeenCalledTimes(1);
  });

  it("should use cached entities if lastModified matches", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockFiles = [
      {
        path: ["test1.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.getCachedEntity.mockResolvedValue({
      lastModified: 100,
      entity: { id: "e1", type: "note", title: "Cached Entity" } as any,
    });

    await repository.loadFiles("vault-1", mockHandle);

    expect(mockAdapter.readFileAsText).not.toHaveBeenCalled();
    expect(repository.entities["e1"].title).toBe("Cached Entity");
  });

  describe("cache hits that match what is already in memory", () => {
    const file = (name: string, lastModified: number) => ({
      path: [name],
      handle: { getFile: vi.fn().mockResolvedValue({ lastModified }) },
    });

    it("leaves the entity map untouched so nothing downstream re-renders", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      mockAdapter.walkDirectory.mockResolvedValue([file("a.md", 100)] as any);
      mockAdapter.getCachedEntity.mockResolvedValue({
        lastModified: 100,
        entity: { id: "e1", type: "note", title: "A", updatedAt: 5 } as any,
      });

      await repository.loadFiles("vault-1", handle);
      const seeded = repository.entities;
      repository.entities["e1"].content = "body loaded later";

      const onProgress = vi.fn();
      await repository.loadFiles("vault-1", handle, onProgress);

      expect(repository.entities).toBe(seeded);
      expect(repository.entities["e1"].content).toBe("body loaded later");
      // Callers are still told about the chunk.
      expect(onProgress).toHaveBeenCalledTimes(1);
    });

    it("still applies a cache hit whose entity differs from memory (negative)", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      mockAdapter.walkDirectory.mockResolvedValue([file("a.md", 100)] as any);
      mockAdapter.getCachedEntity.mockResolvedValue({
        lastModified: 100,
        entity: { id: "e1", type: "note", title: "A", updatedAt: 5 } as any,
      });
      await repository.loadFiles("vault-1", handle);

      mockAdapter.getCachedEntity.mockResolvedValue({
        lastModified: 100,
        entity: { id: "e1", type: "note", title: "B", updatedAt: 9 } as any,
      });
      await repository.loadFiles("vault-1", handle);

      expect(repository.entities["e1"].title).toBe("B");
    });
  });

  it("drops the cache row of an entity that is gone from disk, and survives a cache failure", async () => {
    const handle = {} as FileSystemDirectoryHandle;
    const removeCachedEntity = vi.fn().mockResolvedValue(undefined);
    (mockAdapter as any).removeCachedEntity = removeCachedEntity;
    repository.entities = {
      gone: { id: "gone", type: "note", title: "Gone", _path: ["gone.md"] },
    } as any;
    mockAdapter.walkDirectory.mockResolvedValue([]);

    await repository.loadFiles("vault-1", handle);

    expect(repository.entities["gone"]).toBeUndefined();
    expect(removeCachedEntity).toHaveBeenCalledWith("vault-1", "gone.md");

    // A failing cache must not fail the load.
    removeCachedEntity.mockRejectedValue(new Error("idb down"));
    repository.entities = {
      gone2: { id: "gone2", type: "note", title: "Gone", _path: ["g2.md"] },
    } as any;
    await expect(
      repository.loadFiles("vault-1", handle),
    ).resolves.toBeDefined();
    expect(repository.entities["gone2"]).toBeUndefined();
  });

  it("should save entity to disk", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockEntity = { id: "e1", title: "Test" } as any;

    await repository.saveToDisk(mockHandle, "vault-1", mockEntity, false);

    expect(mockAdapter.writeEntityFile).toHaveBeenCalledWith(
      mockHandle,
      "vault-1",
      mockEntity,
    );
  });

  it("should skip saving to disk if guest", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockEntity = { id: "e1", title: "Test" } as any;

    await repository.saveToDisk(mockHandle, "vault-1", mockEntity, true);

    expect(mockAdapter.writeEntityFile).not.toHaveBeenCalled();
  });

  it("should queue scheduled saves", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockEntity = { id: "e1", title: "Test" } as any;
    const onStatusChange = vi.fn();

    // Delay the write to simulate async queue
    mockAdapter.writeEntityFile.mockImplementation(
      () => new Promise((resolve) => setTimeout(resolve, 10)),
    );

    const savePromise = repository.scheduleSave(
      mockHandle,
      "vault-1",
      mockEntity,
      false,
      onStatusChange,
    );

    expect(onStatusChange).toHaveBeenCalledWith("saving");
    expect(repository.pendingSaveCount).toBe(1);

    await savePromise;

    expect(onStatusChange).toHaveBeenCalledWith("idle");
    expect(repository.pendingSaveCount).toBe(0);
  });

  it("should handle save errors", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockEntity = { id: "e1", title: "Test" } as any;
    const onStatusChange = vi.fn();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockAdapter.writeEntityFile.mockRejectedValue(new Error("Write failed"));

    await repository.scheduleSave(
      mockHandle,
      "vault-1",
      mockEntity,
      false,
      onStatusChange,
    );

    expect(onStatusChange).toHaveBeenCalledWith("error");
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("should remove entities that no longer exist on disk", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;

    // Setup initial entities with _path
    repository.entities = {
      e1: { id: "e1", title: "E1", _path: ["e1.md"] } as any,
      e2: { id: "e2", title: "E2", _path: ["e2.md"] } as any,
      local: { id: "local", title: "Local" } as any, // No _path, should be preserved
    };

    // New scan only finds e1
    const mockFiles = [
      {
        path: ["e1.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.getCachedEntity.mockResolvedValue({
      lastModified: 100,
      entity: { id: "e1", type: "note", title: "E1" } as any,
    });

    await repository.loadFiles("vault-1", mockHandle);

    expect(repository.entities).toHaveProperty("e1");
    expect(repository.entities).not.toHaveProperty("e2");
    expect(repository.entities).toHaveProperty("local");
  });

  it("should handle parseMarkdown failures", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockFiles = [
      {
        path: ["bad.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.readFileAsText.mockResolvedValue("bad content");
    mockAdapter.parseMarkdown.mockReturnValue(null);

    const result = await repository.loadFiles("vault-1", mockHandle);

    expect(result).toEqual({});
  });

  it("should support .markdown extension", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    const mockFiles = [
      {
        path: ["test.markdown"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.getCachedEntity.mockResolvedValue({
      lastModified: 100,
      entity: { id: "e1", type: "note", title: "Markdown" } as any,
    });

    await repository.loadFiles("vault-1", mockHandle);
    expect(repository.entities).toHaveProperty("e1");
  });

  it("should not overwrite newer memory entities with older disk scan results", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;

    // Memory has a newer version
    repository.entities = {
      e1: { id: "e1", title: "New", updatedAt: 200 } as any,
    };

    // Disk scan finds an older version
    const mockFiles = [
      {
        path: ["e1.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.getCachedEntity.mockResolvedValue({
      lastModified: 100,
      entity: { id: "e1", type: "note", title: "Old", updatedAt: 100 } as any,
    });

    await repository.loadFiles("vault-1", mockHandle);

    expect(repository.entities["e1"].title).toBe("New");
  });

  it("should merge content and lore correctly when they are empty in scan result", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;

    // Memory has content
    repository.entities = {
      e1: {
        id: "e1",
        title: "E1",
        content: "Existing Content",
        lore: "Existing Lore",
      } as any,
    };

    // Disk scan finds entity but with empty strings (cache hit style)
    const mockFiles = [
      {
        path: ["e1.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.getCachedEntity.mockResolvedValue({
      lastModified: 100,
      entity: {
        id: "e1",
        type: "note",
        title: "E1",
        content: "",
        lore: "",
      } as any,
    });

    await repository.loadFiles("vault-1", mockHandle);

    expect(repository.entities["e1"].content).toBe("Existing Content");
    expect(repository.entities["e1"].lore).toBe("Existing Lore");
  });

  it("should overwrite content and lore when scan result has new values", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    repository.entities = {
      e1: {
        id: "e1",
        title: "E1",
        content: "Old Content",
        lore: "Old Lore",
      } as any,
    };

    const mockFiles = [
      {
        path: ["e1.md"],
        handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
      },
    ];

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.getCachedEntity.mockResolvedValue({
      lastModified: 100,
      entity: {
        id: "e1",
        type: "note",
        title: "E1",
        content: "New Content",
        lore: "New Lore",
      } as any,
    });

    await repository.loadFiles("vault-1", mockHandle);

    expect(repository.entities["e1"].content).toBe("New Content");
    expect(repository.entities["e1"].lore).toBe("New Lore");
  });

  it("should yield between chunks without imposing a fixed delay", async () => {
    const mockHandle = {} as FileSystemDirectoryHandle;
    // CHUNK_SIZE is 40
    const mockFiles = Array.from({ length: 45 }, (_, i) => ({
      path: [`test${i}.md`],
      handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 100 }) },
    }));

    mockAdapter.walkDirectory.mockResolvedValue(mockFiles as any);
    mockAdapter.getCachedEntity.mockResolvedValue({
      lastModified: 100,
      entity: { id: "some-id", type: "note", title: "title" } as any,
    });

    const yieldSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      await repository.loadFiles("vault-1", mockHandle);
      expect(yieldSpy).toHaveBeenCalledWith(expect.any(Function), 0);
    } finally {
      yieldSpy.mockRestore();
    }
  });

  it("should clear entities", () => {
    repository.entities = { e1: {} as any };
    repository.clear();
    expect(repository.entities).toEqual({});
  });

  it("should wait for all saves", async () => {
    const waitSpy = vi.spyOn(repository.saveQueue, "waitForAll");
    await repository.waitForAllSaves();
    expect(waitSpy).toHaveBeenCalled();
  });

  describe("bulk cache read and single-publish batching (#6504)", () => {
    const makeFile = (name: string, lastModified = 100) => ({
      path: [name],
      handle: { getFile: vi.fn().mockResolvedValue({ lastModified }) },
    });

    const spyEntitiesSetter = (repo: VaultRepository) => {
      const desc =
        Object.getOwnPropertyDescriptor(repo, "entities") ??
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(repo),
          "entities",
        );
      if (!desc) {
        throw new Error("Expected entities property on VaultRepository");
      }
      const spy = vi.fn((_value: typeof repo.entities) => {});
      if (desc.get && desc.set) {
        Object.defineProperty(repo, "entities", {
          configurable: true,
          get() {
            return desc.get!.call(this);
          },
          set(value) {
            spy(value);
            desc.set!.call(this, value);
          },
        });
      } else {
        let current = desc.value;
        Object.defineProperty(repo, "entities", {
          configurable: true,
          enumerable: desc.enumerable ?? true,
          get() {
            return current;
          },
          set(value) {
            spy(value);
            current = value;
          },
        });
      }
      return spy;
    };

    it("uses getCachedEntitiesBulk for hits without calling per-file getCachedEntity or readFileAsText", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const getCachedEntitiesBulk = vi.fn().mockResolvedValue(
        new Map([
          [
            "a.md",
            {
              lastModified: 100,
              entity: { id: "e1", type: "note", title: "Bulk A" } as any,
            },
          ],
          [
            "sub/b.md",
            {
              lastModified: 200,
              entity: { id: "e2", type: "note", title: "Bulk B" } as any,
            },
          ],
        ]),
      );
      mockAdapter.getCachedEntitiesBulk = getCachedEntitiesBulk;
      mockAdapter.walkDirectory.mockResolvedValue([
        makeFile("a.md", 100),
        {
          path: ["sub", "b.md"],
          handle: { getFile: vi.fn().mockResolvedValue({ lastModified: 200 }) },
        },
      ] as any);

      const result = await repository.loadFiles("vault-1", handle);

      expect(getCachedEntitiesBulk).toHaveBeenCalledTimes(1);
      expect(getCachedEntitiesBulk).toHaveBeenCalledWith("vault-1");
      expect(mockAdapter.getCachedEntity).not.toHaveBeenCalled();
      expect(mockAdapter.readFileAsText).not.toHaveBeenCalled();
      expect(result.e1.title).toBe("Bulk A");
      expect(result.e2._path).toEqual(["sub", "b.md"]);
    });

    it("handles cold load with empty bulk cache without calling per-file getCachedEntity", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const getCachedEntitiesBulk = vi.fn().mockResolvedValue(new Map());
      const setCachedEntitiesBulk = vi.fn().mockResolvedValue(undefined);
      mockAdapter.getCachedEntitiesBulk = getCachedEntitiesBulk;
      mockAdapter.setCachedEntitiesBulk = setCachedEntitiesBulk;
      mockAdapter.walkDirectory.mockResolvedValue([
        makeFile("a.md", 100),
        makeFile("b.md", 200),
      ] as any);
      mockAdapter.readFileAsText.mockResolvedValue("body");
      mockAdapter.parseMarkdown
        .mockReturnValueOnce({ id: "e1", type: "note", title: "E1" } as any)
        .mockReturnValueOnce({ id: "e2", type: "note", title: "E2" } as any);

      const result = await repository.loadFiles("vault-1", handle);

      expect(getCachedEntitiesBulk).toHaveBeenCalledTimes(1);
      expect(mockAdapter.getCachedEntity).not.toHaveBeenCalled();
      expect(mockAdapter.readFileAsText).toHaveBeenCalledTimes(2);
      expect(setCachedEntitiesBulk).toHaveBeenCalledTimes(1);
      expect(Object.keys(result)).toEqual(["e1", "e2"]);
    });

    it("falls back to OPFS parse when getCachedEntitiesBulk rejects, without per-file getCachedEntity calls", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      mockAdapter.getCachedEntitiesBulk = vi
        .fn()
        .mockRejectedValue(new Error("IDB unavailable"));
      mockAdapter.walkDirectory.mockResolvedValue([
        makeFile("a.md", 100),
      ] as any);
      mockAdapter.readFileAsText.mockResolvedValue("disk body");
      mockAdapter.parseMarkdown.mockReturnValue({
        id: "e1",
        type: "note",
        title: "From Disk",
      } as any);

      try {
        const result = await repository.loadFiles("vault-1", handle);
        expect(mockAdapter.getCachedEntity).not.toHaveBeenCalled();
        expect(mockAdapter.readFileAsText).toHaveBeenCalledTimes(1);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(result.e1.title).toBe("From Disk");
      } finally {
        warnSpy.mockRestore();
      }
    });

    it("assigns repository.entities exactly once across 200 cold-loaded files (5 chunks)", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const count = 200;
      const files = Array.from({ length: count }, (_, i) =>
        makeFile(`e${i}.md`, 100),
      );
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(new Map());
      mockAdapter.walkDirectory.mockResolvedValue(files as any);
      mockAdapter.readFileAsText.mockResolvedValue("body");
      mockAdapter.parseMarkdown.mockImplementation((_text, filePath) => {
        const id = filePath[0].replace(/\.md$/, "");
        return {
          id,
          type: "note",
          title: id,
          _path: filePath,
        } as any;
      });

      const setterSpy = spyEntitiesSetter(repository);
      const onProgress = vi.fn();

      const result = await repository.loadFiles("vault-1", handle, onProgress);

      expect(Object.keys(result)).toHaveLength(count);
      expect(onProgress).toHaveBeenCalledTimes(5);
      expect(setterSpy).toHaveBeenCalledTimes(1);
    });

    it("performs zero setter writes and preserves object identity on identical 200-file warm reconcile", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const count = 200;
      const files = Array.from({ length: count }, (_, i) =>
        makeFile(`e${i}.md`, 100),
      );
      const cachedMap = new Map(
        Array.from({ length: count }, (_, i) => [
          `e${i}.md`,
          {
            lastModified: 100,
            entity: {
              id: `e${i}`,
              type: "note",
              title: `E${i}`,
              updatedAt: 50,
            } as any,
          },
        ]),
      );
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(cachedMap);
      mockAdapter.walkDirectory.mockResolvedValue(files as any);

      await repository.loadFiles("vault-1", handle);
      const seeded = repository.entities;

      const setterSpy = spyEntitiesSetter(repository);
      const onProgress = vi.fn();

      await repository.loadFiles("vault-1", handle, onProgress);

      expect(setterSpy).not.toHaveBeenCalled();
      expect(repository.entities).toBe(seeded);
      expect(onProgress).toHaveBeenCalledTimes(5);
    });

    it("combines multi-chunk updates and _path deletions into a single entities assignment", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const removeCachedEntity = vi.fn().mockResolvedValue(undefined);
      mockAdapter.removeCachedEntity = removeCachedEntity;
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(new Map());
      repository.entities = {
        deleted: {
          id: "deleted",
          type: "note",
          title: "Deleted",
          _path: ["deleted.md"],
        } as any,
        inMemoryOnly: {
          id: "inMemoryOnly",
          type: "note",
          title: "Local Draft",
        } as any,
      };

      const files = Array.from({ length: 85 }, (_, i) =>
        makeFile(`e${i}.md`, 100),
      );
      mockAdapter.walkDirectory.mockResolvedValue(files as any);
      mockAdapter.readFileAsText.mockResolvedValue("body");
      mockAdapter.parseMarkdown.mockImplementation((_text, filePath) => {
        const id = filePath[0].replace(/\.md$/, "");
        return {
          id,
          type: "note",
          title: id,
          _path: filePath,
        } as any;
      });

      const setterSpy = spyEntitiesSetter(repository);
      await repository.loadFiles("vault-1", handle);

      expect(setterSpy).toHaveBeenCalledTimes(1);
      expect(repository.entities.deleted).toBeUndefined();
      expect(repository.entities.inMemoryOnly).toBeDefined();
      expect(Object.keys(repository.entities)).toHaveLength(86);
      expect(removeCachedEntity).toHaveBeenCalledWith("vault-1", "deleted.md");
    });

    it("preserves newer in-memory updatedAt edits and in-memory creations made during load yields", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const files = [makeFile("e1.md", 100), makeFile("e2.md", 100)];
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(
        new Map([
          [
            "e1.md",
            {
              lastModified: 100,
              entity: {
                id: "e1",
                type: "note",
                title: "Stale Disk",
                updatedAt: 10,
              } as any,
            },
          ],
          [
            "e2.md",
            {
              lastModified: 100,
              entity: {
                id: "e2",
                type: "note",
                title: "E2",
                updatedAt: 10,
              } as any,
            },
          ],
        ]),
      );
      mockAdapter.walkDirectory.mockResolvedValue(files as any);

      await repository.loadFiles("vault-1", handle, () => {
        // Simulate concurrent user edit + unsaved in-memory creation during chunk progress
        repository.entities = {
          ...repository.entities,
          e1: {
            id: "e1",
            type: "note",
            title: "Edited Mid-Load",
            updatedAt: 99,
          } as any,
          createdMidLoad: {
            id: "createdMidLoad",
            type: "note",
            title: "Unsaved",
          } as any,
        };
      });

      expect(repository.entities.e1.title).toBe("Edited Mid-Load");
      expect(repository.entities.e2.title).toBe("E2");
      expect(repository.entities.createdMidLoad).toBeDefined();
    });

    it("overwrites earlier staged cache hit when a duplicate entity ID later hits disk miss", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      repository.entities = {
        dup: {
          id: "dup",
          type: "note",
          title: "Old Hit",
          updatedAt: 50,
          _path: ["first.md"],
        } as any,
      };
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(
        new Map([
          [
            "first.md",
            {
              lastModified: 100,
              entity: {
                id: "dup",
                type: "note",
                title: "Old Hit",
                updatedAt: 50,
              } as any,
            },
          ],
        ]),
      );
      mockAdapter.walkDirectory.mockResolvedValue([
        makeFile("first.md", 100),
        makeFile("second.md", 200),
      ] as any);
      mockAdapter.readFileAsText.mockResolvedValue("fresh disk");
      mockAdapter.parseMarkdown.mockReturnValue({
        id: "dup",
        type: "note",
        title: "Fresh Miss",
        updatedAt: 50,
        _path: ["second.md"],
      } as any);

      await repository.loadFiles("vault-1", handle);

      expect(repository.entities.dup.title).toBe("Fresh Miss");
      expect(repository.entities.dup._path).toEqual(["second.md"]);
    });

    it("cancels an in-flight load when clear() is called during vault switch", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const removeCachedEntity = vi.fn().mockResolvedValue(undefined);
      mockAdapter.removeCachedEntity = removeCachedEntity;
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(new Map());
      repository.entities = {
        old: {
          id: "old",
          type: "note",
          title: "Old",
          _path: ["old.md"],
        } as any,
      };

      const walkGate = Promise.withResolvers<any[]>();
      mockAdapter.walkDirectory.mockReturnValue(walkGate.promise);

      const loadPromise = repository.loadFiles("vault-a", handle);
      repository.clear();

      walkGate.resolve([makeFile("a.md", 100)]);
      mockAdapter.readFileAsText.mockResolvedValue("body");
      mockAdapter.parseMarkdown.mockReturnValue({
        id: "a",
        type: "note",
        title: "A",
      } as any);

      const result = await loadPromise;
      expect(result).toEqual({});
      expect(repository.entities).toEqual({});
      expect(mockAdapter.getCachedEntitiesBulk).not.toHaveBeenCalled();
      expect(removeCachedEntity).not.toHaveBeenCalled();
    });

    it("cancels an in-flight load when clear() is called mid-chunks", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const removeCachedEntity = vi.fn().mockResolvedValue(undefined);
      mockAdapter.removeCachedEntity = removeCachedEntity;
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(new Map());
      const files = Array.from({ length: 45 }, (_, i) =>
        makeFile(`e${i}.md`, 100),
      );
      mockAdapter.walkDirectory.mockResolvedValue(files as any);
      mockAdapter.readFileAsText.mockResolvedValue("body");
      mockAdapter.parseMarkdown.mockImplementation(
        (_text, filePath) =>
          ({
            id: filePath[0].replace(/\.md$/, ""),
            type: "note",
            title: filePath[0],
            _path: filePath,
          }) as any,
      );

      const loadPromise = repository.loadFiles("vault-a", handle, () => {
        repository.clear();
      });

      const result = await loadPromise;
      expect(result).toEqual({});
      expect(repository.entities).toEqual({});
      expect(removeCachedEntity).not.toHaveBeenCalled();
    });

    it("cancels an earlier overlapping loadFiles() without publishing or deleting cache", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      const removeCachedEntity = vi.fn().mockResolvedValue(undefined);
      mockAdapter.removeCachedEntity = removeCachedEntity;
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(new Map());

      const firstWalk = Promise.withResolvers<any[]>();
      mockAdapter.walkDirectory
        .mockReturnValueOnce(firstWalk.promise)
        .mockResolvedValueOnce([makeFile("new.md", 100)] as any);

      mockAdapter.readFileAsText.mockResolvedValue("body");
      mockAdapter.parseMarkdown.mockImplementation(
        (_text, filePath) =>
          ({
            id: filePath[0].replace(/\.md$/, ""),
            type: "note",
            title: filePath[0],
            _path: filePath,
          }) as any,
      );

      const firstLoad = repository.loadFiles("vault-1", handle);
      const secondLoad = repository.loadFiles("vault-1", handle);
      await secondLoad;

      firstWalk.resolve([makeFile("stale.md", 100)]);
      await firstLoad;

      expect(repository.entities.new).toBeDefined();
      expect(repository.entities.stale).toBeUndefined();
      expect(removeCachedEntity).not.toHaveBeenCalled();
    });

    it("handles an empty vault with 0 markdown files cleanly with zero setter writes when nothing is deleted", async () => {
      const handle = {} as FileSystemDirectoryHandle;
      mockAdapter.getCachedEntitiesBulk = vi.fn().mockResolvedValue(new Map());
      mockAdapter.walkDirectory.mockResolvedValue([]);
      const initial = repository.entities;
      const setterSpy = spyEntitiesSetter(repository);

      const result = await repository.loadFiles("vault-1", handle);

      expect(mockAdapter.getCachedEntitiesBulk).toHaveBeenCalledWith("vault-1");
      expect(setterSpy).not.toHaveBeenCalled();
      expect(result).toBe(initial);
    });
  });
});
