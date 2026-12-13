import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDB, type IDBPDatabase } from "idb";
import "fake-indexeddb/auto";
import { withVaultMirrorLock } from "@codex/runtime";
import {
  FsaMirrorTarget,
  LocalSyncService,
  SyncRegistry,
  WriteThroughMirrorService,
  hashBlob,
  type MirrorConfigStore,
  type MirrorOpfsReader,
} from "../../src/index";

function createNotFoundError(msg: string): Error {
  const err = new Error(msg);
  err.name = "NotFoundError";
  return err;
}

class FakeFileHandle {
  readonly kind = "file" as const;
  constructor(
    public readonly name: string,
    private node: { bytes: Uint8Array; lastModified: number },
    private readonly onWriteHook?: (name: string) => Promise<void> | void,
  ) {}

  async getFile(): Promise<File> {
    return new File([this.node.bytes], this.name, {
      lastModified: this.node.lastModified,
    });
  }

  async createWritable(_opts?: { keepExistingData?: boolean }) {
    let buffer = new Uint8Array(0);
    return {
      write: async (data: Blob | Uint8Array | string) => {
        if (typeof data === "string") {
          buffer = new TextEncoder().encode(data);
        } else if (data instanceof Uint8Array) {
          buffer = new Uint8Array(data);
        } else {
          buffer = new Uint8Array(await data.arrayBuffer());
        }
      },
      close: async () => {
        await this.onWriteHook?.(this.name);
        this.node.bytes = buffer;
        this.node.lastModified = Date.now() + 2000;
      },
      abort: async () => {},
    };
  }
}

class FakeDirectoryHandle {
  readonly kind = "directory" as const;
  permission: PermissionState = "granted";
  private readonly children = new Map<
    string,
    FakeDirectoryHandle | { bytes: Uint8Array; lastModified: number }
  >();
  onWriteHook?: (name: string) => Promise<void> | void;

  constructor(public readonly name: string) {}

  async queryPermission(_opts?: {
    mode?: "read" | "readwrite";
  }): Promise<PermissionState> {
    return this.permission;
  }

  async isSameEntry(other: unknown): Promise<boolean> {
    return other === this;
  }

  async getDirectoryHandle(
    name: string,
    opts?: { create?: boolean },
  ): Promise<FakeDirectoryHandle> {
    const existing = this.children.get(name);
    if (existing instanceof FakeDirectoryHandle) return existing;
    if (existing) throw new Error(`Path ${name} is a file`);
    if (!opts?.create) throw createNotFoundError(`Directory ${name} not found`);
    const created = new FakeDirectoryHandle(name);
    created.onWriteHook = this.onWriteHook;
    this.children.set(name, created);
    return created;
  }

  async getFileHandle(
    name: string,
    opts?: { create?: boolean },
  ): Promise<FakeFileHandle> {
    const existing = this.children.get(name);
    if (existing instanceof FakeDirectoryHandle) {
      throw new Error(`Path ${name} is a directory`);
    }
    if (existing) {
      return new FakeFileHandle(name, existing, this.onWriteHook);
    }
    if (!opts?.create) throw createNotFoundError(`File ${name} not found`);
    const node = { bytes: new Uint8Array(0), lastModified: Date.now() };
    this.children.set(name, node);
    return new FakeFileHandle(name, node, this.onWriteHook);
  }

  async removeEntry(name: string, _opts?: { recursive?: boolean }) {
    if (!this.children.has(name)) {
      throw createNotFoundError(`Entry ${name} not found`);
    }
    this.children.delete(name);
  }

  async *[Symbol.asyncIterator](): AsyncIterableIterator<
    [string, FakeDirectoryHandle | FakeFileHandle]
  > {
    for (const [name, value] of this.children.entries()) {
      if (value instanceof FakeDirectoryHandle) {
        yield [name, value];
      } else {
        yield [name, new FakeFileHandle(name, value, this.onWriteHook)];
      }
    }
  }

  private mtimeSeq = 1000;

  private async walkToParent(
    parts: string[],
    create: boolean,
  ): Promise<FakeDirectoryHandle> {
    if (parts.length === 0) return this;
    const [head, ...rest] = parts;
    const next = await this.getDirectoryHandle(head, { create });
    return next.walkToParent(rest, create);
  }

  // Test helpers
  async writeText(path: string, content: string, lastModified?: number) {
    const parts = path.split("/").filter(Boolean);
    const fileName = parts.pop()!;
    const dir = await this.walkToParent(parts, true);
    dir.children.set(fileName, {
      bytes: new TextEncoder().encode(content),
      lastModified: lastModified ?? ++this.mtimeSeq,
    });
  }

