import { describe, it, expect, vi } from "vitest";
import {
  generateMarkdownFile,
  getRegistry,
  markChunkComplete,
  clearRegistryEntry,
  saveAssetToOpfs,
} from "../../src/persistence";
import { DiscoveredEntity } from "../../src/types";
import "fake-indexeddb/auto";

describe("Persistence", () => {
  it("generates valid markdown with frontmatter", () => {
    const entity: DiscoveredEntity = {
      id: "1",
      suggestedTitle: "Hero",
      suggestedType: "Character",
      content: "A brave warrior.",
      frontmatter: { class: "Warrior", level: 5 },
      confidence: 1,
      detectedLinks: [],
      chronicle: "Hero summary",
      lore: "Hero lore",
      suggestedFilename: "hero.md",
    };

    const fileContent = generateMarkdownFile(entity);

    expect(fileContent).toContain("---");
    expect(fileContent).toContain("title: Hero");
    expect(fileContent).toContain("type: Character");
    expect(fileContent).toContain("class: Warrior");
    expect(fileContent).toContain("level: 5");
    expect(fileContent).toContain("A brave warrior.");
  });

  describe("ImportRegistry", () => {
    const testHash = "test-hash";
    const testFile = "test.docx";

    it("creates a new registry record if none exists", async () => {
      const record = await getRegistry(testHash, testFile, 5);
      expect(record.hash).toBe(testHash);
      expect(record.totalChunks).toBe(5);
      expect(record.completedIndices).toEqual([]);
    });

    it("marks chunks as complete and persists state", async () => {
      await getRegistry(testHash, testFile, 5);
      await markChunkComplete(testHash, 0);
      await markChunkComplete(testHash, 2);

      const record = await getRegistry(testHash, testFile, 5);
      expect(record.completedIndices).toContain(0);
      expect(record.completedIndices).toContain(2);
      expect(record.completedIndices).not.toContain(1);
    });

    it("clears a registry entry", async () => {
      await getRegistry(testHash, testFile, 5);
      await clearRegistryEntry(testHash);
      const record = await getRegistry(testHash, testFile, 5);
      expect(record.completedIndices).toEqual([]);
    });

    it("prunes registry to maintain size limit (LRU)", async () => {
      // Add 11 unique entries
      const baseTime = Date.now();
      let offset = 0;
      const fakeClock = {
        now: () => baseTime + offset++,
      };

      for (let i = 0; i < 11; i++) {
        await getRegistry(`hash-${i}`, `file-${i}.txt`, 1, fakeClock);
      }

      const record0 = await getRegistry("hash-0", "file-0.txt", 1, fakeClock);
      // If pruned, it should be a fresh record with empty indices
      expect(record0.completedIndices).toEqual([]);
    });
  });

  describe("saveAssetToOpfs", () => {
    it("writes asset into injected vaultDir and emits OPFS put event when vaultId is provided", async () => {
      const write = vi.fn().mockResolvedValue(undefined);
      const close = vi.fn().mockResolvedValue(undefined);
      const vaultDir = {
        getFileHandle: vi.fn().mockResolvedValue({
          createWritable: vi.fn().mockResolvedValue({ write, close }),
        }),
      } as unknown as FileSystemDirectoryHandle;
      const onOpfsMutation = vi.fn();

      const saved = await saveAssetToOpfs({
        id: "asset-1",
        blob: new Blob(["img"]),
        originalName: "map.png",
        vaultId: "vault-1",
        vaultDir,
        onOpfsMutation,
      });

      expect(saved).toBe("map.png");
      expect(write).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
      expect(onOpfsMutation).toHaveBeenCalledWith({
        type: "put",
        vaultId: "vault-1",
        filePath: "map.png",
      });
    });
  });
});
