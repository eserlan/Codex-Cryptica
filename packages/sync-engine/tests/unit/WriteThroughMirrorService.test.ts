import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDB, type IDBPDatabase } from "idb";
import "fake-indexeddb/auto";
import { SyncRegistry } from "../../src/SyncRegistry";
import { hashBlob } from "../../src/hash";
import {
  DEFAULT_MIRROR_DEBOUNCE_MS,
  MAX_AUTO_ERROR_ATTEMPTS,
  WriteThroughMirrorService,
  isMirrorExcludedPath,
  type MirrorConfigStore,
  type MirrorOpfsReader,
} from "../../src/WriteThroughMirrorService";
import {
  FsaMirrorTarget,
  MirrorPermissionError,
  MirrorRootDisconnectedError,
  type MirrorTargetFs,
  type MirrorTargetStat,
} from "../../src/FsaMirrorTarget";

function createTestDb() {
  const dbName = `test-mirror-db-${Math.random()}`;
  return openDB(dbName, 1, {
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
}

interface DiskEntry {
  bytes: Uint8Array;
  lastModified: number;
}

class MemoryMirrorTargetFs implements MirrorTargetFs {
  permission: PermissionState | "missing" = "granted";
  files = new Map<string, DiskEntry>();
  failWritePaths = new Map<string, Error>();
  failStatPaths = new Map<string, Error>();
  throwOnRootDisconnect = false;
  writeCount = 0;
  deleteCount = 0;
  onWrite?: (
    vaultId: string,
    filePath: string,
    blob: Blob,
  ) => Promise<void> | void;

  private key(vaultId: string, filePath: string) {
    return `${vaultId}::${filePath}`;
  }

  seedFile(
    vaultId: string,
    filePath: string,
    content: string,
    lastModified = 1000,
  ) {
    const bytes = new TextEncoder().encode(content);
    this.files.set(this.key(vaultId, filePath), { bytes, lastModified });
  }

  readText(vaultId: string, filePath: string): string | undefined {
    const entry = this.files.get(this.key(vaultId, filePath));
    return entry ? new TextDecoder().decode(entry.bytes) : undefined;
  }

  async checkPermission(
    _vaultId: string,
  ): Promise<PermissionState | "missing"> {
    return this.permission;
  }

  async statFile(vaultId: string, filePath: string): Promise<MirrorTargetStat> {
    if (this.throwOnRootDisconnect) throw new MirrorRootDisconnectedError();
    if (this.permission === "prompt" || this.permission === "denied") {
      throw new MirrorPermissionError();
    }
    if (this.permission === "missing") {
      throw new MirrorRootDisconnectedError();
    }
    const injectedErr = this.failStatPaths.get(filePath);
    if (injectedErr) throw injectedErr;

    const entry = this.files.get(this.key(vaultId, filePath));
    if (!entry) return { exists: false };

    const file = new File(
      [entry.bytes],
      filePath.split("/").pop() ?? filePath,
      {
        lastModified: entry.lastModified,
      },
    );
    return {
      exists: true,
      file,
      size: entry.bytes.byteLength,
      lastModified: entry.lastModified,
    };
  }

  async writeFile(
    vaultId: string,
    filePath: string,
    blob: Blob,
  ): Promise<{ size: number; lastModified: number }> {
    if (this.throwOnRootDisconnect) throw new MirrorRootDisconnectedError();
    if (this.permission === "prompt" || this.permission === "denied") {
      throw new MirrorPermissionError();
    }
    const injectedErr = this.failWritePaths.get(filePath);
    if (injectedErr) throw injectedErr;

    await this.onWrite?.(vaultId, filePath, blob);

    this.writeCount++;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const lastModified = 5000 + this.writeCount * 10;
    this.files.set(this.key(vaultId, filePath), { bytes, lastModified });
    return { size: bytes.byteLength, lastModified };
  }

  async deleteFile(vaultId: string, filePath: string): Promise<void> {
    if (this.throwOnRootDisconnect) throw new MirrorRootDisconnectedError();
    if (this.permission === "prompt" || this.permission === "denied") {
      throw new MirrorPermissionError();
    }
    this.deleteCount++;
    this.files.delete(this.key(vaultId, filePath));
  }
}

class MemoryOpfsReader implements MirrorOpfsReader {
  files = new Map<string, { content: string; lastModified: number }>();

  seed(
    vaultId: string,
    filePath: string,
    content: string,
    lastModified = 2000,
  ) {
    this.files.set(`${vaultId}::${filePath}`, { content, lastModified });
  }

  remove(vaultId: string, filePath: string) {
    this.files.delete(`${vaultId}::${filePath}`);
  }

  async readFile(
    vaultId: string,
    filePath: string,
  ): Promise<{ blob: Blob; size: number; lastModified: number } | null> {
    const entry = this.files.get(`${vaultId}::${filePath}`);
    if (!entry) return null;
    const blob = new Blob([entry.content], { type: "text/markdown" });
    return { blob, size: blob.size, lastModified: entry.lastModified };
  }
}

describe("isMirrorExcludedPath", () => {
  it("excludes conflict files, snapshots, .cache, and invalid/traversal paths", () => {
    expect(isMirrorExcludedPath("hero.conflict-2026.md")).toBe(true);
    expect(isMirrorExcludedPath("snapshots/pre-v2/hero.md")).toBe(true);
    expect(isMirrorExcludedPath(".cache/thumbnails/img.webp")).toBe(true);
    expect(isMirrorExcludedPath("../escape.md")).toBe(true);
    expect(isMirrorExcludedPath("./")).toBe(true);
    expect(isMirrorExcludedPath("")).toBe(true);

    expect(isMirrorExcludedPath("./characters/hero.md")).toBe(false);
    expect(isMirrorExcludedPath("images/portrait.png")).toBe(false);
    expect(isMirrorExcludedPath(".codex/maps.json")).toBe(false);
  });
});

describe("FsaMirrorTarget", () => {
  it("throws MirrorPermissionError instead of NotFoundError when permission is revoked", async () => {
    const mockHandle = {
      queryPermission: vi.fn(async () => "prompt" as PermissionState),
    } as unknown as FileSystemDirectoryHandle;

    const target = new FsaMirrorTarget(async () => mockHandle);
    expect(await target.checkPermission("v1")).toBe("prompt");
    await expect(target.statFile("v1", "hero.md")).rejects.toBeInstanceOf(
      MirrorPermissionError,
    );
    await expect(
      target.writeFile("v1", "hero.md", new Blob(["x"])),
    ).rejects.toBeInstanceOf(MirrorPermissionError);
    await expect(target.deleteFile("v1", "hero.md")).rejects.toBeInstanceOf(
      MirrorPermissionError,
    );
  });

  it("throws MirrorRootDisconnectedError when root handle probe fails", async () => {
    const disconnectedHandle = {
      queryPermission: vi.fn(async () => "granted" as PermissionState),
      [Symbol.asyncIterator]() {
        return {
          async next() {
            const err = new Error("gone");
            err.name = "NotFoundError";
            throw err;
          },
        };
      },
    } as unknown as FileSystemDirectoryHandle;

    const target = new FsaMirrorTarget(async () => disconnectedHandle);
    await expect(target.statFile("v1", "hero.md")).rejects.toBeInstanceOf(
      MirrorRootDisconnectedError,
    );
  });
});

describe("WriteThroughMirrorService", () => {
  let db: IDBPDatabase;
  let registry: SyncRegistry;
  let opfsReader: MemoryOpfsReader;
  let targetFs: MemoryMirrorTargetFs;
  let enabledVaults: Set<string>;
  let baselineVaults: Set<string>;
  let configStore: MirrorConfigStore;
  let now: number;
  let uuidCounter: number;
  let onMirrorSynced: ReturnType<typeof vi.fn>;
  let onStatusChanged: ReturnType<typeof vi.fn>;
  let service: WriteThroughMirrorService;

  beforeEach(async () => {
    db = await createTestDb();
    registry = new SyncRegistry(db);
    opfsReader = new MemoryOpfsReader();
    targetFs = new MemoryMirrorTargetFs();
    enabledVaults = new Set(["v1"]);
    baselineVaults = new Set(["v1"]);
    configStore = {
      isAutoMirrorEnabled: async (v) => enabledVaults.has(v),
      hasVerifiedBaseline: async (v) => baselineVaults.has(v),
    };
    now = 10_000;
    uuidCounter = 0;
    onMirrorSynced = vi.fn();
    onStatusChanged = vi.fn();

    service = new WriteThroughMirrorService({
      registry,
      opfsReader,
      targetFs,
      configStore,
      clock: { now: () => ++now },
      idGenerator: { uuid: () => `ver-${++uuidCounter}` },
      debounceMs: 25,
      onMirrorSynced,
      onStatusChanged,
    });
  });

  afterEach(() => {
    service.dispose();
    db.close();
    vi.restoreAllMocks();
  });

  it("exposes expected default constants", () => {
    expect(DEFAULT_MIRROR_DEBOUNCE_MS).toBe(800);
    expect(MAX_AUTO_ERROR_ATTEMPTS).toBe(3);
  });

  it("Row 1: overwrites existing disk file when metadata matches SyncRegistry baseline", async () => {
    const oldContent = "old hero";
    const newContent = "updated hero";
    const oldHash = await hashBlob(new Blob([oldContent]));

    opfsReader.seed("v1", "hero.md", newContent);
    targetFs.seedFile("v1", "hero.md", oldContent, 1000);
    await registry.putEntry({
      vaultId: "v1",
      filePath: "hero.md",
      lastSyncedFsModified: 1500, // within +-1000ms window
      lastSyncedFsSize: new Blob([oldContent]).size,
      lastSyncedOpfsHash: oldHash,
      status: "SYNCED",
    });

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("up_to_date");
    expect(summary.written).toBe(1);
    expect(targetFs.readText("v1", "hero.md")).toBe(newContent);
    expect(await registry.getMirrorPending("v1", "hero.md")).toBeUndefined();

    const updatedReg = await registry.getEntry("v1", "hero.md");
    expect(updatedReg?.status).toBe("SYNCED");
    expect(updatedReg?.lastSyncedOpfsHash).toBe(
      await hashBlob(new Blob([newContent])),
    );
    expect(onMirrorSynced).toHaveBeenCalledTimes(1);
  });

  it("Row 1 (SHA-256 fallback): overwrites when mtime jitter exceeds 1000ms but disk hash matches baseline", async () => {
    const oldContent = "same bytes";
    const newContent = "newer bytes";
    const oldHash = await hashBlob(new Blob([oldContent]));

    opfsReader.seed("v1", "hero.md", newContent);
    targetFs.seedFile("v1", "hero.md", oldContent, 9000); // > 1000ms from 1000
    await registry.putEntry({
      vaultId: "v1",
      filePath: "hero.md",
      lastSyncedFsModified: 1000,
      lastSyncedFsSize: new Blob([oldContent]).size,
      lastSyncedOpfsHash: oldHash,
      status: "SYNCED",
    });

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });
    const summary = await service.drainVault("v1");

    expect(summary.written).toBe(1);
    expect(targetFs.readText("v1", "hero.md")).toBe(newContent);
  });

  it("Row 2 (crash recovery): adopts disk file into SyncRegistry without rewriting when disk already holds opfsHash", async () => {
    const oldContent = "before crash";
    const newContent = "after disk write";
    const oldHash = await hashBlob(new Blob([oldContent]));
    const newHash = await hashBlob(new Blob([newContent]));

    opfsReader.seed("v1", "hero.md", newContent);
    targetFs.seedFile("v1", "hero.md", newContent, 9000);
    await registry.putEntry({
      vaultId: "v1",
      filePath: "hero.md",
      lastSyncedFsModified: 1000,
      lastSyncedFsSize: new Blob([oldContent]).size,
      lastSyncedOpfsHash: oldHash,
      status: "SYNCED",
    });

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("up_to_date");
    expect(summary.written).toBe(0);
    expect(summary.skipped).toBe(1);
    expect(targetFs.writeCount).toBe(0);
    expect(await registry.getMirrorPending("v1", "hero.md")).toBeUndefined();

    const reg = await registry.getEntry("v1", "hero.md");
    expect(reg?.status).toBe("SYNCED");
    expect(reg?.lastSyncedOpfsHash).toBe(newHash);
    expect(reg?.lastSyncedFsModified).toBe(9000);
  });

  it("Row 3: suspends as external_edit conflict without overwriting when disk changed externally", async () => {
    const baseContent = "base";
    const opfsContent = "codex edit";
    const diskContent = "obsidian edit";
    const baseHash = await hashBlob(new Blob([baseContent]));

    opfsReader.seed("v1", "hero.md", opfsContent);
    targetFs.seedFile("v1", "hero.md", diskContent, 2000);
    await registry.putEntry({
      vaultId: "v1",
      filePath: "hero.md",
      lastSyncedFsModified: 1000,
      lastSyncedFsSize: new Blob([baseContent]).size,
      lastSyncedOpfsHash: baseHash,
      status: "SYNCED",
    });

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("conflict_or_error");
    expect(summary.conflicts).toBe(1);
    expect(targetFs.writeCount).toBe(0);
    expect(targetFs.readText("v1", "hero.md")).toBe(diskContent);

    const pending = await registry.getMirrorPending("v1", "hero.md");
    expect(pending?.status).toBe("conflict");
    expect(pending?.conflictReason).toBe("external_edit");

    const reg = await registry.getEntry("v1", "hero.md");
    expect(reg?.status).toBe("CONFLICT");
    expect(reg?.lastSyncedOpfsHash).toBe(baseHash);
    expect(onMirrorSynced).not.toHaveBeenCalled();
  });

  it("Row 4: suspends as external_delete conflict without resurrecting externally deleted file", async () => {
    const baseHash = await hashBlob(new Blob(["base"]));
    opfsReader.seed("v1", "hero.md", "edited in codex");
    await registry.putEntry({
      vaultId: "v1",
      filePath: "hero.md",
      lastSyncedFsModified: 1000,
      lastSyncedFsSize: 4,
      lastSyncedOpfsHash: baseHash,
      status: "SYNCED",
    });

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("conflict_or_error");
    expect(summary.conflicts).toBe(1);
    expect(targetFs.writeCount).toBe(0);
    expect(targetFs.readText("v1", "hero.md")).toBeUndefined();

    const pending = await registry.getMirrorPending("v1", "hero.md");
    expect(pending?.status).toBe("conflict");
    expect(pending?.conflictReason).toBe("external_delete");
    expect((await registry.getEntry("v1", "hero.md"))?.status).toBe("CONFLICT");
  });

  it("Row 5: creates new file on disk and inserts SyncRegistry entry when baseline and disk are absent", async () => {
    opfsReader.seed("v1", "locations/tavern.md", "A warm inn");
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "locations/tavern.md",
    });

    const summary = await service.drainVault("v1");
    expect(summary.status).toBe("up_to_date");
    expect(summary.written).toBe(1);
    expect(targetFs.readText("v1", "locations/tavern.md")).toBe("A warm inn");
    expect((await registry.getEntry("v1", "locations/tavern.md"))?.status).toBe(
      "SYNCED",
    );
    expect(
      await registry.getMirrorPending("v1", "locations/tavern.md"),
    ).toBeUndefined();
  });

  it("Row 6: handles absent baseline with existing disk file (matches identical bytes, conflicts differing bytes)", async () => {
    opfsReader.seed("v1", "same.md", "identical");
    targetFs.seedFile("v1", "same.md", "identical", 3000);

    opfsReader.seed("v1", "diff.md", "codex version");
    targetFs.seedFile("v1", "diff.md", "external version", 3000);

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "same.md",
    });
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "diff.md",
    });

    const summary = await service.drainVault("v1");
    expect(summary.status).toBe("conflict_or_error");
    expect(summary.written).toBe(0);
    expect(summary.skipped).toBe(1);
    expect(summary.conflicts).toBe(1);
    expect(targetFs.writeCount).toBe(0);

    expect((await registry.getEntry("v1", "same.md"))?.status).toBe("SYNCED");
    expect(await registry.getMirrorPending("v1", "same.md")).toBeUndefined();

    expect(await registry.getEntry("v1", "diff.md")).toBeUndefined();
    const diffPending = await registry.getMirrorPending("v1", "diff.md");
    expect(diffPending?.status).toBe("conflict");
    expect(diffPending?.conflictReason).toBe("external_create");
    expect(targetFs.readText("v1", "diff.md")).toBe("external version");
  });

  it("Row 7: clears stale put when OPFS file no longer exists", async () => {
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "ephemeral.md",
    });
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("up_to_date");
    expect(summary.skipped).toBe(1);
    expect(targetFs.writeCount).toBe(0);
    expect(
      await registry.getMirrorPending("v1", "ephemeral.md"),
    ).toBeUndefined();
  });

  it("Row 8: never deletes protected images/ or .cache/ paths", async () => {
    targetFs.seedFile("v1", "images/hero.webp", "img-bytes", 1000);
    await registry.putEntry({
      vaultId: "v1",
      filePath: "images/hero.webp",
      lastSyncedFsModified: 1000,
      lastSyncedFsSize: 9,
      lastSyncedOpfsHash: await hashBlob(new Blob(["img-bytes"])),
      status: "SYNCED",
    });

    await service.enqueueMutation({
      type: "delete",
      vaultId: "v1",
      filePath: "images/hero.webp",
    });
    // Also test .cache/ delete processed directly
    await registry.putMirrorPending({
      vaultId: "v1",
      filePath: ".cache/thumb.webp",
      op: "delete",
      status: "pending",
      version: "v-cache",
      enqueuedAt: 10,
      updatedAt: 10,
      attempts: 0,
    });
    targetFs.seedFile("v1", ".cache/thumb.webp", "thumb", 1000);

    const summary = await service.drainVault("v1");
    expect(summary.status).toBe("up_to_date");
    expect(summary.deleted).toBe(0);
    expect(summary.skipped).toBe(2);
    expect(targetFs.deleteCount).toBe(0);
    expect(targetFs.readText("v1", "images/hero.webp")).toBe("img-bytes");
    expect(targetFs.readText("v1", ".cache/thumb.webp")).toBe("thumb");
    expect(await registry.getEntry("v1", "images/hero.webp")).toBeDefined();
  });

  it("Row 9: deletes file on disk when delete matches baseline (including SHA-256 fallback)", async () => {
    const content = "delete me";
    const hash = await hashBlob(new Blob([content]));
    targetFs.seedFile("v1", "old.md", content, 9000);
    await registry.putEntry({
      vaultId: "v1",
      filePath: "old.md",
      lastSyncedFsModified: 1000, // forces SHA-256 fallback
      lastSyncedFsSize: new Blob([content]).size,
      lastSyncedOpfsHash: hash,
      status: "SYNCED",
    });

    await service.enqueueMutation({
      type: "delete",
      vaultId: "v1",
      filePath: "old.md",
    });
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("up_to_date");
    expect(summary.deleted).toBe(1);
    expect(targetFs.readText("v1", "old.md")).toBeUndefined();
    expect(await registry.getEntry("v1", "old.md")).toBeUndefined();
    expect(await registry.getMirrorPending("v1", "old.md")).toBeUndefined();
  });

  it("Row 10 & Row 11: refuses to delete externally edited or untracked disk files", async () => {
    targetFs.seedFile("v1", "edited.md", "external edit", 2000);
    await registry.putEntry({
      vaultId: "v1",
      filePath: "edited.md",
      lastSyncedFsModified: 1000,
      lastSyncedFsSize: 4,
      lastSyncedOpfsHash: await hashBlob(new Blob(["orig"])),
      status: "SYNCED",
    });

    targetFs.seedFile("v1", "untracked.md", "someone wrote this", 2000);

    await service.enqueueMutation({
      type: "delete",
      vaultId: "v1",
      filePath: "edited.md",
    });
    await service.enqueueMutation({
      type: "delete",
      vaultId: "v1",
      filePath: "untracked.md",
    });

    const summary = await service.drainVault("v1");
    expect(summary.status).toBe("conflict_or_error");
    expect(summary.conflicts).toBe(2);
    expect(targetFs.deleteCount).toBe(0);
    expect(targetFs.readText("v1", "edited.md")).toBe("external edit");
    expect(targetFs.readText("v1", "untracked.md")).toBe("someone wrote this");

    expect(
      (await registry.getMirrorPending("v1", "edited.md"))?.conflictReason,
    ).toBe("external_edit");
    expect((await registry.getEntry("v1", "edited.md"))?.status).toBe(
      "CONFLICT",
    );
    expect(
      (await registry.getMirrorPending("v1", "untracked.md"))?.conflictReason,
    ).toBe("external_create");
    expect(await registry.getEntry("v1", "untracked.md")).toBeUndefined();
  });

  it("Row 12: cleans up registry and pending row when deleted file is already missing on disk", async () => {
    await registry.putEntry({
      vaultId: "v1",
      filePath: "already-gone.md",
      lastSyncedFsModified: 1000,
      lastSyncedFsSize: 5,
      lastSyncedOpfsHash: "abc",
      status: "SYNCED",
    });

    await service.enqueueMutation({
      type: "delete",
      vaultId: "v1",
      filePath: "already-gone.md",
    });
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("up_to_date");
    expect(summary.skipped).toBe(1);
    expect(await registry.getEntry("v1", "already-gone.md")).toBeUndefined();
    expect(
      await registry.getMirrorPending("v1", "already-gone.md"),
    ).toBeUndefined();
  });

  it("skips excluded paths (.conflict-, snapshots/, .cache/ puts) and coalesces burst writes", async () => {
    opfsReader.seed("v1", "hero.md", "v3");
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.conflict-1.md",
    });
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "snapshots/s1/hero.md",
    });
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: ".cache/img.webp",
    });

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });

    // Wait for debounce timer to trigger automatically
    await new Promise((r) => setTimeout(r, 80));

    expect(targetFs.writeCount).toBe(1);
    expect(targetFs.readText("v1", "hero.md")).toBe("v3");
    expect(await registry.getMirrorPendingByVault("v1")).toHaveLength(0);
  });

  it("retains mid-flight edit when version changes while disk write is in progress", async () => {
    opfsReader.seed("v1", "hero.md", "version-1");
    let triggered = false;
    targetFs.onWrite = async () => {
      if (triggered) return;
      triggered = true;
      opfsReader.seed("v1", "hero.md", "version-2");
      await service.enqueueMutation({
        type: "put",
        vaultId: "v1",
        filePath: "hero.md",
      });
    };

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "hero.md",
    });
    const first = await service.drainVault("v1");
    expect(first.written).toBe(1);

    const remaining = await registry.getMirrorPending("v1", "hero.md");
    expect(remaining?.status).toBe("pending");
    expect(targetFs.readText("v1", "hero.md")).toBe("version-1");

    const second = await service.drainVault("v1");
    expect(second.written).toBe(1);
    expect(targetFs.readText("v1", "hero.md")).toBe("version-2");
    expect(await registry.getMirrorPending("v1", "hero.md")).toBeUndefined();
  });

  it("aborts batch immediately on MirrorPermissionError without deleting pending rows", async () => {
    opfsReader.seed("v1", "a.md", "a");
    opfsReader.seed("v1", "b.md", "b");
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "a.md",
    });
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "b.md",
    });

    targetFs.permission = "prompt";
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("permission_required");
    expect(summary.remainingPending).toBe(2);
    expect(await registry.getMirrorPendingByVault("v1")).toHaveLength(2);
  });

  it("aborts batch immediately on MirrorRootDisconnectedError without clearing pending rows", async () => {
    opfsReader.seed("v1", "a.md", "a");
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "a.md",
    });

    targetFs.throwOnRootDisconnect = true;
    const summary = await service.drainVault("v1");

    expect(summary.status).toBe("conflict_or_error");
    expect(summary.remainingPending).toBe(1);
    expect((await registry.getMirrorPending("v1", "a.md"))?.status).toBe(
      "pending",
    );
  });

  it("isolates single-file disk errors, caps auto retries at MAX_AUTO_ERROR_ATTEMPTS, and allows explicit retry", async () => {
    opfsReader.seed("v1", "bad.md", "bad");
    opfsReader.seed("v1", "good.md", "good");
    targetFs.failWritePaths.set(
      "bad.md",
      new Error("NoModificationAllowedError"),
    );

    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "bad.md",
    });
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "good.md",
    });

    const s1 = await service.drainVault("v1", { includeErrors: false });
    expect(s1.status).toBe("conflict_or_error");
    expect(s1.errors).toBe(1);
    expect(s1.written).toBe(1);
    expect(targetFs.readText("v1", "good.md")).toBe("good");

    let badRow = await registry.getMirrorPending("v1", "bad.md");
    expect(badRow?.status).toBe("error");
    expect(badRow?.attempts).toBe(1);
    expect(badRow?.lastError).toContain("NoModificationAllowedError");

    // Exhaust automatic attempts up to MAX_AUTO_ERROR_ATTEMPTS (3)
    await service.drainVault("v1", { includeErrors: false });
    await service.drainVault("v1", { includeErrors: false });
    badRow = await registry.getMirrorPending("v1", "bad.md");
    expect(badRow?.attempts).toBe(3);

    // 4th automatic drain should skip bad.md
    const writesBefore = targetFs.writeCount;
    const s4 = await service.drainVault("v1", { includeErrors: false });
    expect(s4.processed).toBe(0);
    expect(targetFs.writeCount).toBe(writesBefore);

    // Fix disk error and run explicit retry (includeErrors: true)
    targetFs.failWritePaths.delete("bad.md");
    const s5 = await service.drainVault("v1", { includeErrors: true });
    expect(s5.status).toBe("up_to_date");
    expect(s5.written).toBe(1);
    expect(targetFs.readText("v1", "bad.md")).toBe("bad");
  });

  it("respects AbortSignal mid-batch and keeps unstarted files pending", async () => {
    opfsReader.seed("v1", "a.md", "a");
    opfsReader.seed("v1", "b.md", "b");
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "a.md",
    });
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "b.md",
    });

    const controller = new AbortController();
    targetFs.onWrite = async () => {
      controller.abort();
    };

    const summary = await service.drainVault("v1", {
      signal: controller.signal,
    });
    expect(summary.status).toBe("aborted");
    expect(summary.written).toBe(1);
    expect(summary.remainingPending).toBe(1);
    expect(await registry.getMirrorPending("v1", "b.md")).toBeDefined();
  });

  it("never rejects enqueueMutation when IDB fails or autoMirror is disabled", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    enabledVaults.clear();
    await service.enqueueMutation({
      type: "put",
      vaultId: "v1",
      filePath: "a.md",
    });
    expect(await registry.getMirrorPending("v1", "a.md")).toBeUndefined();

    enabledVaults.add("v1");
    vi.spyOn(registry, "putMirrorPending").mockRejectedValueOnce(
      new Error("IDB quota exceeded"),
    );
    await expect(
      service.enqueueMutation({ type: "put", vaultId: "v1", filePath: "a.md" }),
    ).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
  });
});
