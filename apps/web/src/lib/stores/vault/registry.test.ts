import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  listVaults,
  createVault,
  renameVault,
  deleteVault,
  getVault,
  updateLastOpened,
  updateLastInternalChange,
  onDurableVaultChange,
  onRegistryRefresh,
} from "./registry";
import { getDB } from "../../utils/idb";
import { systemClock } from "../../utils/runtime-deps";
import * as opfs from "../../utils/opfs";
import { sanitizeId } from "../../utils/markdown";

// 1. Mock dependencies
vi.mock("../../utils/idb", () => ({
  getDB: vi.fn(),
}));

vi.mock("../../utils/opfs", () => ({
  createVaultDir: vi.fn().mockResolvedValue(undefined),
  deleteVaultDir: vi.fn().mockResolvedValue(undefined),
  getVaultDir: vi.fn(),
}));

vi.mock("../../utils/markdown", () => ({
  sanitizeId: vi.fn((name) => name.toLowerCase().replace(/\s+/g, "-")),
}));

describe("Vault Registry", () => {
  let mockDB: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDB = {
      get: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
      getAll: vi.fn(),
    };
    vi.mocked(getDB).mockResolvedValue(mockDB as any);
  });

  describe("listVaults", () => {
    it("should return sorted vaults from database", async () => {
      const vaults = [
        { id: "v1", lastOpenedAt: 100 },
        { id: "v2", lastOpenedAt: 200 },
      ];
      mockDB.getAll.mockResolvedValue(vaults);

      const result = await listVaults();

      expect(result).toEqual([
        { id: "v2", lastOpenedAt: 200 },
        { id: "v1", lastOpenedAt: 100 },
      ]);
      expect(mockDB.getAll).toHaveBeenCalledWith("vaults");
    });
  });

  describe("createVault", () => {
    it("should throw if opfsRoot is missing", async () => {
      await expect(createVault(null as any, "My Vault")).rejects.toThrow(
        "Storage not initialized",
      );
    });

    it("should create a new vault record and directory", async () => {
      const mockRoot = {} as FileSystemDirectoryHandle;
      const result = await createVault(mockRoot, "My Vault");

      expect(sanitizeId).toHaveBeenCalledWith("My Vault");
      expect(opfs.createVaultDir).toHaveBeenCalledWith(
        mockRoot,
        expect.stringContaining("my-vault-"),
      );
      expect(mockDB.put).toHaveBeenCalledWith(
        "vaults",
        expect.objectContaining({
          name: "My Vault",
          artworkMode: "illustrations-first",
          entityCount: 0,
          syncState: expect.objectContaining({ status: "idle" }),
        }),
      );
      expect(result.name).toBe("My Vault");
      expect(result.id).toMatch(/^my-vault-/);
    });

    it("should fallback to 'vault' if name sanitizes to empty", async () => {
      vi.mocked(sanitizeId).mockReturnValue("");
      const mockRoot = {} as FileSystemDirectoryHandle;
      const result = await createVault(mockRoot, "!!!");

      expect(result.id).toMatch(/^vault-/);
    });
  });

  describe("renameVault", () => {
    it("should update name if vault exists", async () => {
      const existing = { id: "v1", name: "Old" };
      mockDB.get.mockResolvedValue(existing);

      const result = await renameVault("v1", "New");

      expect(mockDB.put).toHaveBeenCalledWith("vaults", {
        id: "v1",
        name: "New",
      });
      expect(result?.name).toBe("New");
    });

    it("should return null if vault does not exist", async () => {
      mockDB.get.mockResolvedValue(null);
      const result = await renameVault("v1", "New");
      expect(result).toBeNull();
    });
  });

  describe("deleteVault", () => {
    it("should return early if opfsRoot is missing", async () => {
      await deleteVault(null as any, "v1");
      expect(opfs.deleteVaultDir).not.toHaveBeenCalled();
    });

    it("should delete directory and database record", async () => {
      const mockRoot = {} as FileSystemDirectoryHandle;
      await deleteVault(mockRoot, "v1");

      expect(opfs.deleteVaultDir).toHaveBeenCalledWith(mockRoot, "v1");
      expect(mockDB.delete).toHaveBeenCalledWith("vaults", "v1");
    });

    it("should throw localized error if deletion fails", async () => {
      const mockRoot = {} as FileSystemDirectoryHandle;
      vi.mocked(opfs.deleteVaultDir).mockRejectedValue(new Error("Locked"));

      await expect(deleteVault(mockRoot, "v1")).rejects.toThrow(
        "Filesystem lock prevented deletion. Please try again.",
      );
    });
  });

  describe("getVault", () => {
    it("should return vault from db", async () => {
      const vault = { id: "v1", name: "Test" };
      mockDB.get.mockResolvedValue(vault);

      const result = await getVault("v1");
      expect(result).toEqual(vault);
    });
  });

  describe("updateLastOpened", () => {
    it("should update timestamp if vault exists", async () => {
      const existing = { id: "v1", lastOpenedAt: 0 };
      mockDB.get.mockResolvedValue(existing);
      const nowSpy = vi.spyOn(systemClock, "now").mockReturnValue(1234567);

      try {
        await updateLastOpened("v1");

        expect(mockDB.put).toHaveBeenCalledWith(
          "vaults",
          expect.objectContaining({
            id: "v1",
            lastOpenedAt: 1234567,
          }),
        );
      } finally {
        nowSpy.mockRestore();
      }
    });

    it("should do nothing if vault does not exist", async () => {
      mockDB.get.mockResolvedValue(null);
      await updateLastOpened("v1");
      expect(mockDB.put).not.toHaveBeenCalled();
    });
  });
});

