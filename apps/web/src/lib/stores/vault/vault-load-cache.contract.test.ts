import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VaultRepository } from "@codex/vault-engine";
import { fileIOAdapter } from "./adapters.svelte";
import { cacheService } from "../../services/cache.svelte";
import { entityDb } from "../../utils/entity-db";

interface MemoryEntry {
  kind: "file" | "directory";
  text?: string;
  lastModified?: number;
  children?: Map<string, MemoryEntry>;
}

function createMemoryDirHandle(
  root: Map<string, MemoryEntry>,
  onReadFile?: (path: string) => void,
  prefix: string[] = [],
): FileSystemDirectoryHandle {
  const handle = {
    kind: "directory" as const,
    name: prefix[prefix.length - 1] ?? "root",
    async *entries(): AsyncIterableIterator<[string, FileSystemHandle]> {
      for (const [name, entry] of root.entries()) {
        if (entry.kind === "directory") {
          yield [
            name,
            createMemoryDirHandle(entry.children ?? new Map(), onReadFile, [
              ...prefix,
              name,
            ]),
          ];
        } else {
          const fullPath = [...prefix, name].join("/");
          const fileHandle = {
            kind: "file" as const,
            name,
            async getFile() {
              return {
                lastModified: entry.lastModified ?? 1000,
                async text() {
                  onReadFile?.(fullPath);
                  return entry.text ?? "";
                },
              } as unknown as File;
            },
          } as unknown as FileSystemFileHandle;
          yield [name, fileHandle];
        }
      }
    },
  };
  return handle as unknown as FileSystemDirectoryHandle;
}

