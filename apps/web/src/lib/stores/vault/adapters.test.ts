import { describe, it, expect, vi, beforeEach } from "vitest";
import * as adapters from "./adapters.svelte";
import * as opfs from "../../utils/opfs";
import * as markdown from "../../utils/markdown";
import { cacheService } from "../../services/cache.svelte";
import * as imageProcessing from "../../utils/image-processing";
import { getDB } from "../../utils/idb";
import { LocalSyncService, SyncRegistry } from "@codex/sync-engine";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

vi.mock("../../utils/opfs", () => ({
  walkOpfsDirectory: vi.fn(),
  writeOpfsFile: vi.fn(),
  deleteOpfsEntry: vi.fn(),
  isNotFoundError: vi.fn(),
  readOpfsBlob: vi.fn(),
  getDirHandle: vi.fn(),
}));

vi.mock("../../utils/markdown", () => ({
  parseMarkdown: vi.fn(),
  stringifyEntity: vi.fn(),
  deriveIdFromPath: vi.fn(),
  sanitizeId: vi.fn((x) =>
    x
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, ""),
  ),
}));

vi.mock("../../services/cache.svelte", () => ({
  cacheService: {
    get: vi.fn(),
    getVaultEntries: vi.fn(),
    set: vi.fn(),
    bulkSet: vi.fn(),
  },
}));

vi.mock("../../utils/image-processing", () => ({
  convertToWebP: vi.fn(),
  generateThumbnail: vi.fn(),
  getImageDimensions: vi.fn(),
}));

vi.mock("../../utils/idb", () => ({
  getDB: vi.fn(),
}));

vi.mock("@codex/sync-engine", () => {
  const LocalSyncService = vi.fn();
  const SyncRegistry = vi.fn();
  return { LocalSyncService, SyncRegistry };
});

// Mock Svelte 5 $state
vi.stubGlobal("$state", {
  snapshot: vi.fn((x) => x),
});

