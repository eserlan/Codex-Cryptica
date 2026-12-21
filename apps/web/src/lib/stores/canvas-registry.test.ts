import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CanvasRegistryStore, canvasRegistry } from "./canvas-registry.svelte";
import { vaultRegistry } from "./vault-registry.svelte";
import * as vaultIO from "./vault/io";
import { getVaultDir } from "../utils/opfs";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { updateLastInternalChange } from "./vault/registry";

vi.mock("./vault-registry.svelte", () => ({
  vaultRegistry: {
    rootHandle: { kind: "directory" },
    activeVaultId: "test-vault",
    updateEntityCount: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("./vault/io", () => ({
  saveCanvasToDisk: vi.fn().mockResolvedValue(undefined),
  loadCanvasesFromDisk: vi.fn().mockResolvedValue({}),
  deleteCanvasFromDisk: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../utils/opfs", () => ({
  getVaultDir: vi
    .fn()
    .mockResolvedValue({ kind: "directory", name: "test-vault" }),
  walkOpfsDirectory: vi.fn().mockResolvedValue([]),
  deleteOpfsEntry: vi.fn().mockResolvedValue(undefined),
  writeOpfsFile: vi.fn().mockResolvedValue(undefined),
  readOpfsBlob: vi.fn().mockResolvedValue(new Blob()),
  getDirHandle: vi.fn().mockResolvedValue({ kind: "directory" }),
  isNotFoundError: vi.fn().mockReturnValue(false),
}));

vi.mock("./vault/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./vault/registry")>()),
  updateLastInternalChange: vi.fn().mockResolvedValue(undefined),
}));

// Mock confirm for deletion
vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));

