import { describe, expect, it, vi } from "vitest";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import {
  formatSoloLastPlayed,
  SOLO_SAVE_INDEX_KEY,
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
      repository: { list, load: vi.fn() },
      isGuest: () => false,
    });
    store1.markCampaignCommitted(
      "solo-a",
      "sess-a",
      "2026-12-20T04:00:00.000Z",
    );
    store1.recordSessionOpened("solo-b", "sess-b", "2026-12-20T05:00:00.000Z");
    store1.recordSessionOpened("solo-a", "sess-a", "2026-12-20T04:00:00.000Z");

    const coldReloadStore = new SoloAdventureSaveStore({
      storage,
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
});
