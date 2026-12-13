import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openDB, type IDBPDatabase } from "idb";
import "fake-indexeddb/auto";
import { SyncRegistry } from "./SyncRegistry";

describe("SyncRegistry", () => {
  let db: IDBPDatabase;
  let registry: SyncRegistry;
  let dbName: string;

  beforeEach(async () => {
    dbName = `test-sync-db-${Math.random()}`;
    db = await openDB(dbName, 1, {
      upgrade(db) {
        const syncStore = db.createObjectStore("sync_registry", {
          keyPath: ["vaultId", "filePath"],
        });
        syncStore.createIndex("by-vault", "vaultId");
        syncStore.createIndex("by-remote-id", "remoteId");

        const opfsStore = db.createObjectStore("opfs_file_state", {
          keyPath: ["vaultId", "filePath"],
        });
        opfsStore.createIndex("by-vault", "vaultId");

        db.createObjectStore("cloud_sync_metadata", {
          keyPath: "vaultId",
        });

        const mirrorPendingStore = db.createObjectStore("mirror_pending", {
          keyPath: ["vaultId", "filePath"],
        });
        mirrorPendingStore.createIndex("by-vault", "vaultId");
      },
    });

    registry = new SyncRegistry(db);
  });

  afterEach(async () => {
    if (db) {
      db.close();
    }
  });

  describe("Sync Entries", () => {
    it("should put and get an entry", async () => {
      const entry = {
        vaultId: "v1",
        filePath: "test.md",
        status: "SYNCED" as const,
        lastSyncedFsModified: 100,
        lastSyncedFsSize: 10,
        lastSyncedOpfsHash: "hash1",
      };

      await registry.putEntry(entry);
      const result = await registry.getEntry("v1", "test.md");
      expect(result).toEqual(entry);
    });

    it("should return undefined for missing entry", async () => {
      const result = await registry.getEntry("v1", "missing.md");
      expect(result).toBeUndefined();
    });

    it("should delete an entry", async () => {
      const entry = {
        vaultId: "v1",
        filePath: "test.md",
        status: "SYNCED" as const,
      };
      await registry.putEntry(entry as any);
      await registry.deleteEntry("v1", "test.md");
      const result = await registry.getEntry("v1", "test.md");
      expect(result).toBeUndefined();
    });

    it("should get entries by vault", async () => {
      await registry.putEntry({
        vaultId: "v1",
        filePath: "f1",
        status: "SYNCED",
      } as any);
      await registry.putEntry({
        vaultId: "v1",
        filePath: "f2",
        status: "SYNCED",
      } as any);
      await registry.putEntry({
        vaultId: "v2",
        filePath: "f3",
        status: "SYNCED",
      } as any);

      const entries = await registry.getEntriesByVault("v1");
      expect(entries).toHaveLength(2);
      expect(entries.map((e) => e.filePath)).toContain("f1");
      expect(entries.map((e) => e.filePath)).toContain("f2");
    });

    it("should get entry by remote ID", async () => {
      const entry = {
        vaultId: "v1",
        filePath: "f1",
        remoteId: "remote-123",
        status: "SYNCED",
      } as any;
      await registry.putEntry(entry);
      const result = await registry.getEntryByRemoteId("remote-123");
      expect(result).toEqual(entry);
    });

    it("should clear vault", async () => {
      await registry.putEntry({
        vaultId: "v1",
        filePath: "f1",
        status: "SYNCED",
      } as any);
      await registry.putEntry({
        vaultId: "v1",
        filePath: "f2",
        status: "SYNCED",
      } as any);

      await registry.clearVault("v1");

      const entries = await registry.getEntriesByVault("v1");
      expect(entries).toHaveLength(0);
    });

    it("should handle clearVault for empty vault", async () => {
      await registry.clearVault("empty-vault");
      // Should not throw
    });
  });

  describe("OPFS State", () => {
    it("should manage OPFS state", async () => {
      const state = {
        vaultId: "v1",
        filePath: "f1",
        hash: "h1",
        size: 10,
        lastModified: 100,
      };
      await registry.putOpfsState(state);

      const result = await registry.getOpfsState("v1", "f1");
      expect(result).toEqual(state);

      await registry.deleteOpfsState("v1", "f1");
      expect(await registry.getOpfsState("v1", "f1")).toBeUndefined();
    });

    it("should put multiple states", async () => {
      const states = [
        {
          vaultId: "v1",
          filePath: "f1",
          hash: "h1",
          size: 10,
          lastModified: 100,
        },
        {
          vaultId: "v1",
          filePath: "f2",
          hash: "h2",
          size: 20,
          lastModified: 200,
        },
      ];
      await registry.putOpfsStates(states);

      const results = await registry.getOpfsStatesByVault("v1");
      expect(results).toHaveLength(2);
    });

    it("should handle putOpfsStates with empty array", async () => {
      await registry.putOpfsStates([]);
      // Should not throw
    });

    it("should clear OPFS states by vault", async () => {
      await registry.putOpfsState({ vaultId: "v1", filePath: "f1" } as any);
      await registry.clearOpfsStatesByVault("v1");
      expect(await registry.getOpfsStatesByVault("v1")).toHaveLength(0);
    });

    it("should handle clearOpfsStatesByVault for empty vault", async () => {
      await registry.clearOpfsStatesByVault("empty");
      // Should not throw
    });
  });

  describe("Cloud Metadata", () => {
    it("should manage cloud metadata", async () => {
      const meta = {
        vaultId: "v1",
        lastSyncTime: 100,
        remoteFolderId: "folder-1",
        lastSyncToken: "token-1",
      };
      await registry.putCloudMetadata(meta);
      expect(await registry.getCloudMetadata("v1")).toEqual(meta);
    });
  });

  describe("Mirror Pending Queue", () => {
    it("puts, gets, queries by vault, and deletes mirror pending entries", async () => {
      const entry1 = {
        vaultId: "v1",
        filePath: "characters/hero.md",
        op: "put" as const,
        status: "pending" as const,
        version: "ver-1",
        enqueuedAt: 100,
        updatedAt: 100,
        attempts: 0,
      };
      const entry2 = {
        vaultId: "v1",
        filePath: "characters/villain.md",
        op: "delete" as const,
        status: "conflict" as const,
        version: "ver-2",
        enqueuedAt: 110,
        updatedAt: 120,
        attempts: 1,
        conflictReason: "external_edit" as const,
      };
      const otherVault = {
        vaultId: "v2",
        filePath: "notes/other.md",
        op: "put" as const,
        status: "pending" as const,
        version: "ver-3",
        enqueuedAt: 130,
        updatedAt: 130,
        attempts: 0,
      };

      await registry.putMirrorPending(entry1);
      await registry.putMirrorPending(entry2);
      await registry.putMirrorPending(otherVault);

      expect(
        await registry.getMirrorPending("v1", "characters/hero.md"),
      ).toEqual(entry1);
      expect(
        await registry.getMirrorPending("v1", "missing.md"),
      ).toBeUndefined();

      const v1Entries = await registry.getMirrorPendingByVault("v1");
      expect(v1Entries).toHaveLength(2);
      expect(v1Entries.map((e) => e.filePath).sort()).toEqual([
        "characters/hero.md",
        "characters/villain.md",
      ]);

      await registry.deleteMirrorPending("v1", "characters/hero.md");
      expect(
        await registry.getMirrorPending("v1", "characters/hero.md"),
      ).toBeUndefined();

      await registry.clearMirrorPendingByVault("v1");
      expect(await registry.getMirrorPendingByVault("v1")).toHaveLength(0);
      expect(await registry.getMirrorPendingByVault("v2")).toHaveLength(1);
    });

    it("clears mirror pending entry only when expectedVersion matches", async () => {
      await registry.putMirrorPending({
        vaultId: "v1",
        filePath: "hero.md",
        op: "put",
        status: "pending",
        version: "v-new",
        enqueuedAt: 100,
        updatedAt: 200,
        attempts: 0,
      });

      const mismatched = await registry.deleteMirrorPendingIfVersion(
        "v1",
        "hero.md",
        "v-old",
      );
      expect(mismatched).toBe(false);
      expect(await registry.getMirrorPending("v1", "hero.md")).toBeDefined();

      const matched = await registry.deleteMirrorPendingIfVersion(
        "v1",
        "hero.md",
        "v-new",
      );
      expect(matched).toBe(true);
      expect(await registry.getMirrorPending("v1", "hero.md")).toBeUndefined();

      const missing = await registry.deleteMirrorPendingIfVersion(
        "v1",
        "hero.md",
        "v-new",
      );
      expect(missing).toBe(false);
    });
  });
});