  async readText(path: string): Promise<string | null> {
    const parts = path.split("/").filter(Boolean);
    const fileName = parts.pop()!;
    try {
      const dir = await this.walkToParent(parts, false);
      const fh = await dir.getFileHandle(fileName, { create: false });
      return await (await fh.getFile()).text();
    } catch {
      return null;
    }
  }

  async deletePath(path: string) {
    const parts = path.split("/").filter(Boolean);
    const fileName = parts.pop()!;
    const dir = await this.walkToParent(parts, false);
    await dir.removeEntry(fileName);
  }
}

function openContractDb(dbName: string) {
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

      db.createObjectStore("cloud_sync_metadata", { keyPath: "vaultId" });

      const mirrorPending = db.createObjectStore("mirror_pending", {
        keyPath: ["vaultId", "filePath"],
      });
      mirrorPending.createIndex("by-vault", "vaultId");
    },
  });
}

function createOpfsReader(
  opfsByVault: Map<string, FakeDirectoryHandle>,
): MirrorOpfsReader {
  return {
    async readFile(vaultId, filePath) {
      const root = opfsByVault.get(vaultId);
      if (!root) return null;
      const parts = filePath.split("/").filter(Boolean);
      const fileName = parts.pop();
      if (!fileName) return null;
      try {
        let dir = root;
        for (const part of parts) {
          dir = await dir.getDirectoryHandle(part, { create: false });
        }
        const fh = await dir.getFileHandle(fileName, { create: false });
        const file = await fh.getFile();
        return { blob: file, size: file.size, lastModified: file.lastModified };
      } catch {
        return null;
      }
    },
  };
}

