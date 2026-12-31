import { describe, it, expect, vi, beforeEach } from "vitest";
import { KeyedTaskQueue } from "@codex/vault-engine";
import { mapRegistry } from "./map-registry.svelte";
import { vaultRegistry } from "./vault-registry.svelte";
import { loadMapsFromDisk, saveMapsToDisk } from "./vault/io";
import { getVaultDir, deleteOpfsEntry } from "../utils/opfs";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

// Mock dependencies
vi.mock("./vault-registry.svelte", () => ({
  vaultRegistry: {
    rootHandle: {},
    activeVaultId: "v1",
    updateEntityCount: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("./vault/io", () => ({
  loadMapsFromDisk: vi.fn(),
  saveMapsToDisk: vi.fn(),
}));

vi.mock("../utils/opfs", () => ({
  getVaultDir: vi.fn(),
  deleteOpfsEntry: vi.fn().mockResolvedValue(undefined),
}));

describe("MapRegistryStore", () => {
  let mockQueue: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockQueue = {
      enqueue: vi.fn().mockImplementation((_key, task) => task()),
    };
    mapRegistry.init(mockQueue);
    mapRegistry.maps = {};
    (mapRegistry as any).status = "idle";
    (vaultRegistry as any).rootHandle = {};
    (vaultRegistry as any).activeVaultId = "v1";
    sessionModeStore.isDemoMode = false;
    notificationStore.notify = vi.fn();
  });

  describe("loadFromVault", () => {
    it("should load maps from disk", async () => {
      const mockMaps = { m1: { id: "m1", name: "Map 1" } };
      vi.mocked(loadMapsFromDisk).mockResolvedValue(mockMaps as any);
      vi.mocked(getVaultDir).mockResolvedValue({} as any);

      await mapRegistry.loadFromVault("v1");

      expect(mapRegistry.maps).toEqual(mockMaps);
      expect(mapRegistry.status).toBe("idle");
    });

    it("says which vault the maps belong to only once they are read", async () => {
      vi.mocked(loadMapsFromDisk).mockResolvedValue({});
      vi.mocked(getVaultDir).mockResolvedValue({} as any);

      const loading = mapRegistry.loadFromVault("v1");
      expect(mapRegistry.loadedVaultId).toBeNull();
      await loading;
      expect(mapRegistry.loadedVaultId).toBe("v1");

      vi.mocked(getVaultDir).mockRejectedValue(new Error("Failed"));
      vi.spyOn(console, "error").mockImplementationOnce(() => {});
      await mapRegistry.loadFromVault("v2");
      expect(mapRegistry.loadedVaultId).toBeNull();
    });

    it("should handle load error", async () => {
      vi.mocked(getVaultDir).mockRejectedValue(new Error("Failed"));
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      await mapRegistry.loadFromVault("v1");

      expect(mapRegistry.status).toBe("error");
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it("should return early if no rootHandle", async () => {
      (vaultRegistry as any).rootHandle = null;
      await mapRegistry.loadFromVault("v1");
      expect(vi.mocked(getVaultDir)).not.toHaveBeenCalled();
    });
  });

  describe("saveMaps", () => {
    it("should save maps to disk", async () => {
      vi.mocked(getVaultDir).mockResolvedValue({} as any);
      vi.mocked(saveMapsToDisk).mockResolvedValue(undefined);

      await expect(mapRegistry.saveMaps()).resolves.toBe(true);

      expect(mockQueue.enqueue).toHaveBeenCalledWith(
        "maps-metadata",
        expect.any(Function),
      );
      expect(saveMapsToDisk).toHaveBeenCalled();
      expect(mapRegistry.status).toBe("idle");
    });

    it("should handle save error", async () => {
      vi.mocked(saveMapsToDisk).mockRejectedValue(new Error("Disk Full"));
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      await expect(mapRegistry.saveMaps()).resolves.toBe(false);

      expect(mapRegistry.status).toBe("error");
      expect(notificationStore.notify).toHaveBeenCalledWith(
        expect.stringContaining("storage quota"),
        "error",
      );
      consoleSpy.mockRestore();
    });

    it("should keep status as saving until overlapping queued saves complete", async () => {
      vi.mocked(getVaultDir).mockResolvedValue({} as any);
      let resolveFirst!: () => void;
      let resolveSecond!: () => void;
      vi.mocked(saveMapsToDisk)
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              resolveFirst = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              resolveSecond = resolve;
            }),
        );

      const firstSave = mapRegistry.saveMaps();
      const secondSave = mapRegistry.saveMaps();
      await vi.waitFor(() => expect(saveMapsToDisk).toHaveBeenCalledTimes(2));

      resolveFirst();
      await expect(firstSave).resolves.toBe(true);
      expect(mapRegistry.status).toBe("saving");

      resolveSecond();
      await expect(secondSave).resolves.toBe(true);
      expect(mapRegistry.status).toBe("idle");
    });
  });

  describe("deleteMap", () => {
    it("should delete map and associated files", async () => {
      const mockMap = {
        id: "m1",
        assetPath: "maps/m1.png",
        fogOfWar: { maskPath: "maps/m1_mask.png" },
      };
      mapRegistry.maps = { m1: mockMap as any };
      vi.mocked(getVaultDir).mockResolvedValue({} as any);

      await mapRegistry.deleteMap("m1");

      expect(mapRegistry.maps["m1"]).toBeUndefined();
      expect(deleteOpfsEntry).toHaveBeenCalledTimes(2);
      expect(saveMapsToDisk).toHaveBeenCalled();
    });

    it("never deletes a file outside the maps folder", async () => {
      mapRegistry.maps = {
        m1: {
          id: "m1",
          assetPath: ".codex",
          fogOfWar: { maskPath: ".codex/maps.json" },
        } as any,
        m2: { id: "m2", assetPath: "maps/../entities/a.md" } as any,
      };
      vi.mocked(getVaultDir).mockResolvedValue({} as any);

      await mapRegistry.deleteMap("m1");
      await mapRegistry.deleteMap("m2");

      expect(mapRegistry.maps["m1"]).toBeUndefined();
      expect(deleteOpfsEntry).not.toHaveBeenCalled();
    });

    it("should handle deletion in Demo Mode", async () => {
      sessionModeStore.isDemoMode = true;
      mapRegistry.maps = { m1: { id: "m1" } as any };

      await mapRegistry.deleteMap("m1");

      expect(notificationStore.notify).toHaveBeenCalledWith(
        expect.stringContaining("disabled in Demo Mode"),
        "info",
      );
      expect(mapRegistry.maps["m1"]).toBeDefined();
    });

    it("should ignore NotFoundError during file deletion", async () => {
      const mockMap = { id: "m1", assetPath: "maps/m1.png" };
      mapRegistry.maps = { m1: mockMap as any };
      vi.mocked(getVaultDir).mockResolvedValue({} as any);
      const error = new Error("Not found");
      error.name = "NotFoundError";
      vi.mocked(deleteOpfsEntry).mockRejectedValue(error);

      await expect(mapRegistry.deleteMap("m1")).resolves.toBeUndefined();
      expect(saveMapsToDisk).toHaveBeenCalled();
    });

    it("should throw non-NotFoundError during file deletion", async () => {
      const mockMap = { id: "m1", assetPath: "maps/m1.png" };
      mapRegistry.maps = { m1: mockMap as any };
      vi.mocked(deleteOpfsEntry).mockRejectedValue(
        new Error("Permission denied"),
      );

      await mapRegistry.deleteMap("m1");
      expect(notificationStore.notify).toHaveBeenCalledWith(
        expect.stringContaining("Failed to fully delete"),
        "error",
      );
    });

    it("should return early if dependencies missing in saveMaps", async () => {
      (vaultRegistry as any).activeVaultId = null;
      await expect(mapRegistry.saveMaps()).resolves.toBe(false);
      expect(vi.mocked(saveMapsToDisk)).not.toHaveBeenCalled();
    });

    it("should return early if dependencies missing in deleteMap", async () => {
      (vaultRegistry as any).activeVaultId = null;
      await mapRegistry.deleteMap("m1");
      expect(vi.mocked(deleteOpfsEntry)).not.toHaveBeenCalled();
    });

    it("should return early if map not found in deleteMap", async () => {
      mapRegistry.maps = {};
      await mapRegistry.deleteMap("m1");
      expect(vi.mocked(getVaultDir)).toHaveBeenCalled();
      expect(mockQueue.enqueue).not.toHaveBeenCalled();
    });

    it("should handle saveMapsToDisk error in deleteMap", async () => {
      mapRegistry.maps = { m1: { id: "m1" } as any };
      vi.mocked(saveMapsToDisk).mockRejectedValue(new Error("Disk full"));

      await mapRegistry.deleteMap("m1");
      expect(notificationStore.notify).toHaveBeenCalledWith(
        expect.stringContaining("Failed to fully delete map"),
        "error",
      );
    });

    it("should handle error during maskPath deletion", async () => {
      const mockMap = {
        id: "m1",
        assetPath: "maps/m1.png",
        fogOfWar: { maskPath: "maps/m1_mask.png" },
      };
      mapRegistry.maps = { m1: mockMap as any };
      vi.mocked(getVaultDir).mockResolvedValue({} as any);

      // Asset deletion succeeds, but mask deletion fails
      vi.mocked(deleteOpfsEntry)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error("Mask delete failed"));

      await mapRegistry.deleteMap("m1");
      expect(notificationStore.notify).toHaveBeenCalledWith(
        expect.stringContaining("Mask delete failed"),
        "error",
      );
    });

    it("should ignore NotFoundError during maskPath deletion", async () => {
      const mockMap = {
        id: "m1",
        assetPath: "maps/m1.png",
        fogOfWar: { maskPath: "maps/m1_mask.png" },
      };
      mapRegistry.maps = { m1: mockMap as any };
      vi.mocked(getVaultDir).mockResolvedValue({} as any);

      const error = new Error("Not found");
      error.name = "NotFoundError";

      vi.mocked(deleteOpfsEntry)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(error);

      await mapRegistry.deleteMap("m1");
      expect(saveMapsToDisk).toHaveBeenCalled();
    });
  });

  describe("a save that is stuck while the vault changes", () => {
    const written = () =>
      vi
        .mocked(saveMapsToDisk)
        .mock.calls.map(([dir, maps]) => [
          (dir as unknown as { name: string }).name,
          Object.keys(maps),
        ]);

    /** Holds the map list queue until released, as a slow disk would. */
    const holdQueue = () => {
      const queue = new KeyedTaskQueue();
      mapRegistry.init(queue);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      void queue.enqueue("maps-metadata", () => held);
      return { release, queue };
    };

    const switchTo = (vaultId: string, maps: Record<string, unknown>) => {
      mapRegistry.maps = maps as any;
      (vaultRegistry as any).activeVaultId = vaultId;
    };

    beforeEach(() => {
      vi.mocked(saveMapsToDisk).mockResolvedValue(undefined);
      vi.mocked(deleteOpfsEntry).mockResolvedValue(undefined);
      vi.mocked(getVaultDir).mockImplementation(
        async (_root, name) => ({ name }) as any,
      );
    });

    it.each([
      ["cleared", {}],
      ["replaced by another vault's maps", { other: { id: "other" } }],
    ])("writes the old vault's maps when the list is %s", async (_, next) => {
      const { release, queue } = holdQueue();
      mapRegistry.maps = { m1: { id: "m1", pins: [] } as any };
      const saving = mapRegistry.saveMaps();
      await Promise.resolve();

      switchTo("v2", next);
      release();

      await expect(saving).resolves.toBe(true);
      await queue.waitForAll();
      expect(written()).toEqual([["v1", ["m1"]]]);
    });

    it("keeps the old vault's other maps after a deletion", async () => {
      const { release } = holdQueue();
      mapRegistry.maps = { m1: { id: "m1" }, m2: { id: "m2" } } as any;
      const deleting = mapRegistry.deleteMap("m1");
      await vi.waitFor(() => expect(mapRegistry.maps.m1).toBeUndefined());

      switchTo("v2", {});
      release();

      await deleting;
      expect(written()).toEqual([["v1", ["m2"]]]);
    });

    it("does not bring back a map deleted after the save was queued", async () => {
      const { release, queue } = holdQueue();
      mapRegistry.maps = { m1: { id: "m1" }, m2: { id: "m2" } } as any;
      const saving = mapRegistry.saveMaps();
      const deleting = mapRegistry.deleteMap("m1");
      await vi.waitFor(() => expect(mapRegistry.maps.m1).toBeUndefined());
      release();

      await Promise.all([saving, deleting]);
      await queue.waitForAll();
      expect(written().at(-1)).toEqual(["v1", ["m2"]]);
    });

    it("saves the pins as they were when the save was asked for", async () => {
      const { release } = holdQueue();
      mapRegistry.maps = { m1: { id: "m1", pins: [{ id: "p1" }] } as any };
      const saving = mapRegistry.saveMaps();
      mapRegistry.maps.m1.pins.length = 0;
      release();

      await saving;
      const [, maps] = vi.mocked(saveMapsToDisk).mock.calls[0];
      expect(maps.m1.pins).toHaveLength(1);
    });
  });

  describe("maps changed in another tab", () => {
    beforeEach(async () => {
      vi.mocked(getVaultDir).mockResolvedValue({} as any);
      vi.mocked(saveMapsToDisk).mockResolvedValue(undefined);
      vi.mocked(loadMapsFromDisk).mockResolvedValue({
        m1: { id: "m1" },
      } as any);
      await mapRegistry.loadFromVault("v1");
    });

    it("does not write over them when asked not to", async () => {
      vi.mocked(loadMapsFromDisk).mockResolvedValue({
        m1: { id: "m1", pins: [{ id: "theirs" }] },
      } as any);
      await expect(mapRegistry.areMapsCurrent()).resolves.toBe(false);
      await expect(mapRegistry.saveMaps({ onlyIfCurrent: true })).resolves.toBe(
        false,
      );
      expect(saveMapsToDisk).not.toHaveBeenCalled();
      expect(mapRegistry.status).toBe("idle");
    });

    it("knows this tab's own saves and deletions", async () => {
      let stored: any = { m1: { id: "m1" } };
      vi.mocked(loadMapsFromDisk).mockImplementation(async () => stored);
      vi.mocked(saveMapsToDisk).mockImplementation(async (_dir, maps) => {
        stored = JSON.parse(JSON.stringify(maps));
      });
      mapRegistry.maps.m2 = { id: "m2" } as any;
      await expect(mapRegistry.areMapsCurrent()).resolves.toBe(true);
      await mapRegistry.saveMaps();
      await expect(mapRegistry.saveMaps({ onlyIfCurrent: true })).resolves.toBe(
        true,
      );
      await mapRegistry.deleteMap("m1");
      expect(Object.keys(stored)).toEqual(["m2"]);
      await expect(mapRegistry.areMapsCurrent()).resolves.toBe(true);
    });
  });

  describe("allMaps", () => {
    it("should reflect current maps values after assignments and deletions", () => {
      expect(mapRegistry.allMaps).toEqual([]);

      const mockMap1 = { id: "m1", name: "Map 1" } as any;
      const mockMap2 = { id: "m2", name: "Map 2" } as any;

      mapRegistry.maps = { m1: mockMap1, m2: mockMap2 };
      expect(mapRegistry.allMaps).toEqual([mockMap1, mockMap2]);

      const newMaps = { ...mapRegistry.maps };
      delete newMaps.m1;
      mapRegistry.maps = newMaps;
      expect(mapRegistry.allMaps).toEqual([mockMap2]);
    });

    it("should not re-allocate the derived array when unrelated state like status changes", () => {
      const mockMap = { id: "m1", name: "Map 1" } as any;
      mapRegistry.maps = { m1: mockMap };

      const firstArray = mapRegistry.allMaps;

      // Change unrelated status
      (mapRegistry as any).status = "loading";

      const secondArray = mapRegistry.allMaps;
      expect(firstArray).toBe(secondArray);
    });

    it("should return an empty array and handle negative/empty state cleanly", () => {
      mapRegistry.maps = {};
      expect(mapRegistry.allMaps).toEqual([]);
    });
  });
});