describe("Vault load + CacheService + Dexie contract", () => {
  const VAULT_ID = "contract-vault-1";

  beforeEach(async () => {
    cacheService.invalidatePreload();
    await entityDb.graphEntities.clear();
    await entityDb.entityContent.clear();
    await entityDb.searchIndex.clear();
  });

  afterEach(() => {
    cacheService.invalidatePreload();
    vi.restoreAllMocks();
  });

  it("cold-loads from disk with 0 per-file cacheService.get calls and preserves key prefix parity in Dexie", async () => {
    const readPaths: string[] = [];
    const dir = createMemoryDirHandle(
      new Map<string, MemoryEntry>([
        [
          "hero.md",
          {
            kind: "file",
            lastModified: 1000,
            text: "---\nid: hero\ntype: character\ntitle: Lyra\nupdatedAt: 10\n---\nHero body",
          },
        ],
        [
          "locations",
          {
            kind: "directory",
            children: new Map<string, MemoryEntry>([
              [
                "town.md",
                {
                  kind: "file",
                  lastModified: 2000,
                  text: "---\nid: town\ntype: location\ntitle: Oakhaven\nupdatedAt: 20\n---\nTown body",
                },
              ],
            ]),
          },
        ],
      ]),
      (p) => readPaths.push(p),
    );

    const getSpy = vi.spyOn(cacheService, "get");
    const bulkSpy = vi.spyOn(cacheService, "getVaultEntries");
    const repository = new VaultRepository(fileIOAdapter);

    const entities = await repository.loadFiles(VAULT_ID, dir);

    expect(bulkSpy).toHaveBeenCalledTimes(1);
    expect(bulkSpy).toHaveBeenCalledWith(VAULT_ID);
    expect(getSpy).not.toHaveBeenCalled();
    expect(readPaths.sort()).toEqual(["hero.md", "locations/town.md"]);
    expect(Object.keys(entities).sort()).toEqual(["hero", "town"]);
    expect(entities.town._path).toEqual(["locations", "town.md"]);
    expect(entities.town.content).toBe("Town body");

    // Key prefix/unprefix parity: CacheService.get("<vaultId>:<relativePath>") reads the row stored by bulkSet
    const townCached = await cacheService.get(`${VAULT_ID}:locations/town.md`);
    expect(townCached).not.toBeNull();
    expect(townCached?.entity.id).toBe("town");
    expect(townCached?.entity._path).toEqual(["locations", "town.md"]);
    expect(townCached?.lastModified).toBe(2000);
  });

  it("reuses preloaded snapshot during warm reconcile with 0 extra Dexie reads and 0 disk reads", async () => {
    const readPaths: string[] = [];
    const entries = new Map<string, MemoryEntry>([
      [
        "hero.md",
        {
          kind: "file",
          lastModified: 1000,
          text: "---\nid: hero\ntype: character\ntitle: Lyra\nupdatedAt: 10\n---\nHero body",
        },
      ],
    ]);
    const dir = createMemoryDirHandle(entries, (p) => readPaths.push(p));

    // Seed Dexie via cold load
    const coldRepo = new VaultRepository(fileIOAdapter);
    await coldRepo.loadFiles(VAULT_ID, dir);
    readPaths.length = 0;

    // Warm open: preloadVault populates this.preloaded once
    const preloaded = await cacheService.preloadVault(VAULT_ID);
    expect(preloaded.size).toBe(1);

    const warmRepo = new VaultRepository(fileIOAdapter);
    warmRepo.entities = {
      hero: preloaded.get(`${VAULT_ID}:hero.md`)!.entity,
    };
    const initialRef = warmRepo.entities;

    const getSpy = vi.spyOn(cacheService, "get");
    const whereSpy = vi.spyOn(entityDb.graphEntities, "where");

    await warmRepo.loadFiles(VAULT_ID, dir);

    expect(getSpy).not.toHaveBeenCalled();
    expect(whereSpy).not.toHaveBeenCalled();
    expect(readPaths).toEqual([]);
    expect(warmRepo.entities).toBe(initialRef);
  });

  it("handles partial warm load (new disk file while vault is preloaded) with 0 per-file Dexie lookups", async () => {
    const readPaths: string[] = [];
    const entries = new Map<string, MemoryEntry>([
      [
        "hero.md",
        {
          kind: "file",
          lastModified: 1000,
          text: "---\nid: hero\ntype: character\ntitle: Lyra\nupdatedAt: 10\n---\nHero body",
        },
      ],
    ]);
    await new VaultRepository(fileIOAdapter).loadFiles(
      VAULT_ID,
      createMemoryDirHandle(entries),
    );
    await cacheService.preloadVault(VAULT_ID);

    // Add a new file on disk after preload
    entries.set("villain.md", {
      kind: "file",
      lastModified: 3000,
      text: "---\nid: villain\ntype: character\ntitle: Malakor\nupdatedAt: 30\n---\nVillain body",
    });

    const getSpy = vi.spyOn(cacheService, "get");
    const repo = new VaultRepository(fileIOAdapter);
    const entities = await repo.loadFiles(
      VAULT_ID,
      createMemoryDirHandle(entries, (p) => readPaths.push(p)),
    );

    expect(getSpy).not.toHaveBeenCalled();
    expect(readPaths).toEqual(["villain.md"]);
    expect(entities.hero.title).toBe("Lyra");
    expect(entities.villain.title).toBe("Malakor");
  });

  it("loads bulk entries directly from Dexie when unpreloaded without mutating this.preloaded", async () => {
    const entries = new Map<string, MemoryEntry>([
      [
        "hero.md",
        {
          kind: "file",
          lastModified: 1000,
          text: "---\nid: hero\ntype: character\ntitle: Lyra\nupdatedAt: 10\n---\nHero body",
        },
      ],
    ]);
    await new VaultRepository(fileIOAdapter).loadFiles(
      VAULT_ID,
      createMemoryDirHandle(entries),
    );
    cacheService.invalidatePreload();

    const readPaths: string[] = [];
    const getSpy = vi.spyOn(cacheService, "get");
    const repo = new VaultRepository(fileIOAdapter);
    const loaded = await repo.loadFiles(
      VAULT_ID,
      createMemoryDirHandle(entries, (p) => readPaths.push(p)),
    );

    expect(getSpy).not.toHaveBeenCalled();
    expect(readPaths).toEqual([]);
    expect(loaded.hero.title).toBe("Lyra");
    expect(cacheService.getPreloadedEntities(VAULT_ID)).toEqual([]);
  });

  it("quarantines corrupted cached records from Dexie bulk read and heals from disk", async () => {
    const readPaths: string[] = [];
    const dir = createMemoryDirHandle(
      new Map<string, MemoryEntry>([
        [
          "broken.md",
          {
            kind: "file",
            lastModified: 1000,
            text: "---\nid: broken\ntype: note\ntitle: Recovered Note\nupdatedAt: 15\n---\nDisk body",
          },
        ],
      ]),
      (p) => readPaths.push(p),
    );

    // Put a corrupted record directly into Dexie (missing required `title` and `type`)
    await entityDb.graphEntities.put({
      vaultId: VAULT_ID,
      id: "broken",
      filePath: "broken.md",
      lastModified: 1000,
      title: 12345 as unknown as string,
      type: null as unknown as string,
      labels: [],
      aliases: [],
      connections: [],
      status: "active",
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const getSpy = vi.spyOn(cacheService, "get");
    const repo = new VaultRepository(fileIOAdapter);

    const entities = await repo.loadFiles(VAULT_ID, dir);

    expect(getSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        "[VaultRepository] Quarantined corrupted cached entity at broken.md",
      ),
      expect.anything(),
    );
    expect(readPaths).toEqual(["broken.md"]);
    expect(entities.broken.title).toBe("Recovered Note");
    expect(entities.broken.content).toBe("Disk body");

    // Verify Dexie cache row was healed on write-back
    const healed = await entityDb.graphEntities.get([VAULT_ID, "broken"]);
    expect(healed?.title).toBe("Recovered Note");
  });

  it("falls back to disk parse when Dexie bulk read rejects without firing per-file cache reads", async () => {
    const readPaths: string[] = [];
    const dir = createMemoryDirHandle(
      new Map<string, MemoryEntry>([
        [
          "a.md",
          {
            kind: "file",
            lastModified: 1000,
            text: "---\nid: a\ntype: note\ntitle: Disk A\n---\nBody A",
          },
        ],
      ]),
      (p) => readPaths.push(p),
    );

    vi.spyOn(entityDb.graphEntities, "where").mockImplementation(() => {
      throw new Error("IndexedDB connection closed");
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const getSpy = vi.spyOn(cacheService, "get");

    const repo = new VaultRepository(fileIOAdapter);
    const entities = await repo.loadFiles(VAULT_ID, dir);

    expect(getSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "[VaultRepository] Bulk cache read failed — falling back to disk parse",
      expect.any(Error),
    );
    expect(readPaths).toEqual(["a.md"]);
    expect(entities.a.title).toBe("Disk A");
  });
});