describe("Write-through folder mirror contract (IDB + FSA + SyncRegistry + LocalSyncService)", () => {
  let dbName: string;
  let db: IDBPDatabase;
  let registry: SyncRegistry;
  let opfsHandles: Map<string, FakeDirectoryHandle>;
  let fsaHandles: Map<string, FakeDirectoryHandle>;
  let enabledVaults: Set<string>;
  let verifiedVaults: Set<string>;
  let configStore: MirrorConfigStore;
  let targetFs: FsaMirrorTarget;
  let mirrorService: WriteThroughMirrorService;
  let localSync: LocalSyncService;

  beforeEach(async () => {
    dbName = `contract-mirror-${Math.random()}`;
    db = await openContractDb(dbName);
    registry = new SyncRegistry(db);
    opfsHandles = new Map([
      ["vault-a", new FakeDirectoryHandle("vault-a-opfs")],
      ["vault-b", new FakeDirectoryHandle("vault-b-opfs")],
    ]);
    fsaHandles = new Map([
      ["vault-a", new FakeDirectoryHandle("vault-a-fsa")],
      ["vault-b", new FakeDirectoryHandle("vault-b-fsa")],
    ]);
    enabledVaults = new Set(["vault-a"]);
    verifiedVaults = new Set(["vault-a"]);
    configStore = {
      isAutoMirrorEnabled: async (v) => enabledVaults.has(v),
      hasVerifiedBaseline: async (v) => verifiedVaults.has(v),
    };
    targetFs = new FsaMirrorTarget(
      async (v) =>
        (fsaHandles.get(v) as unknown as FileSystemDirectoryHandle) ?? null,
    );
    mirrorService = new WriteThroughMirrorService({
      registry,
      opfsReader: createOpfsReader(opfsHandles),
      targetFs,
      configStore,
      debounceMs: 20,
    });
    localSync = new LocalSyncService(registry);
  });

  afterEach(() => {
    mirrorService.dispose();
    db.close();
  });

  async function reconcilePush(vaultId: string) {
    const fsa = fsaHandles.get(
      vaultId,
    )! as unknown as FileSystemDirectoryHandle;
    const opfs = opfsHandles.get(
      vaultId,
    )! as unknown as FileSystemDirectoryHandle;
    const result = await withVaultMirrorLock(vaultId, () =>
      localSync.sync(vaultId, fsa, opfs, "push"),
    );
    verifiedVaults.add(vaultId);
    return result;
  }

  it("1. preserves mirror_pending on permission loss and drains after explicit re-grant", async () => {
    const opfsA = opfsHandles.get("vault-a")!;
    const fsaA = fsaHandles.get("vault-a")!;

    await opfsA.writeText("notes/town.md", "Initial town");
    await reconcilePush("vault-a");

    fsaA.permission = "prompt";
    await opfsA.writeText("notes/town.md", "Updated town");
    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-a",
      filePath: "notes/town.md",
    });

    const deniedSummary = await mirrorService.drainVault("vault-a");
    expect(deniedSummary.status).toBe("permission_required");
    expect(await fsaA.readText("notes/town.md")).toBe("Initial town");
    expect(
      (await registry.getMirrorPending("vault-a", "notes/town.md"))?.status,
    ).toBe("pending");

    // Re-grant permission explicitly and drain
    fsaA.permission = "granted";
    const grantedSummary = await mirrorService.drainVault("vault-a");
    expect(grantedSummary.status).toBe("up_to_date");
    expect(grantedSummary.written).toBe(1);
    expect(await fsaA.readText("notes/town.md")).toBe("Updated town");
    expect(
      await registry.getMirrorPending("vault-a", "notes/town.md"),
    ).toBeUndefined();
  });

  it("2. suspends put and delete as conflict when disk was edited externally", async () => {
    const opfsA = opfsHandles.get("vault-a")!;
    const fsaA = fsaHandles.get("vault-a")!;

    await opfsA.writeText("hero.md", "v1");
    await opfsA.writeText("sidekick.md", "v1");
    await reconcilePush("vault-a");

    // External app edits both files on disk
    await fsaA.writeText("hero.md", "external hero edit", 9999);
    await fsaA.writeText("sidekick.md", "external sidekick edit", 9999);

    // Codex updates hero.md and deletes sidekick.md
    await opfsA.writeText("hero.md", "codex hero edit");
    await opfsA.deletePath("sidekick.md");
    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-a",
      filePath: "hero.md",
    });
    await mirrorService.enqueueMutation({
      type: "delete",
      vaultId: "vault-a",
      filePath: "sidekick.md",
    });

    const summary = await mirrorService.drainVault("vault-a");
    expect(summary.status).toBe("conflict_or_error");
    expect(summary.conflicts).toBe(2);
    expect(await fsaA.readText("hero.md")).toBe("external hero edit");
    expect(await fsaA.readText("sidekick.md")).toBe("external sidekick edit");
    expect(
      (await registry.getMirrorPending("vault-a", "hero.md"))?.conflictReason,
    ).toBe("external_edit");
    expect(
      (await registry.getMirrorPending("vault-a", "sidekick.md"))
        ?.conflictReason,
    ).toBe("external_edit");
  });

  it("3. suspends put as conflict without resurrecting externally deleted file", async () => {
    const opfsA = opfsHandles.get("vault-a")!;
    const fsaA = fsaHandles.get("vault-a")!;

    await opfsA.writeText("quest.md", "Find the key");
    await reconcilePush("vault-a");

    await fsaA.deletePath("quest.md");
    await opfsA.writeText("quest.md", "Find the silver key");
    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-a",
      filePath: "quest.md",
    });

    const summary = await mirrorService.drainVault("vault-a");
    expect(summary.status).toBe("conflict_or_error");
    expect(summary.conflicts).toBe(1);
    expect(await fsaA.readText("quest.md")).toBeNull();
    expect(
      (await registry.getMirrorPending("vault-a", "quest.md"))?.conflictReason,
    ).toBe("external_delete");
  });

  it("4. handles external create: identical bytes adopt baseline cleanly, differing bytes suspend as conflict", async () => {
    const opfsA = opfsHandles.get("vault-a")!;
    const fsaA = fsaHandles.get("vault-a")!;

    await opfsA.writeText("same.md", "identical");
    await fsaA.writeText("same.md", "identical", 5000);

    await opfsA.writeText("diff.md", "codex copy");
    await fsaA.writeText("diff.md", "disk copy", 5000);

    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-a",
      filePath: "same.md",
    });
    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-a",
      filePath: "diff.md",
    });

    const summary = await mirrorService.drainVault("vault-a");
    expect(summary.status).toBe("conflict_or_error");
    expect(summary.skipped).toBe(1);
    expect(summary.conflicts).toBe(1);
    expect((await registry.getEntry("vault-a", "same.md"))?.status).toBe(
      "SYNCED",
    );
    expect(await fsaA.readText("diff.md")).toBe("disk copy");
    expect(
      (await registry.getMirrorPending("vault-a", "diff.md"))?.conflictReason,
    ).toBe("external_create");
  });

  it("5. drains persisted pending work after restart and recovers safely from post-disk-write crash", async () => {
    const opfsA = opfsHandles.get("vault-a")!;
    const fsaA = fsaHandles.get("vault-a")!;

    await opfsA.writeText("session.md", "Session 1");
    await reconcilePush("vault-a");

    // Simulate pending edit persisted before crash + another file written to disk right before crash
    await opfsA.writeText("session.md", "Session 2");
    await opfsA.writeText("crashed.md", "after crash bytes");
    await fsaA.writeText("crashed.md", "after crash bytes", 7777);

    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-a",
      filePath: "session.md",
    });
    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-a",
      filePath: "crashed.md",
    });

    // Close DB and reopen fresh instances simulating restart
    mirrorService.dispose();
    db.close();

    const reopenedDb = await openContractDb(dbName);
    try {
      const freshRegistry = new SyncRegistry(reopenedDb);
      const freshService = new WriteThroughMirrorService({
        registry: freshRegistry,
        opfsReader: createOpfsReader(opfsHandles),
        targetFs,
        configStore,
      });

      const summary = await freshService.drainVault("vault-a");
      expect(summary.status).toBe("up_to_date");
      expect(summary.written).toBe(1);
      expect(summary.skipped).toBe(1);
      expect(await fsaA.readText("session.md")).toBe("Session 2");
      expect(
        (await freshRegistry.getEntry("vault-a", "crashed.md"))?.status,
      ).toBe("SYNCED");
      expect(
        (await freshRegistry.getEntry("vault-a", "crashed.md"))
          ?.lastSyncedOpfsHash,
      ).toBe(await hashBlob(new Blob(["after crash bytes"])));
      freshService.dispose();
    } finally {
      reopenedDb.close();
    }
  });

  it("6. serializes concurrent manual sync and mirror drain via shared vault lock and preserves mid-sync edits", async () => {
    const opfsA = opfsHandles.get("vault-a")!;
    const fsaA = fsaHandles.get("vault-a")!;

    await opfsA.writeText("a.md", "v1");
    await reconcilePush("vault-a");

    // While manual push writes a.md, queue a mid-sync edit to b.md
    let injected = false;
    fsaA.onWriteHook = async (name) => {
      if (name === "a.md" && !injected) {
        injected = true;
        await opfsA.writeText("b.md", "mid-sync edit");
        await mirrorService.enqueueMutation({
          type: "put",
          vaultId: "vault-a",
          filePath: "b.md",
        });
      }
    };

    await opfsA.writeText("a.md", "v2");
    const syncPromise = reconcilePush("vault-a");
    const drainPromise = mirrorService.drainVault("vault-a");

    await Promise.all([syncPromise, drainPromise]);

    expect(await fsaA.readText("a.md")).toBe("v2");
    // Drain again if b.md arrived after drain started
    await mirrorService.drainVault("vault-a");
    expect(await fsaA.readText("b.md")).toBe("mid-sync edit");
  });

  it("7. isolates Vault A mirroring from Vault B", async () => {
    const opfsA = opfsHandles.get("vault-a")!;
    const opfsB = opfsHandles.get("vault-b")!;
    const fsaA = fsaHandles.get("vault-a")!;
    const fsaB = fsaHandles.get("vault-b")!;

    await opfsA.writeText("shared-name.md", "Vault A secret");
    await opfsB.writeText("shared-name.md", "Vault B secret");

    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-a",
      filePath: "shared-name.md",
    });
    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-b",
      filePath: "shared-name.md",
    });

    await mirrorService.drainVault("vault-a");

    expect(await fsaA.readText("shared-name.md")).toBe("Vault A secret");
    // Vault B has autoMirror disabled, so disk remains untouched
    expect(await fsaB.readText("shared-name.md")).toBeNull();
  });

  it("8. leaves disk untouched and OPFS intact when FSA handle is missing or autoMirror is disabled", async () => {
    const opfsB = opfsHandles.get("vault-b")!;
    const fsaB = fsaHandles.get("vault-b")!;

    await opfsB.writeText("story.md", "Saved in browser");
    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-b",
      filePath: "story.md",
    });
    const disabledSummary = await mirrorService.drainVault("vault-b");
    expect(disabledSummary.status).toBe("disabled");
    expect(await fsaB.readText("story.md")).toBeNull();
    expect(await opfsB.readText("story.md")).toBe("Saved in browser");

    // Even if enabled without a linked handle, drainVault reports conflict_or_error safely without losing OPFS
    enabledVaults.add("vault-missing");
    verifiedVaults.add("vault-missing");
    opfsHandles.set("vault-missing", new FakeDirectoryHandle("missing-opfs"));
    await opfsHandles
      .get("vault-missing")!
      .writeText("note.md", "Safe in OPFS");
    await mirrorService.enqueueMutation({
      type: "put",
      vaultId: "vault-missing",
      filePath: "note.md",
    });
    const missingSummary = await mirrorService.drainVault("vault-missing");
    expect(missingSummary.status).toBe("conflict_or_error");
    expect(await opfsHandles.get("vault-missing")!.readText("note.md")).toBe(
      "Safe in OPFS",
    );
  });
});