describe("Adapters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notificationStore.notify = vi.fn();
  });

  describe("fileIOAdapter", () => {
    it("should walk directory", async () => {
      const mockDir = {} as any;
      const callback = vi.fn();
      await (adapters.fileIOAdapter.walkDirectory as any)(mockDir, callback);
      expect(opfs.walkOpfsDirectory).toHaveBeenCalledWith(mockDir, callback);
    });

    it("should read file as text", async () => {
      const mockFile = {
        text: vi.fn().mockResolvedValue("content"),
      };
      const mockEntry = {
        handle: {
          getFile: vi.fn().mockResolvedValue(mockFile),
        },
      } as any;
      const content = await adapters.fileIOAdapter.readFileAsText(mockEntry);
      expect(content).toBe("content");
      expect(mockEntry.handle.getFile).toHaveBeenCalled();
    });

    it("should write entity file", async () => {
      const mockDir = {} as any;
      const mockEntity = { id: "e1", _path: ["e1.md"] };
      vi.mocked(markdown.stringifyEntity).mockReturnValue("mock-yaml");

      await adapters.fileIOAdapter.writeEntityFile(
        mockDir,
        "v1",
        mockEntity as any,
      );

      expect(markdown.stringifyEntity).toHaveBeenCalled();
      expect(opfs.writeOpfsFile).toHaveBeenCalledWith(
        ["e1.md"],
        "mock-yaml",
        mockDir,
        "v1",
      );
    });

    it("should get cached entity", async () => {
      vi.mocked(cacheService.get).mockResolvedValue({ id: "e1" } as any);
      const entity = await adapters.fileIOAdapter.getCachedEntity("v1", "path");
      expect((entity as any).id).toBe("e1");
      expect(cacheService.get).toHaveBeenCalledWith("v1:path");
    });

    it("should get cached entities in bulk", async () => {
      const bulkMap = new Map([
        ["a.md", { lastModified: 100, entity: { id: "e1" } as any }],
      ]);
      vi.mocked(cacheService.getVaultEntries).mockResolvedValue(bulkMap);
      const result = await adapters.fileIOAdapter.getCachedEntitiesBulk!("v1");
      expect(cacheService.getVaultEntries).toHaveBeenCalledWith("v1");
      expect(result).toBe(bulkMap);
    });

    it("should set cached entity", async () => {
      await adapters.fileIOAdapter.setCachedEntity("v1", "path", 123, {
        id: "e1",
      } as any);
      expect(cacheService.set).toHaveBeenCalledWith("v1:path", 123, {
        id: "e1",
      });
    });

    it("should set cached entities in bulk", async () => {
      await adapters.fileIOAdapter.setCachedEntitiesBulk!("v1", [
        { path: "path1", lastModified: 100, entity: { id: "e1" } as any },
        { path: "path2", lastModified: 200, entity: { id: "e2" } as any },
      ]);
      expect(cacheService.bulkSet).toHaveBeenCalledWith([
        { path: "v1:path1", lastModified: 100, entity: { id: "e1" } },
        { path: "v1:path2", lastModified: 200, entity: { id: "e2" } },
      ]);
    });

    it("should parse markdown with all fields", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {
          id: "e1",
          type: "person",
          title: "The King",
          labels: ["important"],
          connections: ["e2"],
          lore: "Long ago...",
        },
        content: "hello",
      } as any);
      const entity = adapters.fileIOAdapter.parseMarkdown("text", ["path"]);
      expect(entity!.id).toBe("e1");
      expect(entity!.type).toBe("person");
      expect(entity!.title).toBe("The King");
      expect(entity!.labels).toEqual(["important"]);
      expect((entity as any).tags).toBeUndefined();
      expect(entity!.connections).toEqual(["e2"]);
      expect(entity!.content).toBe("hello");
      expect(entity!.lore).toBe("Long ago...");
      expect(entity!._path).toEqual(["path"]);
    });

    it("folds legacy tags into labels when labels is missing", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {
          id: "e-legacy",
          type: "person",
          title: "Old Hero",
          tags: ["veteran"],
        },
        content: "hello",
      } as any);
      const entity = adapters.fileIOAdapter.parseMarkdown("text", ["path"]);
      expect(entity!.labels).toEqual(["veteran"]);
      expect((entity as any).tags).toBeUndefined();
    });

    it("folds legacy tags into labels when labels is an empty array", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {
          id: "e-legacy-empty-labels",
          type: "person",
          title: "Old Hero",
          labels: [],
          tags: ["veteran", "warrior"],
        },
        content: "hello",
      } as any);
      const entity = adapters.fileIOAdapter.parseMarkdown("text", ["path"]);
      expect(entity!.labels).toEqual(["veteran", "warrior"]);
      expect((entity as any).tags).toBeUndefined();
    });

    it("keeps type=note for a note with an unrelated `kind` sub-classification (e.g. SEO language entries)", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {
          id: "elvish-glossary",
          type: "note",
          kind: "language",
          title: "Elvish Glossary",
        },
        content: "body",
      } as any);
      const entity = adapters.fileIOAdapter.parseMarkdown("text", [
        "elvish-glossary.md",
      ]);
      expect(entity!.type).toBe("note");
    });

    it("should handle missing metadata in parseMarkdown and use defaults", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {},
        content: "hello",
      } as any);
      vi.mocked(markdown.deriveIdFromPath).mockReturnValue("derived-id");
      const entity = adapters.fileIOAdapter.parseMarkdown("text", ["path"]);
      expect(entity!.id).toBe("derived-id");
      expect(entity!.title).toBe("path");
      expect(entity!.type).toBe("note");
      expect(entity!.labels).toEqual([]);
      expect((entity as any).tags).toBeUndefined();
      expect(entity!.connections).toEqual([]);
      expect(entity!.lore).toBe("");
      expect(entity!._path).toEqual(["path"]);
    });

    it("should automatically add 'past' label during parse if entity has valid end_date", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {
          id: "e1",
          labels: [],
          end_date: { year: 1800 },
        },
        content: "content",
      } as any);
      const entity = adapters.fileIOAdapter.parseMarkdown("text", ["path"]);
      expect(entity!.labels).toContain("past");
    });

    it("should remove 'past' label during parse if entity has no end_date", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {
          id: "e1",
          labels: ["past"],
        },
        content: "content",
      } as any);
      const entity = adapters.fileIOAdapter.parseMarkdown("text", ["path"]);
      expect(entity!.labels).not.toContain("past");
    });

    it("should not duplicate 'past' label during parse if already present and end_date is valid", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {
          id: "e1",
          labels: ["past"],
          end_date: { year: 1800 },
        },
        content: "content",
      } as any);
      const entity = adapters.fileIOAdapter.parseMarkdown("text", ["path"]);
      expect(entity!.labels).toEqual(["past"]);
    });

    it("should check isNotFoundError", () => {
      const err = new Error();
      adapters.fileIOAdapter.isNotFoundError(err);
      expect(opfs.isNotFoundError).toHaveBeenCalledWith(err);
    });
  });

  describe("syncIOAdapter", () => {
    it("should handle walkDirectory and other OPFS calls", async () => {
      const mockDir = {} as any;
      const callback = vi.fn();
      await (adapters.syncIOAdapter.walkDirectory as any)(mockDir, callback);
      expect(opfs.walkOpfsDirectory).toHaveBeenCalledWith(mockDir, callback);

      await (adapters.syncIOAdapter.deleteOpfsEntry as any)(
        ["path"],
        mockDir,
        "v1",
      );
      expect(opfs.deleteOpfsEntry).toHaveBeenCalled();

      await (adapters.syncIOAdapter.writeOpfsFile as any)(
        ["path"],
        "content",
        mockDir,
        "v1",
      );
      expect(opfs.writeOpfsFile).toHaveBeenCalled();

      await (adapters.syncIOAdapter.readOpfsBlob as any)(
        ["path"],
        mockDir,
        "v1",
      );
      expect(opfs.readOpfsBlob).toHaveBeenCalled();

      await (adapters.syncIOAdapter.getDirectoryHandle as any)(
        mockDir,
        ["path"],
        true,
      );
      expect(opfs.getDirHandle).toHaveBeenCalled();

      adapters.syncIOAdapter.isNotFoundError(new Error());
      expect(opfs.isNotFoundError).toHaveBeenCalled();
    });

    it("should handle local handle operations", async () => {
      const mockDB = {
        get: vi.fn().mockResolvedValue("handle"),
        put: vi.fn(),
        delete: vi.fn(),
      };
      vi.mocked(getDB).mockResolvedValue(mockDB as any);

      const handle = await adapters.syncIOAdapter.getLocalHandle("v1");
      expect(handle).toBe("handle");
      expect(mockDB.get).toHaveBeenCalledWith("settings", "folderHandle_v1");

      await adapters.syncIOAdapter.setLocalHandle("v1", "new-handle" as any);
      expect(mockDB.put).toHaveBeenCalledWith(
        "settings",
        "new-handle",
        "folderHandle_v1",
      );

      await adapters.syncIOAdapter.deleteLocalHandle("v1");
      expect(mockDB.delete).toHaveBeenCalledWith("settings", "folderHandle_v1");
    });

    it("should parse markdown", () => {
      vi.mocked(markdown.parseMarkdown).mockReturnValue({
        metadata: {},
        content: "",
      } as any);
      adapters.syncIOAdapter.parseMarkdown("text");
      expect(markdown.parseMarkdown).toHaveBeenCalledWith("text");
    });

    it("should show directory picker", async () => {
      const mockPicker = vi.fn().mockResolvedValue("handle");
      vi.stubGlobal("window", {
        showDirectoryPicker: mockPicker,
      });
      const handle = await adapters.syncIOAdapter.showDirectoryPicker();
      expect(handle).toBe("handle");
      expect(mockPicker).toHaveBeenCalledWith({ mode: "readwrite" });
      vi.unstubAllGlobals();
    });
  });

  describe("syncNotifier", () => {
    it("should notify", () => {
      adapters.syncNotifier.notify("msg", "success");
      expect(notificationStore.notify).toHaveBeenCalledWith("msg", "success");

      adapters.syncNotifier.notify("msg", "warning");
      expect(notificationStore.notify).toHaveBeenCalledWith("msg", "info");
    });

    it("should alert", () => {
      const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
      adapters.syncNotifier.alert("msg");
      expect(alertSpy).toHaveBeenCalledWith("msg");
      alertSpy.mockRestore();
    });
  });

  describe("assetIOAdapter", () => {
    it("should wrap OPFS calls", async () => {
      const mockDir = {} as any;
      await (adapters.assetIOAdapter.writeOpfsFile as any)(
        ["p"],
        "c",
        mockDir,
        "v1",
      );
      expect(opfs.writeOpfsFile).toHaveBeenCalled();

      await (adapters.assetIOAdapter.readOpfsBlob as any)(["p"], mockDir, "v1");
      expect(opfs.readOpfsBlob).toHaveBeenCalled();

      await (adapters.assetIOAdapter.getDirectoryHandle as any)(mockDir, [
        "path",
      ]);
      expect(opfs.getDirHandle).toHaveBeenCalled();

      adapters.assetIOAdapter.isNotFoundError(new Error());
      expect(opfs.isNotFoundError).toHaveBeenCalled();
    });
  });

  describe("imageProcessor", () => {
    it("should convert to WebP", async () => {
      await adapters.imageProcessor.convertToWebP({} as any);
      expect(imageProcessing.convertToWebP).toHaveBeenCalled();
    });

    it("should generate thumbnail", async () => {
      await adapters.imageProcessor.generateThumbnail({} as any, 100);
      expect(imageProcessing.generateThumbnail).toHaveBeenCalled();
    });

    it("getImageDimensions delegates", async () => {
      await adapters.imageProcessor.getImageDimensions?.({} as any);
      expect(imageProcessing.getImageDimensions).toHaveBeenCalled();
    });
  });

  describe("createSyncEngine", () => {
    it("should create sync engine", async () => {
      vi.mocked(getDB).mockResolvedValue({} as any);
      const engine = await adapters.createSyncEngine();
      expect(LocalSyncService).toHaveBeenCalled();
      expect(SyncRegistry).toHaveBeenCalled();
      expect(engine).toBeInstanceOf(LocalSyncService);
    });
  });
});
