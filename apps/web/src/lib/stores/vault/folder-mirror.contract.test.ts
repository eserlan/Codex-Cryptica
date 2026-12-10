import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDB, type IDBPDatabase } from "idb";
import "fake-indexeddb/auto";
import { withVaultMirrorLock } from "@codex/runtime";
import { LocalSyncService, SyncRegistry } from "@codex/sync-engine";
import { SyncCoordinator } from "@codex/vault-engine";

function createNotFoundError(msg: string): Error {
  const err = new Error(msg);
  err.name = "NotFoundError";
  return err;
}

class MemoryDirHandle {
  readonly kind = "directory" as const;
  permission: PermissionState = "granted";
  private readonly children = new Map<
    string,
    MemoryDirHandle | { bytes: Uint8Array; lastModified: number }
  >();
  private seq = 1000;

  constructor(public readonly name: string) {}

  async queryPermission(_opts?: {
    mode?: "read" | "readwrite";
  }): Promise<PermissionState> {
    return this.permission;
  }

  async requestPermission(_opts?: {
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
  ): Promise<MemoryDirHandle> {
    const existing = this.children.get(name);
    if (existing instanceof MemoryDirHandle) return existing;
    if (existing) throw new Error(`${name} is a file`);
    if (!opts?.create) throw createNotFoundError(`Missing dir ${name}`);
    const dir = new MemoryDirHandle(name);
    this.children.set(name, dir);
    return dir;
  }

  async getFileHandle(name: string, opts?: { create?: boolean }): Promise<any> {
    const existing = this.children.get(name);
    if (existing instanceof MemoryDirHandle) {
      throw new Error(`${name} is a directory`);
    }
    if (!existing && !opts?.create) {
      throw createNotFoundError(`Missing file ${name}`);
    }
    const node = existing ?? {
      bytes: new Uint8Array(0),
      lastModified: ++this.seq,
    };
    if (!existing) this.children.set(name, node);

    return {
      kind: "file" as const,
      name,
      getFile: async () =>
        new File([node.bytes], name, { lastModified: node.lastModified }),
      createWritable: async () => {
        let pending = new Uint8Array(0);
        return {
          write: async (data: string | Blob | Uint8Array) => {
            if (typeof data === "string") {
              pending = new TextEncoder().encode(data);
            } else if (data instanceof Uint8Array) {
              pending = new Uint8Array(data);
            } else {
              pending = new Uint8Array(await data.arrayBuffer());
            }
          },
          close: async () => {
            node.bytes = pending;
            node.lastModified = ++this.seq;
          },
          abort: async () => {},
        };
      },
    };
  }

  async removeEntry(name: string, _opts?: { recursive?: boolean }) {
    if (!this.children.has(name)) {
      throw createNotFoundError(`Missing entry ${name}`);
    }
    this.children.delete(name);
  }

  async *entries(): AsyncIterableIterator<[string, any]> {
    for (const [name, value] of this.children.entries()) {
      if (value instanceof MemoryDirHandle) {
        yield [name, value];
      } else {
        yield [name, await this.getFileHandle(name)];
      }
    }
  }

  [Symbol.asyncIterator]() {
    return this.entries();
  }

  private async walkToParent(
    parts: string[],
    create: boolean,
  ): Promise<MemoryDirHandle> {
    if (parts.length === 0) return this;
    const [head, ...rest] = parts;
    const next = await this.getDirectoryHandle(head, { create });
    return next.walkToParent(rest, create);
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

  async writeDiskText(path: string, content: string, lastModified?: number) {
    const parts = path.split("/").filter(Boolean);
    const fileName = parts.pop()!;
    const dir = await this.walkToParent(parts, true);
    dir.children.set(fileName, {
      bytes: new TextEncoder().encode(content),
      lastModified: lastModified ?? ++this.seq,
    });
  }
}

let activeTestDb: IDBPDatabase<any>;
const liveSettingsHandles = new Map<string, unknown>();
vi.mock("../../utils/idb", () => ({
  getDB: async () => activeTestDb,
}));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify: vi.fn() },
}));

import {
  deleteOpfsEntry,
  onOpfsMutation,
  writeOpfsFile,
} from "../../utils/opfs";
import { syncIOAdapter } from "./adapters.svelte";
import { FolderMirrorStore } from "./folder-mirror.svelte";

