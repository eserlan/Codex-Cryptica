import { describe, expect, it, vi } from "vitest";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import {
  formatSoloLastPlayed,
  SOLO_LIBRARY_PAGE_SIZE,
  SOLO_LIBRARY_VAULT_PROBE_BUDGET,
  SOLO_SAVE_INDEX_KEY,
  SOLO_VAULT_ENTRY_LIMIT,
  SoloAdventureSaveStore,
  SoloSaveError,
} from "./solo-adventure-saves.js";

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

function makeFixture(
  vaultId: string,
  id: string,
  title: string,
  updatedAt: string,
) {
  return {
    ...initialSession({
      vaultId,
      title,
      premise: "Explore.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Scout",
      },
      now: updatedAt,
      idGenerator: () => id,
    }),
    updatedAt,
  };
}

describe("SoloAdventureSaveStore", () => {
  it("creates zero vaults on a fresh visit and never scans unrelated workspace vaults", async () => {
    const storage = createMemoryStorage();
    const createVault = vi.fn(async () => "solo-v1");
    const list = vi.fn(async () => ({ effectiveActiveId: null, entries: [] }));
    const store = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: { list, load: vi.fn() },
      createVault,
      hasVault: async () => true,
      isGuest: () => false,
    });

    const listing = await store.listSavedAdventures();
    expect(listing).toEqual({
      items: [],
      continueItem: null,
      missingLastPlayed: null,
      hasMore: false,
      nextCursor: null,
    });
    expect(createVault).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it("provisions an isolated vault once and reuses pendingVault on repeated start attempts", async () => {
    const storage = createMemoryStorage();
    const existing = new Set<string>();
    const createVault = vi.fn(async () => {
      const id = "solo-campaign-1";
      existing.add(id);
      return id;
    });
    const store = new SoloAdventureSaveStore({
      storage,
      repository: { list: vi.fn(), load: vi.fn() },
      createVault,
      hasVault: async (id) => existing.has(id),
      isGuest: () => false,
    });

    const first = await store.provisionCampaignVault({
      title: "Lanterns of Saltmere",
      draftKey: "draft-1",
    });
    const second = await store.provisionCampaignVault({
      title: "Lanterns of Saltmere",
      draftKey: "draft-1",
    });

    expect(first).toBe("solo-campaign-1");
    expect(second).toBe("solo-campaign-1");
    expect(createVault).toHaveBeenCalledOnce();
    expect(createVault).toHaveBeenCalledWith("Lanterns of Saltmere");

    store.markCampaignCommitted(first, "sess-1", "2026-12-20T05:00:00.000Z");
    expect(store.readIndex().pendingVault).toBeNull();
    expect(store.readIndex().lastPlayed).toEqual({
      vaultId: "solo-campaign-1",
      sessionId: "sess-1",
      updatedAt: "2026-12-20T05:00:00.000Z",
    });
  });

  it("reopens exact lastPlayed after cold reload and preserves missingLastPlayed without replacing it", async () => {
    const storage = createMemoryStorage();
    const entriesByVault = new Map<string, any[]>([
      [
        "solo-a",
        [
          {
            id: "sess-a",
            title: "Campaign A",
            status: "active",
            updatedAt: "2026-12-20T04:00:00.000Z",
            loadCondition: "normal",
            lastLocation: "Harbor Gate",
          },
        ],
      ],
      [
        "solo-b",
        [
          {
            id: "sess-b",
            title: "Campaign B",
            status: "active",
            updatedAt: "2026-12-20T05:00:00.000Z",
            loadCondition: "normal",
            lastLocation: "Clocktower",
          },
        ],
      ],
      [
        "workspace-main",
        [
          {
            id: "ws-1",
            title: "Main Campaign",
            status: "active",
            updatedAt: "2026-12-20T06:00:00.000Z",
            loadCondition: "normal",
          },
        ],
      ],
    ]);
    const list = vi.fn(async (vaultId: string) => ({
      effectiveActiveId: entriesByVault.get(vaultId)?.[0]?.id ?? null,
      entries: entriesByVault.get(vaultId) ?? [],
    }));
    const store1 = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: { list, load: vi.fn() },
      isGuest: () => false,
    });
    store1.registerSoloVault("solo-a");
    store1.registerSoloVault("solo-b");
    store1.markCampaignCommitted(
      "solo-a",
      "sess-a",
      "2026-12-20T04:00:00.000Z",
    );
    store1.recordSessionOpened("solo-b", "sess-b", "2026-12-20T05:00:00.000Z");
    store1.recordSessionOpened("solo-a", "sess-a", "2026-12-20T04:00:00.000Z");

    const coldReloadStore = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: { list, load: vi.fn() },
      isGuest: () => false,
    });
    const listing = await coldReloadStore.listSavedAdventures();
    expect(listing.continueItem?.entry.id).toBe("sess-a");
    expect(listing.items.map((i) => i.vaultId)).not.toContain("workspace-main");
    expect(listing.missingLastPlayed).toBeNull();

    // Remove sess-a on disk -> reports missingLastPlayed and never silently deletes it from index
    entriesByVault.set("solo-a", []);
    const afterMissing = await coldReloadStore.listSavedAdventures();
    expect(afterMissing.missingLastPlayed).toEqual({
      vaultId: "solo-a",
      sessionId: "sess-a",
    });
    expect(coldReloadStore.readIndex().lastPlayed?.sessionId).toBe("sess-a");
    coldReloadStore.clearMissingLastPlayed({
      vaultId: "solo-a",
      sessionId: "sess-a",
    });
    expect(coldReloadStore.readIndex().lastPlayed).toBeNull();
  });

  it("exports backups for normal and migration-recovery saves and rejects unreadable saves", async () => {
    const storage = createMemoryStorage();
    const session = makeFixture(
      "solo-a",
      "sess-1",
      "Lanterns of Saltmere",
      "2026-12-20T05:00:00.000Z",
    );
    const load = vi
      .fn()
      .mockResolvedValueOnce({ condition: "normal", session })
      .mockResolvedValueOnce({
        condition: "migration-recovery",
        session,
        exportDocument: { legacy: true, title: session.title },
      })
      .mockResolvedValueOnce({
        condition: "unreadable",
        entry: {
          id: "bad",
          title: "Bad",
          status: "unreadable",
          loadCondition: "unreadable",
        },
        error: new Error("corrupt"),
      });

    const store = new SoloAdventureSaveStore({
      storage,
      repository: { list: vi.fn(), load },
      isGuest: () => false,
    });

    const normal = await store.exportSessionBackup("solo-a", "sess-1");
    expect(normal.filename).toBe(
      "lanterns-of-saltmere-sess-1.solo-adventure.json",
    );
    expect(JSON.parse(normal.json)).toMatchObject({ id: "sess-1" });

    const legacy = await store.exportSessionBackup("solo-a", "sess-1");
    expect(JSON.parse(legacy.json)).toEqual({
      legacy: true,
      title: "Lanterns of Saltmere",
    });

    await expect(
      store.exportSessionBackup("solo-a", "bad"),
    ).rejects.toMatchObject({
      code: "missing-save",
    });
  });

  it("enforces guest restrictions and classifies provision errors cleanly", async () => {
    const storage = createMemoryStorage();
    const createVault = vi.fn();
    const guestStore = new SoloAdventureSaveStore({
      storage,
      repository: { list: vi.fn(), load: vi.fn() },
      createVault,
      isGuest: () => true,
    });

    await expect(
      guestStore.provisionCampaignVault({ title: "Test", draftKey: "d1" }),
    ).rejects.toBeInstanceOf(SoloSaveError);
    await expect(guestStore.listSavedAdventures()).resolves.toEqual({
      items: [],
      continueItem: null,
      missingLastPlayed: null,
      hasMore: false,
      nextCursor: null,
    });
    await expect(
      guestStore.exportSessionBackup("v1", "s1"),
    ).rejects.toMatchObject({
      code: "guest-restricted",
    });
    expect(createVault).not.toHaveBeenCalled();

    const fullStore = new SoloAdventureSaveStore({
      storage,
      repository: { list: vi.fn(), load: vi.fn() },
      createVault: async () => {
        throw new DOMException("full", "QuotaExceededError");
      },
      isGuest: () => false,
    });
    await expect(
      fullStore.provisionCampaignVault({ title: "Test", draftKey: "d2" }),
    ).rejects.toMatchObject({ code: "storage-full" });

    // Corrupt index never throws
    storage.setItem(SOLO_SAVE_INDEX_KEY, "{not json");
    expect(fullStore.readIndex().vaultIds).toEqual([]);
  });

  it("formats last-played timestamps safely", () => {
    const now = Date.parse("2026-12-20T06:00:00.000Z");
    expect(formatSoloLastPlayed(undefined, now)).toBe("");
    expect(formatSoloLastPlayed("bad", now)).toBe("");
    expect(formatSoloLastPlayed("2026-12-20T05:59:30.000Z", now)).toBe(
      "Just now",
    );
    expect(formatSoloLastPlayed("2026-12-20T05:45:00.000Z", now)).toBe(
      "15m ago",
    );
    expect(formatSoloLastPlayed("2026-12-20T03:00:00.000Z", now)).toBe(
      "3h ago",
    );
    expect(formatSoloLastPlayed("2026-12-10T03:00:00.000Z", now)).toMatch(
      /Dec/,
    );
  });

  it("ignores unregistered workspace vaults in recordSessionOpened and markCampaignCommitted", async () => {
    const storage = createMemoryStorage();
    const list = vi.fn(async () => ({
      effectiveActiveId: "ws-1",
      entries: [
        {
          id: "ws-1",
          title: "Workspace Campaign",
          status: "active" as const,
          updatedAt: "2026-12-20T06:00:00.000Z",
          loadCondition: "normal" as const,
        },
      ],
    }));
    const store = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: { list, load: vi.fn() },
      isGuest: () => false,
    });
    store.recordSessionOpened(
      "workspace-main",
      "ws-1",
      "2026-12-20T06:00:00.000Z",
    );
    store.markCampaignCommitted(
      "workspace-main",
      "ws-1",
      "2026-12-20T06:05:00.000Z",
    );

    expect(store.readIndex().vaultIds).toEqual([]);
    expect(store.readIndex().lastPlayed).toBeNull();
    const listing = await store.listSavedAdventures();
    expect(listing.items).toEqual([]);
    expect(list).not.toHaveBeenCalled();
  });

  it("detects silent-drop or failing index writes, retains pending vault id in memory, and recovers from durableIndex", async () => {
    let allowWrite = false;
    const rawMap = new Map<string, string>();
    const silentDropStorage = {
      getItem: (key: string) => rawMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (allowWrite) rawMap.set(key, value);
      },
      removeItem: (key: string) => {
        rawMap.delete(key);
      },
    };
    const existing = new Set<string>();
    const createVault = vi.fn(async () => {
      const id = `solo-v-${existing.size + 1}`;
      existing.add(id);
      return id;
    });
    const store = new SoloAdventureSaveStore({
      storage: silentDropStorage,
      durableIndex: null,
      repository: { list: vi.fn(), load: vi.fn() },
      createVault,
      hasVault: async (id) => existing.has(id),
      isGuest: () => false,
    });

    await expect(
      store.provisionCampaignVault({ title: "Lantern Run", draftKey: "d-1" }),
    ).rejects.toMatchObject({ code: "write-failed" });
    expect(createVault).toHaveBeenCalledOnce();

    allowWrite = true;
    const reused = await store.provisionCampaignVault({
      title: "Lantern Run",
      draftKey: "d-1",
    });
    expect(reused).toBe("solo-v-1");
    expect(createVault).toHaveBeenCalledOnce();
    expect(store.readIndex().vaultIds).toEqual(["solo-v-1"]);

    // Durable OPFS index restores solo vaults when localStorage is cleared.
    let durableJson: string | null = null;
    const durablePort = {
      read: async () => durableJson,
      write: async (json: string) => {
        durableJson = json;
      },
    };
    const durableStore = new SoloAdventureSaveStore({
      storage: createMemoryStorage(),
      durableIndex: durablePort,
      repository: {
        list: vi.fn(async (vaultId: string) => ({
          effectiveActiveId: `${vaultId}-s`,
          entries: [
            {
              id: `${vaultId}-s`,
              title: "Recovered Run",
              status: "active" as const,
              updatedAt: "2026-12-20T07:00:00.000Z",
              loadCondition: "normal" as const,
            },
          ],
        })),
        load: vi.fn(),
      },
      createVault: async () => "solo-durable-1",
      hasVault: async () => true,
      isGuest: () => false,
    });
    await durableStore.provisionCampaignVault({
      title: "Recovered Run",
      draftKey: "d-durable",
    });
    const coldStore = new SoloAdventureSaveStore({
      storage: createMemoryStorage(),
      durableIndex: durablePort,
      repository: {
        list: vi.fn(async (vaultId: string) => ({
          effectiveActiveId: `${vaultId}-s`,
          entries: [
            {
              id: `${vaultId}-s`,
              title: "Recovered Run",
              status: "active" as const,
              updatedAt: "2026-12-20T07:00:00.000Z",
              loadCondition: "normal" as const,
            },
          ],
        })),
        load: vi.fn(),
      },
      isGuest: () => false,
    });
    const recovered = await coldStore.listSavedAdventures();
    expect(recovered.items.map((item) => item.vaultId)).toEqual([
      "solo-durable-1",
    ]);
  });

  it("paginates large solo libraries with bounded repository.list calls", async () => {
    const storage = createMemoryStorage();
    const list = vi.fn(async (vaultId: string) => ({
      effectiveActiveId: `${vaultId}-s`,
      entries: [
        {
          id: `${vaultId}-s`,
          title: `Adventure ${vaultId}`,
          status: "active" as const,
          updatedAt: "2026-12-20T05:00:00.000Z",
          loadCondition: "normal" as const,
        },
      ],
      hasMore: false,
    }));
    const store = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: { list, load: vi.fn() },
      isGuest: () => false,
    });
    for (let i = 1; i <= 55; i += 1) {
      store.registerSoloVault(`solo-${String(i).padStart(2, "0")}`);
    }

    const page1 = await store.listSavedAdventures();
    expect(list).toHaveBeenCalledTimes(SOLO_LIBRARY_PAGE_SIZE);
    for (const call of list.mock.calls as Array<
      [string, { offset?: number; limit?: number }]
    >) {
      expect(call[1].offset).toBe(0);
      expect(call[1].limit).toBeGreaterThan(0);
      expect(call[1].limit).toBeLessThanOrEqual(SOLO_VAULT_ENTRY_LIMIT);
    }
    expect(page1.items).toHaveLength(20);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toEqual({ vaultIndex: 20, entryOffset: 0 });

    const page2 = await store.listSavedAdventures({ cursor: page1.nextCursor });
    expect(page2.items).toHaveLength(20);
    expect(page2.hasMore).toBe(true);
    expect(page2.nextCursor).toEqual({ vaultIndex: 40, entryOffset: 0 });

    const page3 = await store.listSavedAdventures({ cursor: page2.nextCursor });
    expect(page3.items).toHaveLength(15);
    expect(page3.hasMore).toBe(false);
    expect(page3.nextCursor).toBeNull();

    const allIds = new Set(
      [...page1.items, ...page2.items, ...page3.items].map(
        (item) => item.vaultId,
      ),
    );
    expect(allIds.size).toBe(55);
  });

  it("paginates entries inside a single vault via cursor and resolves lastPlayed beyond page 1", async () => {
    const storage = createMemoryStorage();
    const entries = Array.from({ length: 25 }, (_, i) => ({
      id: `s-${String(i + 1).padStart(2, "0")}`,
      title: `Entry ${i + 1}`,
      status: "active" as const,
      updatedAt: `2026-12-20T05:${String(i).padStart(2, "0")}:00.000Z`,
      loadCondition: "normal" as const,
    }));
    const list = vi.fn(
      async (
        _vaultId: string,
        options?: { offset?: number; limit?: number },
      ) => {
        const offset = options?.offset ?? 0;
        const limit = options?.limit ?? entries.length;
        const slice = entries.slice(offset, offset + limit);
        return {
          effectiveActiveId: "s-25",
          entries: slice,
          hasMore: offset + slice.length < entries.length,
          nextOffset: offset + slice.length,
        };
      },
    );
    const load = vi.fn(async (_vaultId: string, sessionId: string) => ({
      condition: "normal" as const,
      session: makeFixture(
        "solo-big",
        sessionId,
        "Entry 25",
        "2026-12-20T05:24:00.000Z",
      ),
    }));
    const store = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: { list, load },
      isGuest: () => false,
    });
    store.registerSoloVault("solo-big");
    store.recordSessionOpened("solo-big", "s-25", "2026-12-20T05:24:00.000Z");

    expect(await store.isSoloVault("solo-big")).toBe(true);
    expect(await store.isSoloVault("workspace-main")).toBe(false);

    const page1 = await store.listSavedAdventures();
    expect(page1.continueItem?.entry.id).toBe("s-25");
    expect(page1.missingLastPlayed).toBeNull();
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toEqual({ vaultIndex: 0, entryOffset: 20 });

    const page2 = await store.listSavedAdventures({ cursor: page1.nextCursor });
    expect(page2.items).toHaveLength(5);
    expect(page2.items.map((item) => item.entry.id)).toEqual([
      "s-25",
      "s-24",
      "s-23",
      "s-22",
      "s-21",
    ]);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();
  });

  it("bounds empty-vault probes per page request for sparse libraries (#6148)", async () => {
    const storage = createMemoryStorage();
    const list = vi.fn(async (vaultId: string) => {
      if (vaultId === "solo-empty-20") {
        return {
          effectiveActiveId: "sess-deep",
          entries: [
            {
              id: "sess-deep",
              title: "Deep Vault Adventure",
              status: "active" as const,
              updatedAt: "2026-12-20T06:00:00.000Z",
              loadCondition: "normal" as const,
            },
          ],
          hasMore: false,
          nextOffset: 1,
        };
      }
      return {
        effectiveActiveId: null,
        entries: [],
        hasMore: false,
        nextOffset: 0,
      };
    });
    const store = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: { list, load: vi.fn() },
      isGuest: () => false,
    });
    for (let i = 0; i < 80; i += 1) {
      store.registerSoloVault(`solo-empty-${String(i).padStart(2, "0")}`);
    }

    const page1 = await store.listSavedAdventures();
    expect(list).toHaveBeenCalledTimes(SOLO_LIBRARY_VAULT_PROBE_BUDGET);
    expect(page1.items).toEqual([]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toEqual({
      vaultIndex: SOLO_LIBRARY_VAULT_PROBE_BUDGET,
      entryOffset: 0,
    });

    const page2 = await store.listSavedAdventures({ cursor: page1.nextCursor });
    expect(list).toHaveBeenCalledTimes(SOLO_LIBRARY_VAULT_PROBE_BUDGET * 2);
    expect(page2.items).toEqual([]);
    expect(page2.hasMore).toBe(true);
    expect(page2.nextCursor).toEqual({
      vaultIndex: SOLO_LIBRARY_VAULT_PROBE_BUDGET * 2,
      entryOffset: 0,
    });

    const page3 = await store.listSavedAdventures({ cursor: page2.nextCursor });
    expect(list).toHaveBeenCalledTimes(SOLO_LIBRARY_VAULT_PROBE_BUDGET * 3);
    expect(page3.items.map((item) => item.entry.id)).toEqual(["sess-deep"]);
    expect(page3.hasMore).toBe(true);
    expect(page3.nextCursor).toEqual({
      vaultIndex: SOLO_LIBRARY_VAULT_PROBE_BUDGET * 3,
      entryOffset: 0,
    });

    const page4 = await store.listSavedAdventures({ cursor: page3.nextCursor });
    expect(list).toHaveBeenCalledTimes(80);
    expect(page4.hasMore).toBe(false);
    expect(page4.nextCursor).toBeNull();
  });

  it("paginates a large single vault chronologically with a single directory enumeration across pages (#6148)", async () => {
    const storage = createMemoryStorage();
    const files = new Map<string, string>();
    for (let i = 0; i < 25; i += 1) {
      // Deliberately invert filename order vs updatedAt so filename sorting would fail.
      const id = `a-${String(25 - i).padStart(2, "0")}`;
      const session = makeFixture(
        "solo-chrono",
        id,
        `Chrono ${i + 1}`,
        `2026-12-20T05:${String(i).padStart(2, "0")}:00.000Z`,
      );
      files.set(`${id}.json`, JSON.stringify(session));
    }
    let directoryEnumerations = 0;
    const adventuresDir = {
      async getFileHandle(name: string) {
        if (!files.has(name)) {
          throw new DOMException("missing", "NotFoundError");
        }
        return {
          getFile: async () => ({ text: async () => files.get(name) ?? "" }),
        };
      },
      async *entries() {
        directoryEnumerations += 1;
        for (const name of files.keys()) {
          yield [name, { kind: "file" }];
        }
      },
    };
    const root = {
      getDirectoryHandle: async () => ({
        getDirectoryHandle: async () => adventuresDir,
      }),
    } as unknown as FileSystemDirectoryHandle;

    const repository = new AdventureSessionRepository(async () => root);
    const store = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository,
      isGuest: () => false,
    });
    store.registerSoloVault("solo-chrono");

    const page1 = await store.listSavedAdventures();
    expect(page1.items).toHaveLength(SOLO_LIBRARY_PAGE_SIZE);
    expect(page1.items[0]?.entry.id).toBe("a-01");
    expect(page1.items[19]?.entry.id).toBe("a-20");
    expect(page1.hasMore).toBe(true);
    expect(directoryEnumerations).toBe(1);

    const page2 = await store.listSavedAdventures({ cursor: page1.nextCursor });
    expect(page2.items.map((item) => item.entry.id)).toEqual([
      "a-21",
      "a-22",
      "a-23",
      "a-24",
      "a-25",
    ]);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();
    expect(directoryEnumerations).toBe(1);
  });

  it("finds active package matches across all registered solo vaults without UI pagination limits (#6163)", async () => {
    const storage = createMemoryStorage();
    const list = vi.fn(async (vaultId: string) => {
      if (vaultId === "solo-v-000") {
        return {
          effectiveActiveId: "sess-target",
          entries: [
            {
              id: "sess-target",
              title: "Deep Package Run",
              status: "active" as const,
              updatedAt: "2026-12-20T04:00:00.000Z",
              loadCondition: "normal" as const,
              sourcePackage: {
                formatVersion: "adventure-json/v1" as const,
                packageId: "the-last-grind",
                version: "1.0.0",
                hash: "a".repeat(64),
              },
            },
          ],
        };
      }
      return { effectiveActiveId: null, entries: [] };
    });
    const load = vi.fn(async (vaultId: string, sessionId: string) => ({
      condition: "normal" as const,
      session: makeFixture(
        vaultId,
        sessionId,
        "Deep Package Run",
        "2026-12-20T04:00:00.000Z",
      ),
    }));
    const store = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: { list, load },
      isGuest: () => false,
    });
    for (let i = 0; i < 120; i += 1) {
      store.registerSoloVault(`solo-v-${String(i).padStart(3, "0")}`);
    }

    const matches =
      await store.findActiveAdventuresByPackageId("the-last-grind");
    expect(matches).toHaveLength(1);
    expect(matches[0]?.vaultId).toBe("solo-v-000");
    expect(matches[0]?.entry.id).toBe("sess-target");
    expect(list).toHaveBeenCalledWith("solo-v-000", { useCache: true });

    // Cancellation stops scanning immediately instead of probing all remaining vaults
    list.mockClear();
    let probes = 0;
    const aborted = await store.findActiveAdventuresByPackageId(
      "the-last-grind",
      {
        shouldContinue: () => {
          probes += 1;
          return probes <= 2;
        },
      },
    );
    expect(aborted).toEqual([]);
    expect(list).toHaveBeenCalledTimes(2);

    const direct = await store.findSavedAdventureByIdentity({
      vaultId: "solo-v-000",
      sessionId: "sess-target",
    });
    expect(direct?.entry.id).toBe("sess-target");
    expect(
      await store.findSavedAdventureByIdentity({
        vaultId: "unrelated-workspace",
        sessionId: "sess-target",
      }),
    ).toBeNull();
  });

  it("detects cross-tab archived->active reactivation during findActiveAdventuresByPackageId (#6163)", async () => {
    const storage = createMemoryStorage();
    const files = new Map<string, string>();
    const archivedSession = {
      ...makeFixture(
        "solo-cross-tab",
        "sess-reactivated",
        "Reactivated Run",
        "2026-12-20T04:00:00.000Z",
      ),
      status: "archived" as const,
      sourcePackage: {
        formatVersion: "adventure-json/v1" as const,
        packageId: "the-last-grind",
        version: "1.0.0",
        hash: "b".repeat(64),
      },
    };
    files.set("sess-reactivated.json", JSON.stringify(archivedSession));
    const adventuresDir = {
      async getFileHandle(name: string, opts?: { create?: boolean }) {
        if (!files.has(name) && !opts?.create) {
          throw new DOMException("missing", "NotFoundError");
        }
        return {
          getFile: async () => ({ text: async () => files.get(name) ?? "" }),
          createWritable: async () => {
            let next = "";
            return {
              write: async (chunk: string) => {
                next = chunk;
              },
              close: async () => {
                files.set(name, next);
              },
              abort: async () => {},
            };
          },
        };
      },
      async *entries() {
        for (const name of files.keys()) yield [name, { kind: "file" }];
      },
    };
    const root = {
      getDirectoryHandle: async () => ({
        getDirectoryHandle: async () => adventuresDir,
      }),
    } as unknown as FileSystemDirectoryHandle;

    const tabARepo = new AdventureSessionRepository(async () => root);
    const tabBRepo = new AdventureSessionRepository(async () => root);
    const store = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: tabARepo,
      isGuest: () => false,
    });
    store.registerSoloVault("solo-cross-tab");

    // Populate Tab A's summary cache while the session is archived
    await store.listSavedAdventures();
    expect(
      await store.findActiveAdventuresByPackageId("the-last-grind"),
    ).toEqual([]);

    // Tab B reactivates the archived session via its own repository instance
    const reactivatedSave = await tabBRepo.save(archivedSession.revision, {
      ...archivedSession,
      status: "active",
      revision: 1,
      updatedAt: "2026-12-20T05:00:00.000Z",
    });
    expect(reactivatedSave.ok).toBe(true);

    // Tab A's cached lookup automatically invalidates via cross-tab revision bump
    const reactivated =
      await store.findActiveAdventuresByPackageId("the-last-grind");
    expect(reactivated.map((item) => item.entry.id)).toEqual([
      "sess-reactivated",
    ]);

    // Also verify a concurrent cross-tab mutation DURING a scan does not poison the cache
    const archivedAgain = await tabBRepo.save(1, {
      ...archivedSession,
      status: "archived",
      revision: 2,
      updatedAt: "2026-12-20T06:00:00.000Z",
    });
    expect(archivedAgain.ok).toBe(true);

    let reactivatedDuringScan = false;
    const origGetFileHandle = adventuresDir.getFileHandle.bind(adventuresDir);
    adventuresDir.getFileHandle = async (name, opts) => {
      const handle = await origGetFileHandle(name, opts);
      if (name === "sess-reactivated.json" && !reactivatedDuringScan) {
        reactivatedDuringScan = true;
        const raw = await (await handle.getFile()).text();
        // Tab B reactivates the session while Tab A has already read the archived bytes
        await tabBRepo.save(2, {
          ...archivedSession,
          status: "active",
          revision: 3,
          updatedAt: "2026-12-20T07:00:00.000Z",
        });
        return {
          ...handle,
          getFile: async () => ({ text: async () => raw }),
        };
      }
      return handle;
    };

    // First scan saw pre-mutation archived bytes, so it must NOT poison cache with post-mutation revision
    await tabARepo.list("solo-cross-tab");
    const afterMidScanMutation =
      await store.findActiveAdventuresByPackageId("the-last-grind");
    expect(afterMidScanMutation.map((item) => item.entry.id)).toEqual([
      "sess-reactivated",
    ]);
  });
});