describe("onDurableVaultChange (#3189)", () => {
  it("notifies subscribers after a durable write", async () => {
    vi.mocked(getDB).mockResolvedValue({
      get: async () => ({ id: "v1" }),
      put: async () => {},
    } as any);
    const seen: string[] = [];
    const unsub = onDurableVaultChange((id) => seen.push(id));

    await updateLastInternalChange("v1");

    expect(seen).toEqual(["v1"]);
    unsub();
  });

  it("passes along what the write touched (#3354)", async () => {
    vi.mocked(getDB).mockResolvedValue({
      get: async () => ({ id: "v1" }),
      put: async () => {},
    } as any);
    const seen: unknown[] = [];
    const unsub = onDurableVaultChange((id, change) => seen.push([id, change]));

    await updateLastInternalChange("v1", {
      kind: "entity",
      ids: ["a"],
      deleted: true,
    });
    await updateLastInternalChange("v1");

    expect(seen).toEqual([
      ["v1", { kind: "entity", ids: ["a"], deleted: true }],
      ["v1", undefined],
    ]);
    unsub();
  });

  it("stops notifying after unsubscribe", async () => {
    vi.mocked(getDB).mockResolvedValue({
      get: async () => ({ id: "v1" }),
      put: async () => {},
    } as any);
    const seen: string[] = [];
    const unsub = onDurableVaultChange((id) => seen.push(id));
    unsub();

    await updateLastInternalChange("v1");

    expect(seen).toEqual([]);
  });

  it("isolates a throwing listener so persistence still completes", async () => {
    const put = vi.fn(async () => {});
    vi.mocked(getDB).mockResolvedValue({
      get: async () => ({ id: "v1" }),
      put,
    } as any);
    const seen: string[] = [];
    const noisy = vi.spyOn(console, "error").mockImplementation(() => {});
    const unsubThrow = onDurableVaultChange(() => {
      throw new Error("boom");
    });
    const unsubOk = onDurableVaultChange((id) => seen.push(id));
    try {
      await updateLastInternalChange("v1");

      expect(put).toHaveBeenCalled();
      expect(seen).toEqual(["v1"]);
      expect(noisy).toHaveBeenCalled();
    } finally {
      noisy.mockRestore();
      unsubThrow();
      unsubOk();
    }
  });

  it("does not notify when there is no vault record", async () => {
    vi.mocked(getDB).mockResolvedValue({
      get: async () => null,
      put: async () => {},
    } as any);
    const seen: string[] = [];
    const unsub = onDurableVaultChange((id) => seen.push(id));
    try {
      await updateLastInternalChange("v1");

      expect(seen).toEqual([]);
    } finally {
      unsub();
    }
  });

  describe("onRegistryRefresh", () => {
    it("notifies listeners on debounced refresh and allows unsubscribe", async () => {
      vi.useFakeTimers();
      try {
        vi.mocked(getDB).mockResolvedValue({
          get: async () => ({ id: "v1" }),
          put: async () => {},
        } as any);

        let refreshCount = 0;
        const unsub = onRegistryRefresh(() => {
          refreshCount++;
        });

        await updateLastInternalChange("v1");
        vi.advanceTimersByTime(150);

        expect(refreshCount).toBe(1);

        unsub();
        await updateLastInternalChange("v1");
        vi.advanceTimersByTime(150);

        expect(refreshCount).toBe(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