describe("CanvasRegistryStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vaultRegistry.activeVaultId = "test-vault";
    canvasRegistry.clear();
    canvasRegistry.init({
      enqueue: vi.fn((id, cb) => cb()),
    } as any);
    notificationStore.confirm = vi.fn().mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should create a new canvas with proper metadata and slug", async () => {
    const name = "My New Workspace";
    const slug = await canvasRegistry.create(name);

    expect(slug).toBe("my-new-workspace");
    expect(canvasRegistry.allCanvases).toHaveLength(1);

    const canvas = canvasRegistry.allCanvases[0];
    expect(canvas.name).toBe(name);
    expect(canvas.slug).toBe(slug);
    expect(canvas.nodes).toEqual([]);
    expect(canvas.edges).toEqual([]);
    expect(canvas.id).toBeDefined();

    expect(vaultIO.saveCanvasToDisk).toHaveBeenCalled();
  });

  it("reports a written canvas as saved when only the change record fails (#6061)", async () => {
    const id = "canvas-bookkeeping";
    canvasRegistry.canvases[id] = {
      id,
      name: "C",
      slug: "c",
      nodes: [],
      edges: [],
    };
    vi.mocked(updateLastInternalChange).mockRejectedValueOnce(new Error("idb"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const notify = vi.spyOn(notificationStore, "notify");

    await expect(canvasRegistry.saveCanvas(id)).resolves.toBe(true);
    expect(vaultIO.saveCanvasToDisk).toHaveBeenCalledTimes(1);
    expect(canvasRegistry.status).toBe("idle");
    expect(warn).toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("reports a failed canvas file write as not saved and skips the change record", async () => {
    const id = "canvas-write-fails";
    canvasRegistry.canvases[id] = {
      id,
      name: "C",
      slug: "c",
      nodes: [],
      edges: [],
    };
    vi.mocked(vaultIO.saveCanvasToDisk).mockRejectedValueOnce(
      new Error("quota"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const notify = vi.spyOn(notificationStore, "notify");

    await expect(canvasRegistry.saveCanvas(id)).resolves.toBe(false);
    expect(updateLastInternalChange).not.toHaveBeenCalled();
    expect(canvasRegistry.status).toBe("error");
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("Failed"),
      "error",
    );
  });

  it("should generate unique slugs for name collisions", async () => {
    await canvasRegistry.create("Collision");
    const slug2 = await canvasRegistry.create("Collision");

    expect(slug2).toMatch(/^collision-[a-z0-9]{4}$/);
    expect(canvasRegistry.allCanvases).toHaveLength(2);
  });

  it("should persist name and slug changes during rename", async () => {
    const _originalSlug = await canvasRegistry.create("Original Name");
    const canvas = canvasRegistry.allCanvases[0];
    const id = canvas.id;

    const newSlug = await canvasRegistry.rename(id!, "Updated Name");

    expect(newSlug).toBe("updated-name");
    expect(canvasRegistry.canvases[id!].name).toBe("Updated Name");
    expect(canvasRegistry.canvases[id!].slug).toBe("updated-name");
    expect(vaultIO.saveCanvasToDisk).toHaveBeenCalledTimes(2);
  });

  it("should physically delete canvas file and remove from state", async () => {
    await canvasRegistry.create("To Delete");
    const canvas = canvasRegistry.allCanvases[0];
    const id = canvas.id;

    await canvasRegistry.delete(id!);

    expect(canvasRegistry.canvases[id!]).toBeUndefined();
    expect(canvasRegistry.allCanvases).toHaveLength(0);
    expect(vaultIO.deleteCanvasFromDisk).toHaveBeenCalled();
  });

  it("should handle creation with symbol-only names by falling back to ID", async () => {
    const slug = await canvasRegistry.create("!!!@#$%");
    expect(slug).toBeDefined();
    expect(slug?.length).toBeGreaterThan(0);
    expect(canvasRegistry.allCanvases[0].name).toBe("!!!@#$%");
  });

  it("should use an imported delve title as the canvas name", async () => {
    const slug = await canvasRegistry.importCanvas({
      id: "delve-canvas-howling-caverns",
      title: "The Howling Caverns",
      nodes: [],
      edges: [],
    });

    expect(slug).toBe("the-howling-caverns");
    expect(canvasRegistry.canvases["delve-canvas-howling-caverns"].name).toBe(
      "The Howling Caverns",
    );
  });

  it("should canonicalize legacy delve node payloads before persistence", async () => {
    await canvasRegistry.importCanvas({
      id: "legacy-public-delve",
      title: "The Bell Vault",
      nodes: [
        {
          id: "room-1",
          type: "delveRoom",
          position: { x: 0, y: 0 },
          sectorId: "sector-1",
          sectorName: "The Bell Vault",
          name: "Flooded Threshold",
          role: "entrance",
          summary: "A flooded gate.",
          description: "Black water covers the steps.",
          stocking: {},
        },
      ],
      edges: [],
    });

    const savedCanvas = vi.mocked(vaultIO.saveCanvasToDisk).mock.calls[0][2];
    expect(savedCanvas.nodes[0]).toMatchObject({
      id: "room-1",
      data: expect.objectContaining({
        sectorId: "sector-1",
        name: "Flooded Threshold",
      }),
    });
    expect(savedCanvas.nodes[0]).not.toHaveProperty("sectorId");
  });

  it("should preserve accented letters when generating a canvas slug", async () => {
    const slug = await canvasRegistry.importCanvas({
      id: "delve-canvas-sziklakonny",
      title: "Sziklakönny Grotto",
      nodes: [],
      edges: [],
    });

    expect(slug).toBe("sziklakonny-grotto");
  });

  it("should retain the generic canvas name when an import has no name or title", async () => {
    const slug = await canvasRegistry.importCanvas({
      id: "unnamed-delve-canvas",
      nodes: [],
      edges: [],
    });

    expect(slug).toBe("delve-canvas-map");
    expect(canvasRegistry.canvases["unnamed-delve-canvas"].name).toBe(
      "Delve Canvas Map",
    );
  });

  it("should correctly load canvases from vault", async () => {
    const mockCanvases = {
      "id-1": {
        id: "id-1",
        name: "Loaded",
        slug: "loaded",
        nodes: [],
        edges: [],
      },
    };
    vi.mocked(vaultIO.loadCanvasesFromDisk).mockResolvedValue(mockCanvases);

    await canvasRegistry.loadFromVault("test-vault");

    expect(canvasRegistry.isLoaded).toBe(true);
    expect(canvasRegistry.canvases).toEqual(mockCanvases);
    expect(getVaultDir).toHaveBeenCalledWith(
      vaultRegistry.rootHandle,
      "test-vault",
    );
  });

  it("coalesces initial registry readers before importing a generated canvas", async () => {
    let finishRead!: (canvases: Record<string, never>) => void;
    vi.mocked(vaultIO.loadCanvasesFromDisk).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = resolve;
        }),
    );
    const first = canvasRegistry.loadFromVault("test-vault");
    const second = canvasRegistry.loadFromVault("test-vault");
    expect(first).toBe(second);
    const imported = canvasRegistry.importCanvas({
      id: "generated",
      title: "Generated delve",
      nodes: [],
      edges: [],
    });
    await vi.waitFor(() => expect(finishRead).toBeDefined());
    expect(canvasRegistry.allCanvases).toHaveLength(0);
    finishRead({});
    await Promise.all([first, second, imported]);
    expect(vaultIO.loadCanvasesFromDisk).toHaveBeenCalledTimes(1);
    expect(canvasRegistry.canvases.generated?.name).toBe("Generated delve");
  });

  it("ignores a stale disk read after the registry is cleared", async () => {
    let finishRead!: (canvases: Record<string, never>) => void;
    vi.mocked(vaultIO.loadCanvasesFromDisk).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = resolve;
        }),
    );
    const pending = canvasRegistry.loadFromVault("test-vault");
    await vi.waitFor(() => expect(finishRead).toBeDefined());
    canvasRegistry.clear();
    finishRead({});
    await pending;
    expect(canvasRegistry.isLoaded).toBe(false);
  });

  it("aborts an import when its pending registry read crosses a vault switch", async () => {
    let finishRead!: (canvases: Record<string, never>) => void;
    vi.mocked(vaultIO.loadCanvasesFromDisk).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = resolve;
        }),
    );
    const pendingRead = canvasRegistry.loadFromVault("test-vault");
    await vi.waitFor(() => expect(finishRead).toBeDefined());

    const imported = canvasRegistry.importCanvas({
      id: "generated-before-switch",
      title: "Generated delve",
      nodes: [],
      edges: [],
    });

    canvasRegistry.clear();
    vaultRegistry.activeVaultId = "new-vault";
    finishRead({});

    await expect(imported).rejects.toThrow(
      "Canvas import was interrupted by a vault switch",
    );
    await pendingRead;

    expect(canvasRegistry.canvases["generated-before-switch"]).toBeUndefined();
    expect(vaultIO.saveCanvasToDisk).not.toHaveBeenCalled();
  });

  it("waits for an in-flight imported canvas save before starting a second disk read", async () => {
    let finishSave!: () => void;
    let savedToDisk: Record<string, any> = {};

    vi.mocked(vaultIO.saveCanvasToDisk).mockImplementationOnce(
      (_vaultDir, id, data) =>
        new Promise((resolve) => {
          finishSave = () => {
            savedToDisk = { [id]: data };
            resolve();
          };
        }),
    );
    vi.mocked(vaultIO.loadCanvasesFromDisk).mockImplementation(async () => ({
      ...savedToDisk,
    }));

    // Initial registry read completes before the import starts.
    await canvasRegistry.loadFromVault("test-vault");
    expect(vaultIO.loadCanvasesFromDisk).toHaveBeenCalledTimes(1);

    const imported = canvasRegistry.importCanvas({
      id: "adv-canvas-1",
      title: "The Sunken Spire",
      nodes: [],
      edges: [],
    });
    await vi.waitFor(() => expect(finishSave).toBeDefined());

    // Deferred vault sync triggers a second loadFromVault while saveCanvasToDisk is in flight.
    const secondLoad = canvasRegistry.loadFromVault("test-vault");
    await Promise.resolve();
    expect(vaultIO.loadCanvasesFromDisk).toHaveBeenCalledTimes(1);

    finishSave();
    await Promise.all([imported, secondLoad]);

    expect(vaultIO.loadCanvasesFromDisk).toHaveBeenCalledTimes(2);
    expect(canvasRegistry.canvases["adv-canvas-1"]?.name).toBe(
      "The Sunken Spire",
    );
  });

  it("preserves an in-memory canvas whose save starts during an active disk read", async () => {
    let finishRead!: (canvases: Record<string, never>) => void;
    let finishSave!: () => void;

    vi.mocked(vaultIO.loadCanvasesFromDisk).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = resolve;
        }),
    );
    vi.mocked(vaultIO.saveCanvasToDisk).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );

    const pendingRead = canvasRegistry.loadFromVault("test-vault");
    await vi.waitFor(() => expect(finishRead).toBeDefined());

    const created = canvasRegistry.create("In-Flight Canvas");
    await vi.waitFor(() => expect(finishSave).toBeDefined());

    // Disk read returns empty (stale/truncated before save completes).
    finishRead({});
    await pendingRead;

    expect(canvasRegistry.allCanvases).toHaveLength(1);
    expect(canvasRegistry.allCanvases[0].name).toBe("In-Flight Canvas");

    finishSave();
    await created;
  });

  it("cancels a load waiting on an in-flight save when the vault switches", async () => {
    let finishSave!: () => void;
    vi.mocked(vaultIO.saveCanvasToDisk).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );

    const imported = canvasRegistry.importCanvas({
      id: "adv-canvas-switch",
      title: "Before Switch",
      nodes: [],
      edges: [],
    });
    await vi.waitFor(() => expect(finishSave).toBeDefined());

    const waitingLoad = canvasRegistry.loadFromVault("test-vault");
    canvasRegistry.clear();
    vaultRegistry.activeVaultId = "other-vault";

    finishSave();
    await Promise.all([imported, waitingLoad]);

    expect(vaultIO.loadCanvasesFromDisk).not.toHaveBeenCalled();
    expect(canvasRegistry.isLoaded).toBe(false);
    expect(canvasRegistry.canvases["adv-canvas-switch"]).toBeUndefined();
  });

  describe("addEntities", () => {
    beforeEach(async () => {
      await canvasRegistry.create("Test Canvas");
    });

    it("should add single entity to canvas", async () => {
      const canvasId = canvasRegistry.allCanvases[0].id!;
      const result = await canvasRegistry.addEntities(canvasId, ["entity-1"]);

      expect(result.added).toEqual(["entity-1"]);
      expect(result.skipped).toEqual([]);
      expect(result.errors).toEqual([]);

      const nodes = canvasRegistry.allCanvases[0].nodes;
      expect(nodes).toHaveLength(1);
      expect(nodes[0].entityId).toBe("entity-1");
      expect(nodes[0].position).toBeDefined();
    });

    it("should skip duplicate entities", async () => {
      const canvasId = canvasRegistry.allCanvases[0].id!;

      await canvasRegistry.addEntities(canvasId, ["entity-1"]);
      const result = await canvasRegistry.addEntities(canvasId, ["entity-1"]);

      expect(result.added).toEqual([]);
      expect(result.skipped).toEqual(["entity-1"]);
      expect(canvasRegistry.allCanvases[0].nodes).toHaveLength(1);
    });

    it("should handle mixed new and duplicate entities", async () => {
      const canvasId = canvasRegistry.allCanvases[0].id!;

      await canvasRegistry.addEntities(canvasId, ["entity-1"]);
      const result = await canvasRegistry.addEntities(canvasId, [
        "entity-1",
        "entity-2",
        "entity-3",
      ]);
      expect(result.added).toEqual(["entity-2", "entity-3"]);
      expect(result.skipped).toEqual(["entity-1"]);
      expect(canvasRegistry.allCanvases[0].nodes).toHaveLength(3);

      const nodes = canvasRegistry.allCanvases[0].nodes;
      expect(nodes.map((n: { entityId: string }) => n.entityId)).toEqual([
        "entity-1",
        "entity-2",
        "entity-3",
      ]);

      // Verify spread (entity-2 and entity-3 should have different positions)
      expect(nodes[1].position).not.toEqual(nodes[2].position);
      expect(nodes[1].position.x).toBe(400 + (1 % 3) * 250);
      expect(nodes[2].position.x).toBe(400 + (2 % 3) * 250);
    });
    it("should return error for non-existent canvas", async () => {
      const result = await canvasRegistry.addEntities("non-existent-id", [
        "entity-1",
      ]);

      expect(result.added).toEqual([]);
      expect(result.skipped).toEqual([]);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].error).toBe("Canvas not found");
    });

    it("should return empty result for empty entityIds array", async () => {
      const canvasId = canvasRegistry.allCanvases[0].id!;
      const result = await canvasRegistry.addEntities(canvasId, []);

      expect(result.added).toEqual([]);
      expect(result.skipped).toEqual([]);
      expect(result.errors).toEqual([]);
    });

    it("should report invalid entity IDs in errors", async () => {
      const canvasId = canvasRegistry.allCanvases[0].id!;
      const result = await canvasRegistry.addEntities(canvasId, [
        "valid-id",
        "",
        "   ",
      ]);

      expect(result.added).toEqual(["valid-id"]);
      expect(result.errors).toHaveLength(2);
      expect(result.errors.map((e) => e.error)).toContain("Invalid entity ID");
    });

    it("should update lastModified timestamp", async () => {
      const now = vi.fn(() => 150_000);
      const store = new CanvasRegistryStore({
        clock: { now },
        idGenerator: { uuid: () => "canvas-id" },
      });
      await store.create("Test Canvas");

      const result = await store.addEntities("canvas-id", ["entity-1"]);

      expect(result.added).toEqual(["entity-1"]);
      expect(store.canvases["canvas-id"].lastModified).toBe(150_000);
      expect(now).toHaveBeenCalledTimes(2);

      const missing = await store.addEntities("missing-canvas", ["entity-2"]);
      expect(missing.errors).toEqual([
        { entityId: "", error: "Canvas not found" },
      ]);
      expect(now).toHaveBeenCalledTimes(2);
    });
  });

  describe("createCanvas with entities", () => {
    it("should create canvas with entities", async () => {
      const result = await canvasRegistry.createCanvas([
        "entity-1",
        "entity-2",
      ]);

      expect(result).not.toBeNull();
      expect(result?.name).toBe("2 entities");
      const nodes = canvasRegistry.allCanvases[0].nodes;
      expect(nodes.map((n: { entityId: string }) => n.entityId)).toEqual([
        "entity-1",
        "entity-2",
      ]);

      // Verify spread
      expect(nodes[0].position.x).toBe(400);
      expect(nodes[1].position.x).toBe(400 + 250);
    });

    it("should deduplicate entities in createCanvas", async () => {
      const result = await canvasRegistry.createCanvas([
        "entity-1",
        "entity-1",
        "entity-2",
      ]);

      expect(result).not.toBeNull();
      expect(
        canvasRegistry.allCanvases[0].nodes.map(
          (n: { entityId: string }) => n.entityId,
        ),
      ).toEqual(["entity-1", "entity-2"]);
    });

    it("should use custom title if provided", async () => {
      const result = await canvasRegistry.createCanvas(
        ["entity-1"],
        "My Custom Canvas",
      );

      expect(result?.name).toBe("My Custom Canvas");
    });

    it("should return null for empty entityIds", async () => {
      const result = await canvasRegistry.createCanvas([]);
      expect(result).toBeNull();
    });

    it("should use singular 'entity' for single entity", async () => {
      const result = await canvasRegistry.createCanvas(["entity-1"]);
      expect(result?.name).toBe("1 entity");
    });
  });

  it("returns true on saveCanvas success and false when disk persistence fails", async () => {
    await canvasRegistry.loadFromVault("test-vault");
    await canvasRegistry.importCanvas({
      id: "c-save-check",
      title: "Save Check",
      nodes: [],
      edges: [],
    });

    expect(await canvasRegistry.saveCanvas("c-save-check")).toBe(true);
    expect(canvasRegistry.status).toBe("idle");

    vi.mocked(vaultIO.saveCanvasToDisk).mockRejectedValueOnce(
      new Error("QuotaExceededError"),
    );
    expect(await canvasRegistry.saveCanvas("c-save-check")).toBe(false);
    expect(canvasRegistry.status).toBe("error");
  });
});