async function openWebContractDb(name: string) {
  const rawDb = await openDB(name, 1, {
    upgrade(db) {
      db.createObjectStore("settings");
      db.createObjectStore("vaults", { keyPath: "id" });
      const syncStore = db.createObjectStore("sync_registry", {
        keyPath: ["vaultId", "filePath"],
      });
      syncStore.createIndex("by-vault", "vaultId");
      syncStore.createIndex("by-remote-id", "remoteId");
      const opfsStore = db.createObjectStore("opfs_file_state", {
        keyPath: ["vaultId", "filePath"],
      });
      opfsStore.createIndex("by-vault", "vaultId");
      const mirrorPending = db.createObjectStore("mirror_pending", {
        keyPath: ["vaultId", "filePath"],
      });
      mirrorPending.createIndex("by-vault", "vaultId");
    },
  });

  // Preserve MemoryDirHandle prototype methods across IndexedDB reads (Chromium
  // supports structured-cloning native FileSystemDirectoryHandle; fake-indexeddb
  // strips JS class prototypes).
  const origGet = rawDb.get.bind(rawDb);
  const origPut = rawDb.put.bind(rawDb);
  const origDelete = rawDb.delete.bind(rawDb);
  return new Proxy(rawDb, {
    get(target, prop) {
      if (prop === "get") {
        return async (storeName: any, key: any) => {
          if (
            storeName === "settings" &&
            typeof key === "string" &&
            key.startsWith("folderHandle_")
          ) {
            return liveSettingsHandles.get(key);
          }
          return origGet(storeName, key);
        };
      }
      if (prop === "put") {
        return async (storeName: any, value: any, key?: any) => {
          if (
            storeName === "settings" &&
            typeof key === "string" &&
            key.startsWith("folderHandle_")
          ) {
            liveSettingsHandles.set(key, value);
            return key;
          }
          return origPut(storeName, value, key);
        };
      }
      if (prop === "delete") {
        return async (storeName: any, key: any) => {
          if (
            storeName === "settings" &&
            typeof key === "string" &&
            key.startsWith("folderHandle_")
          ) {
            liveSettingsHandles.delete(key);
            return;
          }
          return origDelete(storeName, key);
        };
      }
      const val = Reflect.get(target, prop, target);
      return typeof val === "function" ? val.bind(target) : val;
    },
  }) as IDBPDatabase<any>;
}

describe("Web folder mirror cross-layer contract", () => {
  let opfsRoot: MemoryDirHandle;
  let folderA: MemoryDirHandle;
  let folderB: MemoryDirHandle;
  let store: FolderMirrorStore;
  let unsubOpfs: () => void;
  let supportedFlag: boolean;

  beforeEach(async () => {
    liveSettingsHandles.clear();
    activeTestDb = await openWebContractDb(`web-contract-${Math.random()}`);
    opfsRoot = new MemoryDirHandle("opfs-root");
    folderA = new MemoryDirHandle("FolderA");
    folderB = new MemoryDirHandle("FolderB");
    supportedFlag = true;

    await activeTestDb.put("vaults", {
      id: "v1",
      name: "Campaign 1",
      createdAt: 1,
      lastOpenedAt: 1,
      entityCount: 0,
    });
    await activeTestDb.put("vaults", {
      id: "v2",
      name: "Campaign 2",
      createdAt: 1,
      lastOpenedAt: 1,
      entityCount: 0,
    });

    store = new FolderMirrorStore({
      getDb: async () => activeTestDb,
      getOpfsRoot: async () => opfsRoot as unknown as FileSystemDirectoryHandle,
      isSupported: () => supportedFlag,
      debounceMs: 15,
    });
    unsubOpfs = onOpfsMutation((event) => {
      void store.enqueueMutation(event);
    });
  });

  afterEach(() => {
    unsubOpfs();
    store.destroy();
    activeTestDb.close();
  });

  async function runManualSync(
    vaultId: string,
    direction: "push" | "pull",
    extraEntities: Record<string, any> = {},
  ): Promise<void> {
    const vaultOpfs = await opfsRoot.getDirectoryHandle("vaults", {
      create: true,
    });
    const opfsVaultDir = await vaultOpfs.getDirectoryHandle(vaultId, {
      create: true,
    });
    const coordinator = new SyncCoordinator(
      syncIOAdapter,
      new LocalSyncService(new SyncRegistry(activeTestDb)) as any,
      { notify: vi.fn(), alert: vi.fn() },
      withVaultMirrorLock,
      store.getSyncCoordinatorHooks(),
    );
    const states: any[] = [];
    await coordinator.syncWithLocalFolder(
      vaultId,
      opfsVaultDir as unknown as FileSystemDirectoryHandle,
      direction,
      {
        hero: { id: "hero", title: "Hero", _path: ["hero.md"] } as any,
        ...extraEntities,
      },
      async () => {},
      (s) => states.push(s),
      async () => {},
    );
    const errState = states.find((s) => s.status === "error");
    if (errState) {
      throw new Error(`Sync failed: ${errState.errorMessage}`);
    }
  }

  it("flows OPFS write & delete through FolderMirrorStore after baseline verification and respects relink/unlink", async () => {
    // 1. Before linking or baseline, autoMirror cannot be enabled
    expect(await store.setAutoMirror("v1", true)).toBe(false);
    expect(store.state).toBe("saved_in_browser");

    // 2. Link folderA and establish baseline via manual push
    await syncIOAdapter.setLocalHandle(
      "v1",
      folderA as unknown as FileSystemDirectoryHandle,
    );
    await store.hydrate("v1");
    expect(store.baselineVerified).toBe(false);
    expect(await store.setAutoMirror("v1", true)).toBe(false);

    const v1Opfs = await (
      await opfsRoot.getDirectoryHandle("vaults", { create: true })
    ).getDirectoryHandle("v1", { create: true });
    await writeOpfsFile(
      ["notes", "intro.md"],
      "Start",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await runManualSync("v1", "push");
    await store.hydrate("v1");
    expect(store.baselineVerified).toBe(true);
    expect(await store.setAutoMirror("v1", true)).toBe(true);
    expect(store.state).toBe("up_to_date");

    // 3. Subsequent OPFS edit mirrors automatically to folderA via debounced drain
    await writeOpfsFile(
      ["notes", "intro.md"],
      "Start + Edit",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await new Promise((r) => setTimeout(r, 80));
    expect(await folderA.readText("notes/intro.md")).toBe("Start + Edit");
    expect(store.state).toBe("up_to_date");

    // 4. Subsequent OPFS delete removes file from folderA when baseline matches
    await deleteOpfsEntry(
      v1Opfs as unknown as FileSystemDirectoryHandle,
      ["notes", "intro.md"],
      "v1",
    );
    await new Promise((r) => setTimeout(r, 80));
    expect(await folderA.readText("notes/intro.md")).toBeNull();

    // 5. External edit on disk pauses with conflict_or_error; manual pull resolves it
    await writeOpfsFile(
      ["hero.md"],
      "v1",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await new Promise((r) => setTimeout(r, 80));
    await folderA.writeDiskText("hero.md", "obsidian-edit", 99999);
    await writeOpfsFile(
      ["hero.md"],
      "codex-edit",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await new Promise((r) => setTimeout(r, 80));
    expect(store.state).toBe("conflict_or_error");
    expect(store.conflicts).toHaveLength(1);
    expect(await folderA.readText("hero.md")).toBe("obsidian-edit");
    expect(await store.hasUnresolvedWork("v1")).toBe(true);

    // Manual pull clears pre-sync mirror_pending once SyncRegistry settles
    await runManualSync("v1", "pull");
    expect(store.conflicts).toHaveLength(0);
    expect(store.state).toBe("up_to_date");

    // 6. Relinking to a different folderB resets baseline, autoMirror, and pending queue
    await writeOpfsFile(
      ["queued.md"],
      "before relink",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await syncIOAdapter.setLocalHandle(
      "v1",
      folderB as unknown as FileSystemDirectoryHandle,
    );
    await store.hydrate("v1");
    expect(store.autoMirrorEnabled).toBe(false);
    expect(store.baselineVerified).toBe(false);
    expect(store.state).toBe("saved_in_browser");
    expect(
      await new SyncRegistry(activeTestDb).getMirrorPendingByVault("v1"),
    ).toHaveLength(0);
    expect(await folderB.readText("queued.md")).toBeNull();

    // 7. Switching to v2 isolates v1 state, and unsupported browsers show saved_in_browser
    await store.hydrate("v2");
    expect(store.hasFolderHandle).toBe(false);
    expect(store.state).toBe("saved_in_browser");

    supportedFlag = false;
    await store.hydrate("v1");
    expect(store.supported).toBe(false);
    expect(store.state).toBe("saved_in_browser");

    // 8. Unlinking clears handle & metadata cleanly
    await store.unlinkFolder("v1");
    expect(store.hasFolderHandle).toBe(false);
    expect(await syncIOAdapter.getLocalHandle("v1")).toBeUndefined();
  });

  it("supports linkFolder, grantAccess permission recovery, and manual drainNow", async () => {
    unsubOpfs();
    store.destroy();

    const pickedFolder = new MemoryDirHandle("PickedFolder");
    const abortErr = Object.assign(new Error("Cancelled"), {
      name: "AbortError",
    });
    const pickDirectory = vi
      .fn<() => Promise<FileSystemDirectoryHandle>>()
      .mockRejectedValueOnce(abortErr)
      .mockResolvedValueOnce(
        pickedFolder as unknown as FileSystemDirectoryHandle,
      );

    const pickerStore = new FolderMirrorStore({
      getDb: async () => activeTestDb,
      getOpfsRoot: async () => opfsRoot as unknown as FileSystemDirectoryHandle,
      pickDirectory,
      isSupported: () => true,
      debounceMs: 15,
    });
    const unsubPicker = onOpfsMutation((event) => {
      void pickerStore.enqueueMutation(event);
    });

    try {
      // Aborted folder picker returns false cleanly
      expect(await pickerStore.linkFolder("v1")).toBe(false);
      expect(await pickerStore.linkFolder("v1")).toBe(true);
      await pickerStore.hydrate("v1");
      expect(pickerStore.hasFolderHandle).toBe(true);
      expect(pickerStore.folderName).toBe("PickedFolder");

      const v1Opfs = await (
        await opfsRoot.getDirectoryHandle("vaults", { create: true })
      ).getDirectoryHandle("v1", { create: true });
      await writeOpfsFile(
        ["hero.md"],
        "init",
        v1Opfs as unknown as FileSystemDirectoryHandle,
        "v1",
      );
      await runManualSync("v1", "push");
      expect(await pickerStore.setAutoMirror("v1", true)).toBe(true);

      // Revoke permission -> mutation stays queued; grantAccess restores & drains it
      pickedFolder.permission = "prompt";
      await pickerStore.hydrate("v1");
      expect(pickerStore.state).toBe("permission_required");

      await writeOpfsFile(
        ["hero.md"],
        "after-prompt",
        v1Opfs as unknown as FileSystemDirectoryHandle,
        "v1",
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(await pickerStore.drainNow("v1")).toMatchObject({
        status: "permission_required",
      });
      expect(pickerStore.state).toBe("permission_required");

      pickedFolder.permission = "granted";
      expect(await pickerStore.grantAccess("v1")).toBe(true);
      expect(await pickedFolder.readText("hero.md")).toBe("after-prompt");
      expect(pickerStore.state).toBe("up_to_date");

      // Manual drainNow after new mutation writes immediately
      await writeOpfsFile(
        ["notes", "extra.md"],
        "manual-drain",
        v1Opfs as unknown as FileSystemDirectoryHandle,
        "v1",
      );
      const summary = await pickerStore.drainNow("v1");
      expect(summary.status).toBe("up_to_date");
      expect(await pickedFolder.readText("notes/extra.md")).toBe(
        "manual-drain",
      );
    } finally {
      unsubPicker();
      pickerStore.destroy();
    }
  });

  it("preserves pending mirror rows on manual pull when skipped against a stale SYNCED registry entry", async () => {
    await syncIOAdapter.setLocalHandle(
      "v1",
      folderA as unknown as FileSystemDirectoryHandle,
    );
    const v1Opfs = await (
      await opfsRoot.getDirectoryHandle("vaults", { create: true })
    ).getDirectoryHandle("v1", { create: true });

    await writeOpfsFile(
      ["hero.md"],
      "v1",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await runManualSync("v1", "push");
    await store.hydrate("v1");
    expect(await store.setAutoMirror("v1", true)).toBe(true);

    // Revoke permission so a Codex edit stays queued as pending
    folderA.permission = "prompt";
    await store.hydrate("v1");
    await writeOpfsFile(
      ["hero.md"],
      "v2-unsynced",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(
      await new SyncRegistry(activeTestDb).getMirrorPending("v1", "hero.md"),
    ).toMatchObject({ status: "pending", op: "put" });

    // Restore permission and run manual pull (which skips hero.md because only OPFS changed)
    folderA.permission = "granted";
    await runManualSync("v1", "pull");

    // Pending edit must still be queued and disk still has v1 until drained
    expect(
      await new SyncRegistry(activeTestDb).getMirrorPending("v1", "hero.md"),
    ).toMatchObject({ status: "pending", op: "put" });
    expect(await folderA.readText("hero.md")).toBe("v1");
    expect(store.pendingCount).toBe(1);
    expect(store.state).toBe("pending");
  });

  it("resolves asymmetric delete conflicts via matching manual sync or dismissIssue", async () => {
    await syncIOAdapter.setLocalHandle(
      "v1",
      folderA as unknown as FileSystemDirectoryHandle,
    );
    const v1Opfs = await (
      await opfsRoot.getDirectoryHandle("vaults", { create: true })
    ).getDirectoryHandle("v1", { create: true });

    await writeOpfsFile(
      ["a.md"],
      "alpha",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await writeOpfsFile(
      ["b.md"],
      "beta",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await writeOpfsFile(
      ["c.md"],
      "gamma",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    const conflictEntities = {
      a: { id: "a", title: "Alpha", _path: ["a.md"] },
      b: { id: "b", title: "Beta", _path: ["b.md"] },
      c: { id: "c", title: "Gamma", _path: ["c.md"] },
    };
    await runManualSync("v1", "push", conflictEntities);
    await store.hydrate("v1");
    expect(await store.setAutoMirror("v1", true)).toBe(true);

    // Case A: external_delete on put -> Load from folder (pull) clears pause & stale CONFLICT
    await folderA.removeEntry("a.md");
    await writeOpfsFile(
      ["a.md"],
      "alpha-codex",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await store.drainNow("v1");
    expect(store.conflicts.map((c) => c.filePath)).toContain("a.md");

    await runManualSync("v1", "pull", conflictEntities);
    expect(store.conflicts.map((c) => c.filePath)).not.toContain("a.md");
    expect(
      await new SyncRegistry(activeTestDb).getEntry("v1", "a.md"),
    ).toBeUndefined();

    // Case B: external_edit on delete -> Save to folder (push) clears pause & stale CONFLICT
    await folderA.writeDiskText("b.md", "beta-obsidian", 99999);
    await deleteOpfsEntry(
      v1Opfs as unknown as FileSystemDirectoryHandle,
      ["b.md"],
      "v1",
    );
    await store.drainNow("v1");
    expect(store.conflicts.map((c) => c.filePath)).toContain("b.md");

    await runManualSync("v1", "push", conflictEntities);
    expect(store.conflicts.map((c) => c.filePath)).not.toContain("b.md");
    expect(
      await new SyncRegistry(activeTestDb).getEntry("v1", "b.md"),
    ).toBeUndefined();
    expect(store.state).toBe("up_to_date");

    // Direct dismissIssue clears a conflict and its stale CONFLICT registry entry
    await folderA.writeDiskText("c.md", "gamma-obsidian", 99999);
    await writeOpfsFile(
      ["c.md"],
      "gamma-codex",
      v1Opfs as unknown as FileSystemDirectoryHandle,
      "v1",
    );
    await store.drainNow("v1");
    expect(store.conflicts.map((c) => c.filePath)).toContain("c.md");

    await store.dismissIssue("v1", "c.md");
    expect(store.conflicts).toHaveLength(0);
    expect(
      await new SyncRegistry(activeTestDb).getEntry("v1", "c.md"),
    ).toBeUndefined();
    expect(store.state).toBe("up_to_date");
  });
});
