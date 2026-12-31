import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (globalThis as any).$state = (v: unknown) => v;
  (globalThis as any).$state.raw = (v: unknown) => v;
  (globalThis as any).$state.snapshot = (v: unknown) => v;
});

import {
  MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
  VaultGraphAnalysisLimitError,
  type RequestEnvelope,
} from "schema";
import { revisionOfScoped, toSharedNote } from "chat-bridge-engine";
import { CHAT_BRIDGE_CHANGES_PREFIX } from "#lib/config/chat-bridge.js";
import { EntityPersistenceService } from "#lib/stores/vault/entity-persistence.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { getDB, type VaultRecord } from "#lib/utils/idb.js";
import { stringifyEntity } from "#lib/utils/markdown.js";
import * as cacheMapping from "./cache-mapping";
import { cacheService } from "./cache.svelte";
import {
  createInactiveVaultCommitLabels,
  createInactiveVaultCommitMove,
  createInactiveVaultCommitNote,
  createInactiveVaultCreateRecord,
  listInactiveVaultEntities,
  MAX_DIAGNOSTICS_OPFS_BYTES,
  readInactiveVaultEntity,
  resolveInactiveVaultHandle,
  resolveInactiveVaultVisibility,
  resolveVaultLocalImageSegments,
  type InactiveVaultAccessDeps,
} from "./chat-bridge-vault-access";
import { withVaultWriteLock } from "./chat-bridge-vault-lock";

interface MockNode {
  kind: "directory" | "file";
  content: string;
  lastModified: number;
  children: Map<string, MockNode>;
}

function makeNotFoundError(message: string): Error {
  const err = new Error(message);
  err.name = "NotFoundError";
  return err;
}

function createMockOpfs() {
  let tick = 10_000;
  const rootNode: MockNode = {
    kind: "directory",
    content: "",
    lastModified: tick,
    children: new Map(),
  };
  const createCalls: Array<{ name: string; create: boolean }> = [];

  const wrapFile = (name: string, node: MockNode): FileSystemFileHandle =>
    ({
      kind: "file",
      name,
      getFile: async () =>
        ({
          name,
          size: node.content.length,
          lastModified: node.lastModified,
          text: async () => node.content,
          arrayBuffer: async () =>
            new TextEncoder().encode(node.content).buffer,
        }) as unknown as File,
      createWritable: async () => {
        let buffer = "";
        return {
          write: async (data: string | Blob) => {
            buffer = typeof data === "string" ? data : await data.text();
          },
          close: async () => {
            node.content = buffer;
            node.lastModified = ++tick;
          },
        } as unknown as FileSystemWritableFileStream;
      },
    }) as unknown as FileSystemFileHandle;

  const wrapDir = (name: string, node: MockNode): FileSystemDirectoryHandle =>
    ({
      kind: "directory",
      name,
      getDirectoryHandle: async (
        childName: string,
        opts?: FileSystemGetDirectoryOptions,
      ) => {
        const create = Boolean(opts?.create);
        createCalls.push({ name: childName, create });
        let child = node.children.get(childName);
        if (!child) {
          if (!create) {
            throw makeNotFoundError(`Directory not found: ${childName}`);
          }
          child = {
            kind: "directory",
            content: "",
            lastModified: ++tick,
            children: new Map(),
          };
          node.children.set(childName, child);
        }
        return wrapDir(childName, child);
      },
      getFileHandle: async (
        childName: string,
        opts?: FileSystemGetFileOptions,
      ) => {
        const create = Boolean(opts?.create);
        let child = node.children.get(childName);
        if (!child) {
          if (!create) {
            throw makeNotFoundError(`File not found: ${childName}`);
          }
          child = {
            kind: "file",
            content: "",
            lastModified: ++tick,
            children: new Map(),
          };
          node.children.set(childName, child);
        }
        return wrapFile(childName, child);
      },
      removeEntry: async (entryName: string) => {
        if (!node.children.has(entryName)) {
          throw makeNotFoundError(`Missing entry: ${entryName}`);
        }
        node.children.delete(entryName);
      },
      entries: async function* () {
        for (const [k, v] of node.children.entries()) {
          yield [
            k,
            v.kind === "directory" ? wrapDir(k, v) : wrapFile(k, v),
          ] as [string, FileSystemHandle];
        }
      },
    }) as unknown as FileSystemDirectoryHandle;

  const rootHandle = wrapDir("", rootNode);

  const seedFile = (path: string[], content: string, lastModified?: number) => {
    let cur = rootNode;
    for (let i = 0; i < path.length - 1; i++) {
      const seg = path[i];
      let next = cur.children.get(seg);
      if (!next) {
        next = {
          kind: "directory",
          content: "",
          lastModified: ++tick,
          children: new Map(),
        };
        cur.children.set(seg, next);
      }
      cur = next;
    }
    cur.children.set(path[path.length - 1], {
      kind: "file",
      content,
      lastModified: lastModified ?? ++tick,
      children: new Map(),
    });
  };

  const readRaw = (path: string[]): MockNode | undefined => {
    let cur: MockNode | undefined = rootNode;
    for (const seg of path) {
      cur = cur?.children.get(seg);
      if (!cur) return undefined;
    }
    return cur;
  };

  return { rootHandle, rootNode, createCalls, seedFile, readRaw };
}

function makeEnvelope(vaultId: string): RequestEnvelope {
  const now = Date.now();
  return {
    contractVersion: 2,
    requestId: `req-${vaultId}`,
    connectionId: "conn-1",
    clientId: "client-1",
    grantId: `grant-${vaultId}`,
    vaultId,
    scope: "read_write",
    expectedVaultId: vaultId,
    grantVersion: 1,
    admittedAt: now - 1000,
    expiresAt: now + 60_000,
  };
}

describe("chat-bridge-vault-access", () => {
  let opfs: ReturnType<typeof createMockOpfs>;
  let vaultsMap: Map<string, VaultRecord>;
  let aiDisabled: boolean;
  let grantValid: boolean;
  let editingPairs: Set<string>;
  let updatedNotifications: Array<{ vaultId: string; entityIds: string[] }>;
  let deps: InactiveVaultAccessDeps;

  beforeEach(async () => {
    opfs = createMockOpfs();
    vaultsMap = new Map([
      [
        "vault-a",
        {
          id: "vault-a",
          name: "Campaign A",
          createdAt: 1,
          lastOpenedAt: 1,
          entityCount: 1,
          lastInternalChange: 1,
        },
      ],
      [
        "vault-b",
        {
          id: "vault-b",
          name: "Campaign B",
          createdAt: 1,
          lastOpenedAt: 1,
          entityCount: 2,
          lastInternalChange: 1,
        },
      ],
    ]);
    aiDisabled = false;
    grantValid = true;
    editingPairs = new Set();
    updatedNotifications = [];

    const heroA = stringifyEntity({
      id: "hero",
      title: "Hero of A",
      type: "character",
      labels: ["alpha"],
      aliases: [],
      connections: [],
      content: "Belongs strictly to A.",
      lore: "A secret lore.",
      updatedAt: 100,
    } as any);
    const heroB = stringifyEntity({
      id: "hero",
      title: "Hero of B",
      type: "character",
      labels: ["beta"],
      aliases: [],
      connections: [],
      content: "Belongs strictly to B.",
      lore: "B secret lore.",
      visibility: "visible",
      updatedAt: 100,
    } as any);
    const castleB = stringifyEntity({
      id: "castle",
      title: "Blackspire Keep",
      type: "location",
      labels: ["fortress"],
      aliases: [],
      connections: [],
      content: "Guards the pass.",
      lore: "Secret tunnel below.",
      updatedAt: 100,
    } as any);

    opfs.seedFile(["vaults", "vault-a", "hero.md"], heroA, 1000);
    opfs.seedFile(["vaults", "vault-b", "hero.md"], heroB, 1000);
    opfs.seedFile(["vaults", "vault-b", "castle.md"], castleB, 1000);

    const db = await getDB();
    await db.put("vaults", vaultsMap.get("vault-a")!);
    await db.put("vaults", vaultsMap.get("vault-b")!);

    deps = {
      getOpfsRoot: async () => opfs.rootHandle,
      getVaultRecord: async (id) => vaultsMap.get(id),
      isAiDisabled: async () => aiDisabled,
      isGrantValid: async () => grantValid,
      isEntityEditing: (vId, eId) => editingPairs.has(`${vId}:${eId}`),
      notifyVaultUpdated: (vaultId, entityIds) =>
        updatedNotifications.push({ vaultId, entityIds }),
      locks: null,
    };
  });

  afterEach(async () => {
    cacheService.invalidatePreload();
    await Promise.all(entityDb.tables.map((t) => t.clear()));
    const db = await getDB();
    await db.clear("vaults");
    await db.clear("settings");
    await db.clear("opfs_file_state");
    await db.clear("mirror_pending");
  });

  it("never passes { create: true } when resolving inactive vault OPFS handles", async () => {
    const missing = await resolveInactiveVaultHandle(
      deps.getOpfsRoot,
      "vault-missing",
    );
    expect(missing).toMatchObject({
      ok: false,
      errorCode: "vault_handle_unavailable",
    });
    expect(opfs.readRaw(["vaults", "vault-missing"])).toBeUndefined();
    expect(opfs.createCalls.every((c) => c.create === false)).toBe(true);
  });

  it("reads, edits, labels, moves, and creates in vault B without polluting vault A preload or state", async () => {
    // Seed active preload snapshot for vault A.
    await cacheService.set("vault-a:hero.md", 1000, {
      id: "hero",
      title: "Hero of A",
      type: "character",
      labels: ["alpha"],
      aliases: [],
      connections: [],
      content: "Belongs strictly to A.",
      lore: "A secret lore.",
      _path: ["hero.md"],
    } as any);
    const preloadA = await cacheService.preloadVault("vault-a");
    expect(preloadA.get("vault-a:hero.md")?.entity.title).toBe("Hero of A");

    const envB = makeEnvelope("vault-b");

    // 1. Read hero in B (distinct from A's identical id "hero")
    const readRes = await readInactiveVaultEntity(
      "vault-b",
      "hero",
      deps,
      envB,
    );
    expect(readRes.ok).toBe(true);
    if (!readRes.ok || !readRes.value) throw new Error("expected hero in B");
    expect(readRes.value.title).toBe("Hero of B");
    expect(readRes.value.content).toBe("Belongs strictly to B.");

    const noteB = toSharedNote(
      { ...readRes.value, _path: readRes.value._path },
      { content: readRes.value.content ?? "", lore: readRes.value.lore ?? "" },
      false,
    );
    const rev1 = await revisionOfScoped("vault-b", noteB);

    // 2. Edit content on B
    const commitNote = createInactiveVaultCommitNote(envB, deps);
    const editOutcome = await commitNote(
      {
        id: "hero",
        title: "Hero of B",
        content: "Belongs strictly to B.",
        gmOnlyLore: "B secret lore.",
        labels: ["beta"],
        parentId: null,
      },
      {
        id: "hero",
        revision: rev1,
        requestId: "edit-b-1",
        field: "content",
        body: "Updated content in B.",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(editOutcome).toBe("saved");

    // Vault A preload snapshot & OPFS file remain completely untouched!
    expect(preloadA.get("vault-a:hero.md")?.entity.content).toBe(
      "Belongs strictly to A.",
    );
    expect(preloadA.has("vault-b:hero.md")).toBe(false);
    expect(opfs.readRaw(["vaults", "vault-a", "hero.md"])?.content).toContain(
      "Belongs strictly to A.",
    );

    // Direct reopen freshness: B's OPFS file, graphEntities, entityContent, and lastInternalChange are all updated!
    const rawOpfsB = opfs.readRaw(["vaults", "vault-b", "hero.md"])!;
    const cachedEntriesB = await cacheService.getVaultEntries("vault-b");
    const cachedHeroB = cachedEntriesB.get("hero.md")!;
    expect(cachedHeroB.lastModified).toBe(Math.floor(rawOpfsB.lastModified));
    const cachedContentB = await cacheService.getEntityContent(
      "vault-b",
      "hero",
    );
    expect(cachedContentB?.content).toBe("Updated content in B.");
    const db = await getDB();
    const vaultBRecord = await db.get("vaults", "vault-b");
    expect(vaultBRecord?.lastInternalChange).toBeGreaterThan(1);
    expect(updatedNotifications).toContainEqual({
      vaultId: "vault-b",
      entityIds: ["hero"],
    });

    // 3. Label edit on B with fresh revision
    const afterEdit = await readInactiveVaultEntity(
      "vault-b",
      "hero",
      deps,
      envB,
    );
    if (!afterEdit.ok || !afterEdit.value) throw new Error("expected hero");
    const rev2 = await revisionOfScoped(
      "vault-b",
      toSharedNote(
        afterEdit.value,
        {
          content: afterEdit.value.content ?? "",
          lore: afterEdit.value.lore ?? "",
        },
        false,
      ),
    );
    const commitLabels = createInactiveVaultCommitLabels(envB, deps);
    const labelOutcome = await commitLabels(
      {
        id: "hero",
        title: "Hero of B",
        content: "Updated content in B.",
        gmOnlyLore: "B secret lore.",
        labels: ["beta"],
        parentId: null,
      },
      {
        id: "hero",
        revision: rev2,
        requestId: "label-b-1",
        expectedVaultId: "vault-b",
        add: ["champion"],
      },
      () => true,
    );
    expect(labelOutcome).toEqual({
      status: "saved",
      id: "hero",
      labels: ["beta", "champion"],
    });

    // 4. Move hero inside castle in B
    const afterLabels = await readInactiveVaultEntity(
      "vault-b",
      "hero",
      deps,
      envB,
    );
    if (!afterLabels.ok || !afterLabels.value) throw new Error("expected hero");
    const rev3 = await revisionOfScoped(
      "vault-b",
      toSharedNote(
        afterLabels.value,
        {
          content: afterLabels.value.content ?? "",
          lore: afterLabels.value.lore ?? "",
        },
        false,
      ),
    );
    const commitMove = createInactiveVaultCommitMove(envB, deps);
    const moveOutcome = await commitMove(
      {
        id: "hero",
        title: "Hero of B",
        content: "Updated content in B.",
        gmOnlyLore: "B secret lore.",
        labels: ["beta", "champion"],
        parentId: null,
      },
      {
        id: "hero",
        newParentId: "castle",
        revision: rev3,
        requestId: "move-b-1",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(moveOutcome).toEqual({
      status: "saved",
      id: "hero",
      oldParentId: null,
      newParentId: "castle",
    });

    // 5. Create entity + relationship in B
    const createRecord = createInactiveVaultCreateRecord(envB, deps);
    const createEntRes = await createRecord(
      {
        name: "create_entity",
        requestId: "create-b-1",
        title: "Silver Lantern",
        type: "item",
        content: "Glows blue.",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(createEntRes).toEqual({ status: "saved", id: "silver-lantern" });

    const createLinkRes = await createRecord(
      {
        name: "create_relationship",
        requestId: "link-b-1",
        sourceId: "hero",
        targetId: "silver-lantern",
        relation: "carries",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(createLinkRes).toEqual({ status: "saved", id: "hero" });
    expect(
      opfs.readRaw(["vaults", "vault-a", "silver-lantern.md"]),
    ).toBeUndefined();
  });

  it("overlays pending StoredChange rows on inactive reads", async () => {
    await entityDb.appSettings.put({
      key: `${CHAT_BRIDGE_CHANGES_PREFIX}vault-b`,
      value: [
        {
          kind: "edit",
          requestId: "pending-1",
          payload: "{}",
          title: "Hero of B",
          before: {
            id: "hero",
            title: "Hero of B",
            content: "Belongs strictly to B.",
            gmOnlyLore: "B secret lore.",
            labels: ["beta"],
            aliases: [],
            parentId: null,
          },
          edit: {
            id: "hero",
            revision: "r",
            requestId: "pending-1",
            field: "content",
            body: "Queued pending content.",
          },
        },
      ],
      updatedAt: 1,
    });

    const readRes = await readInactiveVaultEntity("vault-b", "hero", deps);
    expect(readRes.ok).toBe(true);
    if (!readRes.ok || !readRes.value) throw new Error("expected hero");
    expect(readRes.value.content).toBe("Queued pending content.");

    const listed = await listInactiveVaultEntities("vault-b", deps);
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error("expected list");
    expect(listed.value.get("hero")?.content).toBe("Queued pending content.");
  });

  it("defaults visibility to hidden when metadata is missing and reads .codex/config.json when present", async () => {
    const vaultBDir = await (
      await opfs.rootHandle.getDirectoryHandle("vaults", { create: false })
    ).getDirectoryHandle("vault-b", { create: false });
    expect(
      await resolveInactiveVaultVisibility("vault-b", vaultBDir, deps),
    ).toBe("hidden");

    opfs.seedFile(
      ["vaults", "vault-b", ".codex", "config.json"],
      JSON.stringify({ defaultVisibility: "visible" }),
    );
    expect(
      await resolveInactiveVaultVisibility("vault-b", vaultBDir, deps),
    ).toBe("visible");
  });

  it("aborts with vault_deleted if vault is deleted while awaiting lock", async () => {
    let releaseHolder!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseHolder = resolve;
    });
    const envB = makeEnvelope("vault-b");
    const heroB = await readInactiveVaultEntity("vault-b", "hero", deps, envB);
    if (!heroB.ok || !heroB.value) throw new Error("expected hero");
    const rev = await revisionOfScoped(
      "vault-b",
      toSharedNote(
        heroB.value,
        { content: heroB.value.content ?? "", lore: heroB.value.lore ?? "" },
        false,
      ),
    );

    const holder = withVaultWriteLock(
      "vault-b",
      async () => {
        await gate;
        vaultsMap.delete("vault-b");
      },
      { locks: null },
    );

    const commitNote = createInactiveVaultCommitNote(envB, deps);
    const writePromise = commitNote(
      {
        id: "hero",
        title: "Hero of B",
        content: "Belongs strictly to B.",
        gmOnlyLore: "B secret lore.",
        labels: ["beta"],
        parentId: null,
      },
      {
        id: "hero",
        revision: rev,
        requestId: "del-race",
        field: "content",
        body: "Should abort",
        expectedVaultId: "vault-b",
      },
      () => true,
    );

    releaseHolder();
    await holder;
    expect(await writePromise).toBe("unavailable");
  });

  it("serializes concurrent EntityPersistenceService UI write and MCP inactive write on the same vault", async () => {
    const envB = makeEnvelope("vault-b");
    const heroB = await readInactiveVaultEntity("vault-b", "hero", deps, envB);
    if (!heroB.ok || !heroB.value) throw new Error("expected hero");
    const rev = await revisionOfScoped(
      "vault-b",
      toSharedNote(
        heroB.value,
        { content: heroB.value.content ?? "", lore: heroB.value.lore ?? "" },
        false,
      ),
    );

    const order: string[] = [];
    let releaseUiSave!: () => void;
    const uiGate = new Promise<void>((r) => {
      releaseUiSave = r;
    });
    const persistence = new EntityPersistenceService({
      repository: {
        entities: {
          hero: {
            ...heroB.value,
            content: "UI edited content.",
          },
        },
        enqueueSave: (_id: string, task: () => Promise<any>) => task(),
        waitForAllSaves: async () => {},
        saveToDisk: async () => {
          order.push("ui:start");
          await uiGate;
          const vaultDir = await (
            await opfs.rootHandle.getDirectoryHandle("vaults", {
              create: false,
            })
          ).getDirectoryHandle("vault-b", { create: false });
          const handle = await vaultDir.getFileHandle("hero.md", {
            create: false,
          });
          const w = await handle.createWritable();
          await w.write(
            stringifyEntity({
              ...heroB.value!,
              content: "UI edited content.",
              updatedAt: 200,
            } as any),
          );
          await w.close();
          order.push("ui:end");
        },
      } as any,
      activeVaultId: () => "vault-b",
      isGuest: () => false,
      getSpecificVaultHandle: async () => opfs.rootHandle,
      setStatus: () => {},
      status: () => "idle",
      setErrorMessage: () => {},
      isContentLoaded: () => true,
      loadContent: async () => {},
      markContentLoaded: () => {},
      withWriteLock: (vId, op) => withVaultWriteLock(vId, op, { locks: null }),
    });

    const uiWrite = persistence.scheduleSave(
      { id: "hero", title: "Hero of B" } as any,
      { immediate: true },
    );
    await new Promise((r) => setTimeout(r, 10));

    const commitNote = createInactiveVaultCommitNote(envB, deps);
    const mcpWrite = commitNote(
      {
        id: "hero",
        title: "Hero of B",
        content: "Belongs strictly to B.",
        gmOnlyLore: "B secret lore.",
        labels: ["beta"],
        parentId: null,
      },
      {
        id: "hero",
        revision: rev,
        requestId: "race-1",
        field: "content",
        body: "MCP edit",
        expectedVaultId: "vault-b",
      },
      () => true,
    ).then((res) => {
      order.push(`mcp:${res}`);
      return res;
    });

    releaseUiSave();
    await uiWrite;
    const mcpOutcome = await mcpWrite;

    // UI held the per-vault write lock, wrote to OPFS, then MCP re-read OPFS and cleanly rejected stale revision!
    expect(mcpOutcome).toBe("conflict");
    expect(order).toEqual(["ui:start", "ui:end", "mcp:conflict"]);
    expect(opfs.readRaw(["vaults", "vault-b", "hero.md"])?.content).toContain(
      "UI edited content.",
    );
  });

  it("returns bounded actionable errors for storage_suspended and permission_required", async () => {
    const suspended = await resolveInactiveVaultHandle(async () => {
      throw new Error("Storage suspended");
    }, "vault-b");
    expect(suspended).toMatchObject({
      ok: false,
      errorCode: "storage_suspended",
    });

    const denied = await resolveInactiveVaultHandle(async () => {
      const err = new Error("Permission denied");
      err.name = "NotAllowedError";
      throw err;
    }, "vault-b");
    expect(denied).toMatchObject({
      ok: false,
      errorCode: "permission_required",
    });
  });

  it("records mirror_pending when autoMirrorToFolder is enabled and linked folder handle is locked", async () => {
    const envB = makeEnvelope("vault-b");
    const db = await getDB();
    await db.put("settings", true, "autoMirrorToFolder_vault-b");
    const readRes = await readInactiveVaultEntity(
      "vault-b",
      "hero",
      deps,
      envB,
    );
    if (!readRes.ok || !readRes.value) throw new Error("expected hero");
    const rev = await revisionOfScoped(
      "vault-b",
      toSharedNote(
        readRes.value,
        {
          content: readRes.value.content ?? "",
          lore: readRes.value.lore ?? "",
        },
        false,
      ),
    );

    const commitNote = createInactiveVaultCommitNote(envB, {
      ...deps,
      getFolderHandle: async () =>
        ({
          queryPermission: async () => "prompt",
        }) as unknown as FileSystemDirectoryHandle,
    });
    const outcome = await commitNote(
      {
        id: "hero",
        title: "Hero of B",
        content: "Belongs strictly to B.",
        gmOnlyLore: "B secret lore.",
        labels: ["beta"],
        parentId: null,
      },
      {
        id: "hero",
        revision: rev,
        requestId: "mirror-1",
        field: "content",
        body: "Mirrored later.",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(outcome).toBe("saved");

    const pendingRow = await db.get("mirror_pending", ["vault-b", "hero.md"]);
    expect(pendingRow).toMatchObject({
      vaultId: "vault-b",
      filePath: "hero.md",
      op: "put",
      status: "pending",
    });
  });

  it("rejects cross-vault and reserved image paths via resolveVaultLocalImageSegments", () => {
    expect(resolveVaultLocalImageSegments("../vault-a/pic.webp")).toBeNull();
    expect(
      resolveVaultLocalImageSegments("/vaults/vault-a/pic.webp"),
    ).toBeNull();
    expect(resolveVaultLocalImageSegments(".codex/config.json")).toBeNull();
    expect(
      resolveVaultLocalImageSegments("https://example.com/a.png"),
    ).toBeNull();
    expect(resolveVaultLocalImageSegments("images/hero.webp")).toEqual([
      "images",
      "hero.webp",
    ]);
  });

  it("strips bodies and preserves hasDescription on includeBodies: false, including pending text edits", async () => {
    opfs.seedFile(
      ["vaults", "vault-b", "empty.md"],
      stringifyEntity({
        id: "empty",
        title: "Empty Entry",
        type: "note",
        labels: [],
        aliases: [],
        connections: [],
        content: "",
        lore: "",
        updatedAt: 100,
      } as any),
      1000,
    );
    opfs.seedFile(
      ["vaults", "vault-b", "lore-only.md"],
      stringifyEntity({
        id: "lore-only",
        title: "Lore Only",
        type: "note",
        labels: [],
        aliases: [],
        connections: [],
        content: "",
        lore: "Hidden note.",
        updatedAt: 100,
      } as any),
      1000,
    );

    const listed = await listInactiveVaultEntities("vault-b", deps, undefined, {
      includeBodies: false,
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error("expected list");
    const hero = listed.value.get("hero")!;
    const empty = listed.value.get("empty")!;
    const loreOnly = listed.value.get("lore-only")!;
    expect(hero.contentLoaded).toBe(true);
    expect(hero.hasDescription).toBe(true);
    expect(Object.hasOwn(hero, "content")).toBe(false);
    expect(Object.hasOwn(hero, "lore")).toBe(false);
    expect(empty.hasDescription).toBe(false);
    expect(Object.hasOwn(empty, "content")).toBe(false);
    expect(loreOnly.hasDescription).toBe(true);
    expect(Object.hasOwn(loreOnly, "lore")).toBe(false);

    // With includeBodies: false, pending text edits never re-read OPFS bodies:
    // clearing content marks hasDescription undefined and contentLoaded false
    // (for audit_vault's bounded hydration), while non-empty gmOnlyLore sets
    // hasDescription: true without touching OPFS.
    await entityDb.appSettings.put({
      key: `${CHAT_BRIDGE_CHANGES_PREFIX}vault-b`,
      value: [
        {
          kind: "edit",
          requestId: "clear-content-1",
          payload: "{}",
          title: "Hero of B",
          before: {
            id: "hero",
            title: "Hero of B",
            content: "Belongs strictly to B.",
            gmOnlyLore: "B secret lore.",
            labels: ["beta"],
            aliases: [],
            parentId: null,
          },
          edit: {
            id: "hero",
            revision: "r",
            requestId: "clear-content-1",
            field: "content",
            body: "",
          },
        },
        {
          kind: "edit",
          requestId: "add-lore-1",
          payload: "{}",
          title: "Empty Entry",
          before: {
            id: "empty",
            title: "Empty Entry",
            content: "",
            gmOnlyLore: "",
            labels: [],
            aliases: [],
            parentId: null,
          },
          edit: {
            id: "empty",
            revision: "r",
            requestId: "add-lore-1",
            field: "gmOnlyLore",
            body: "Now described.",
          },
        },
      ],
      updatedAt: 1,
    });

    // Warm-cache all four files so the initial scan does 0 file.text() reads;
    // the pending text edits must trigger 0 extra reads and 0 extra dir walks.
    for (const [fileName, id, title] of [
      ["hero.md", "hero", "Hero of B"],
      ["castle.md", "castle", "Blackspire Keep"],
      ["empty.md", "empty", "Empty Entry"],
      ["lore-only.md", "lore-only", "Lore Only"],
    ] as const) {
      await entityDb.graphEntities.put({
        key: `vault-b:${fileName}`,
        vaultId: "vault-b",
        id,
        filePath: fileName,
        lastModified: 1000,
        title,
        type: "note",
        labels: [],
        aliases: [],
        connections: [],
        updatedAt: 100,
      } as any);
    }
    const baseGetDir = opfs.rootHandle.getDirectoryHandle.bind(opfs.rootHandle);
    let entriesCalls = 0;
    let fileTextCalls = 0;
    const wrapFileHandle = (
      handle: FileSystemFileHandle,
    ): FileSystemFileHandle => ({
      ...handle,
      getFile: async () => {
        const f = await handle.getFile();
        return {
          ...f,
          size: f.size,
          lastModified: f.lastModified,
          text: async () => {
            fileTextCalls++;
            return await f.text();
          },
        } as File;
      },
    });
    const instrumentedRoot: FileSystemDirectoryHandle = {
      ...opfs.rootHandle,
      getDirectoryHandle: async (name, opts) => {
        const dir = await baseGetDir(name, opts);
        if (name !== "vaults") return dir;
        const origVaultDir = dir.getDirectoryHandle.bind(dir);
        return {
          ...dir,
          getDirectoryHandle: async (vName, vOpts) => {
            const vDir = await origVaultDir(vName, vOpts);
            if (vName !== "vault-b") return vDir;
            const origGetFile = vDir.getFileHandle.bind(vDir);
            const origEntries = vDir.entries.bind(vDir);
            return {
              ...vDir,
              getFileHandle: async (fName, fOpts) =>
                wrapFileHandle(await origGetFile(fName, fOpts)),
              entries: async function* () {
                entriesCalls++;
                for await (const [entryName, entryHandle] of origEntries()) {
                  yield [
                    entryName,
                    entryHandle.kind === "file"
                      ? wrapFileHandle(entryHandle as FileSystemFileHandle)
                      : entryHandle,
                  ] as [string, FileSystemHandle];
                }
              },
            } as FileSystemDirectoryHandle;
          },
        } as FileSystemDirectoryHandle;
      },
    } as FileSystemDirectoryHandle;

    const withEdits = await listInactiveVaultEntities(
      "vault-b",
      { ...deps, getOpfsRoot: async () => instrumentedRoot },
      undefined,
      { maxExamined: 10, includeBodies: false },
    );
    expect(withEdits.ok).toBe(true);
    if (!withEdits.ok) throw new Error("expected list with edits");
    expect(entriesCalls).toBe(1);
    expect(fileTextCalls).toBe(0);
    expect(withEdits.value.get("hero")?.hasDescription).toBeUndefined();
    expect(withEdits.value.get("hero")?.contentLoaded).toBe(false);
    expect(Object.hasOwn(withEdits.value.get("hero")!, "content")).toBe(false);
    expect(withEdits.value.get("empty")?.hasDescription).toBe(true);
    expect(Object.hasOwn(withEdits.value.get("empty")!, "lore")).toBe(false);

    // Full read still sees hero's surviving lore when bounded hydration checks it.
    const hydratedHero = await readInactiveVaultEntity("vault-b", "hero", deps);
    expect(hydratedHero.ok).toBe(true);
    if (!hydratedHero.ok) throw new Error("expected hydrated hero");
    expect(hydratedHero.value?.content).toBe("");
    expect(hydratedHero.value?.lore).toBe("B secret lore.");

    // maxExamined is enforced BEFORE pending-change hydration even for includeBodies: true.
    await entityDb.appSettings.put({
      key: `${CHAT_BRIDGE_CHANGES_PREFIX}vault-b`,
      value: [
        {
          kind: "edit",
          requestId: "clear-content-2",
          payload: "{}",
          title: "Hero of B",
          before: {
            id: "hero",
            title: "Hero of B",
            content: "Belongs strictly to B.",
            gmOnlyLore: "B secret lore.",
            labels: ["beta"],
            aliases: [],
            parentId: null,
          },
          edit: {
            id: "hero",
            revision: "r",
            requestId: "clear-content-2",
            field: "content",
            body: "",
          },
        },
        {
          kind: "entry",
          id: "extra-pending",
          requestId: "create-extra",
          payload: "{}",
          title: "Extra Pending",
          command: {
            name: "create_entity",
            requestId: "create-extra",
            title: "Extra Pending",
            type: "note",
          },
        },
      ],
      updatedAt: 2,
    });
    entriesCalls = 0;
    fileTextCalls = 0;
    await expect(
      listInactiveVaultEntities(
        "vault-b",
        { ...deps, getOpfsRoot: async () => instrumentedRoot },
        undefined,
        { maxExamined: 4, includeBodies: true },
      ),
    ).rejects.toMatchObject({
      name: "VaultGraphAnalysisLimitError",
      resource: "entities",
      actual: 5,
      limit: 4,
    });
    expect(entriesCalls).toBe(1);
    expect(fileTextCalls).toBe(0);
  });

  it("throws VaultGraphAnalysisLimitError before calling file.text() when cold OPFS bytes exceed MAX_DIAGNOSTICS_OPFS_BYTES", async () => {
    const oversizedTextSpy = vi.fn(async () => "---\nid: huge\n---\nbody");
    const customRoot: FileSystemDirectoryHandle = {
      getDirectoryHandle: async (name: string) => {
        if (name === "vaults") {
          return {
            getDirectoryHandle: async () => ({
              entries: async function* () {
                yield [
                  "huge.md",
                  {
                    kind: "file",
                    name: "huge.md",
                    getFile: async () => ({
                      name: "huge.md",
                      size: MAX_DIAGNOSTICS_OPFS_BYTES + 1,
                      lastModified: 1000,
                      text: oversizedTextSpy,
                    }),
                  } as unknown as FileSystemFileHandle,
                ];
              },
            }),
          } as unknown as FileSystemDirectoryHandle;
        }
        throw makeNotFoundError(name);
      },
    } as unknown as FileSystemDirectoryHandle;

    await expect(
      listInactiveVaultEntities(
        "vault-b",
        { ...deps, getOpfsRoot: async () => customRoot },
        undefined,
        { includeBodies: false },
      ),
    ).rejects.toMatchObject({
      name: "VaultGraphAnalysisLimitError",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: MAX_DIAGNOSTICS_OPFS_BYTES + 1,
      limit: MAX_DIAGNOSTICS_OPFS_BYTES,
    });
    expect(oversizedTextSpy).not.toHaveBeenCalled();
    expect(VaultGraphAnalysisLimitError).toBeDefined();
  });

  it("rejects fresh cached rows when cumulative OPFS bytes exceed MAX_DIAGNOSTICS_OPFS_BYTES before loading or projecting the over-budget cache row", async () => {
    const textSpy = vi.fn(async () => "---\nid: part\n---\nbody");
    await entityDb.graphEntities.bulkPut([
      {
        vaultId: "vault-b",
        id: "part-1",
        filePath: "part-1.md",
        lastModified: 1000,
        title: "Part One",
        type: "note",
        labels: [],
        aliases: [],
        connections: [],
        updatedAt: 100,
      } as any,
      {
        vaultId: "vault-b",
        id: "part-2",
        filePath: "part-2.md",
        lastModified: 1000,
        title: "Part Two",
        type: "note",
        labels: [],
        aliases: [],
        connections: [],
        updatedAt: 100,
      } as any,
    ]);

    const customRoot: FileSystemDirectoryHandle = {
      getDirectoryHandle: async (name: string) => {
        if (name === "vaults") {
          return {
            getDirectoryHandle: async () => ({
              entries: async function* () {
                yield [
                  "part-1.md",
                  {
                    kind: "file",
                    name: "part-1.md",
                    getFile: async () => ({
                      name: "part-1.md",
                      size: MAX_DIAGNOSTICS_OPFS_BYTES - 10,
                      lastModified: 1000,
                      text: textSpy,
                    }),
                  } as unknown as FileSystemFileHandle,
                ];
                yield [
                  "part-2.md",
                  {
                    kind: "file",
                    name: "part-2.md",
                    getFile: async () => ({
                      name: "part-2.md",
                      size: 20,
                      lastModified: 1000,
                      text: textSpy,
                    }),
                  } as unknown as FileSystemFileHandle,
                ];
              },
            }),
          } as unknown as FileSystemDirectoryHandle;
        }
        throw makeNotFoundError(name);
      },
    } as unknown as FileSystemDirectoryHandle;

    const whereSpy = vi.spyOn(entityDb.graphEntities, "where");
    const projectSpy = vi.spyOn(cacheMapping, "toCachedGraphEntity");
    try {
      await expect(
        listInactiveVaultEntities(
          "vault-b",
          { ...deps, getOpfsRoot: async () => customRoot },
          undefined,
          { includeBodies: false },
        ),
      ).rejects.toMatchObject({
        name: "VaultGraphAnalysisLimitError",
        errorCode: "vault_too_large",
        resource: "entities",
        actual: MAX_DIAGNOSTICS_OPFS_BYTES + 10,
        limit: MAX_DIAGNOSTICS_OPFS_BYTES,
      });

      expect(whereSpy).toHaveBeenCalledTimes(1);
      expect(whereSpy).toHaveBeenCalledWith("[vaultId+filePath]");
      expect(whereSpy).not.toHaveBeenCalledWith("vaultId");
      expect(projectSpy).toHaveBeenCalledTimes(1);
      expect(projectSpy.mock.calls[0]?.[0]?.id).toBe("part-1");
      expect(textSpy).not.toHaveBeenCalled();
    } finally {
      whereSpy.mockRestore();
      projectSpy.mockRestore();
    }
  });

  it("rejects fresh cached rows whose cumulative connections exceed MAX_GRAPH_ANALYSIS_EXAMINED_EDGES before toCachedGraphEntity projects them", async () => {
    const textSpy = vi.fn(async () => "---\nid: hub\n---\nbody");
    await entityDb.graphEntities.bulkPut([
      {
        vaultId: "vault-b",
        id: "hub-a",
        filePath: "hub-a.md",
        lastModified: 1000,
        title: "Hub A",
        type: "note",
        labels: [],
        aliases: [],
        connections: [
          { target: "hub-b", type: "link" },
          { target: "hero", type: "link" },
        ],
        updatedAt: 100,
      } as any,
      {
        vaultId: "vault-b",
        id: "hub-b",
        filePath: "hub-b.md",
        lastModified: 1000,
        title: "Hub B",
        type: "note",
        labels: [],
        aliases: [],
        connections: Array.from(
          { length: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES },
          () => ({ target: "hub-a", type: "link" }),
        ),
        updatedAt: 100,
      } as any,
    ]);

    const customRoot: FileSystemDirectoryHandle = {
      getDirectoryHandle: async (name: string) => {
        if (name === "vaults") {
          return {
            getDirectoryHandle: async () => ({
              entries: async function* () {
                yield [
                  "hub-a.md",
                  {
                    kind: "file",
                    name: "hub-a.md",
                    getFile: async () => ({
                      name: "hub-a.md",
                      size: 100,
                      lastModified: 1000,
                      text: textSpy,
                    }),
                  } as unknown as FileSystemFileHandle,
                ];
                yield [
                  "hub-b.md",
                  {
                    kind: "file",
                    name: "hub-b.md",
                    getFile: async () => ({
                      name: "hub-b.md",
                      size: 100,
                      lastModified: 1000,
                      text: textSpy,
                    }),
                  } as unknown as FileSystemFileHandle,
                ];
              },
            }),
          } as unknown as FileSystemDirectoryHandle;
        }
        throw makeNotFoundError(name);
      },
    } as unknown as FileSystemDirectoryHandle;

    const projectSpy = vi.spyOn(cacheMapping, "toCachedGraphEntity");
    try {
      await expect(
        listInactiveVaultEntities(
          "vault-b",
          { ...deps, getOpfsRoot: async () => customRoot },
          undefined,
          { includeBodies: false },
        ),
      ).rejects.toMatchObject({
        name: "VaultGraphAnalysisLimitError",
        errorCode: "vault_too_large",
        resource: "edges",
        actual: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES + 2,
        limit: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
      });

      expect(projectSpy).toHaveBeenCalledTimes(1);
      expect(projectSpy.mock.calls[0]?.[0]?.id).toBe("hub-a");
      expect(textSpy).not.toHaveBeenCalled();
    } finally {
      projectSpy.mockRestore();
    }
  });

  it("sanitizes malformed metadata.connections entries at the OPFS parse boundary", async () => {
    const raw = `---
id: malformed
title: Malformed Links
type: note
connections:
  - null
  - 42
  - target: ""
  - target: valid-target
    type: ally
---
Body text.
`;
    opfs.seedFile(["vaults", "vault-b", "malformed.md"], raw, 1000);
    const readRes = await readInactiveVaultEntity("vault-b", "malformed", deps);
    expect(readRes.ok).toBe(true);
    if (!readRes.ok || !readRes.value) throw new Error("expected entity");
    expect(readRes.value.connections).toEqual([
      { target: "valid-target", type: "ally" },
    ]);
  });

  it("falls back to filename title and default type when YAML metadata has non-string title or type", async () => {
    const raw = `---
id: numeric-title
title: 12345
type: 99
---
Body text.
`;
    opfs.seedFile(["vaults", "vault-b", "numeric-title.md"], raw, 1000);
    const readRes = await readInactiveVaultEntity(
      "vault-b",
      "numeric-title",
      deps,
    );
    expect(readRes.ok).toBe(true);
    if (!readRes.ok || !readRes.value) throw new Error("expected entity");
    expect(readRes.value.title).toBe("numeric-title");
    expect(readRes.value.type).toBe("note");
  });

  it("skips Dexie entityContent fallback and enforces UTF-8 byte limits when maxBytes is set", async () => {
    opfs.seedFile(["vaults", "vault-b", "cached-only.md"], "placeholder", 1000);
    const baseGetDir = opfs.rootHandle.getDirectoryHandle.bind(opfs.rootHandle);
    const failingTextRoot: FileSystemDirectoryHandle = {
      ...opfs.rootHandle,
      getDirectoryHandle: async (name, opts) => {
        const dir = await baseGetDir(name, opts);
        if (name !== "vaults") return dir;
        const origVaultDir = dir.getDirectoryHandle.bind(dir);
        return {
          ...dir,
          getDirectoryHandle: async (vName, vOpts) => {
            const vDir = await origVaultDir(vName, vOpts);
            if (vName !== "vault-b") return vDir;
            const origGetFile = vDir.getFileHandle.bind(vDir);
            const origEntries = vDir.entries.bind(vDir);
            const wrapFailing = (
              fh: FileSystemFileHandle,
              fName: string,
            ): FileSystemFileHandle =>
              fName === "cached-only.md"
                ? ({
                    ...fh,
                    getFile: async () =>
                      ({
                        name: "cached-only.md",
                        size: 50,
                        lastModified: 1000,
                        text: async () => {
                          throw new Error("OPFS read failed");
                        },
                      }) as unknown as File,
                  } as FileSystemFileHandle)
                : fh;
            return {
              ...vDir,
              getFileHandle: async (fName, fOpts) =>
                wrapFailing(await origGetFile(fName, fOpts), fName),
              entries: async function* () {
                for await (const [entryName, entryHandle] of origEntries()) {
                  yield [
                    entryName,
                    entryHandle.kind === "file"
                      ? wrapFailing(
                          entryHandle as FileSystemFileHandle,
                          entryName,
                        )
                      : entryHandle,
                  ] as [string, FileSystemHandle];
                }
              },
            } as FileSystemDirectoryHandle;
          },
        } as FileSystemDirectoryHandle;
      },
    } as FileSystemDirectoryHandle;

    await entityDb.graphEntities.put({
      key: "vault-b:cached-only.md",
      vaultId: "vault-b",
      id: "cached-only",
      filePath: "cached-only.md",
      lastModified: 1000,
      title: "Cached Only",
      type: "note",
      labels: [],
      aliases: [],
      connections: [],
      updatedAt: 100,
    } as any);
    await entityDb.entityContent.put({
      vaultId: "vault-b",
      entityId: "cached-only",
      content: "x".repeat(500),
      lore: "",
    });
    const testDeps = { ...deps, getOpfsRoot: async () => failingTextRoot };
    const getSpy = vi.spyOn(entityDb.entityContent, "get");
    try {
      const bounded = await readInactiveVaultEntity(
        "vault-b",
        "cached-only",
        testDeps,
        undefined,
        { maxBytes: 250 },
      );
      expect(bounded).toEqual({ ok: true, value: null });
      expect(getSpy).not.toHaveBeenCalled();

      // Unbounded read still falls back to Dexie entityContent.
      const unbounded = await readInactiveVaultEntity(
        "vault-b",
        "cached-only",
        testDeps,
      );
      expect(unbounded).toMatchObject({
        ok: true,
        value: { id: "cached-only", content: "x".repeat(500) },
      });
      expect(getSpy).toHaveBeenCalledTimes(1);
    } finally {
      getSpy.mockRestore();
    }

    // UTF-8 byte length check on pending overlay: 60 emoji -> UTF-16 .length=120 (+14=134 <= 250), UTF-8=240 (+14=254 > 250).
    const emojiText = "😀".repeat(60);
    await entityDb.appSettings.put({
      key: `${CHAT_BRIDGE_CHANGES_PREFIX}vault-b`,
      value: [
        {
          kind: "edit",
          requestId: "utf8-edit-1",
          payload: "{}",
          title: "Hero of B",
          before: {
            id: "hero",
            title: "Hero of B",
            content: "Belongs strictly to B.",
            gmOnlyLore: "B secret lore.",
            labels: ["beta"],
            aliases: [],
            parentId: null,
          },
          edit: {
            id: "hero",
            revision: "r",
            requestId: "utf8-edit-1",
            field: "content",
            body: emojiText,
          },
        },
      ],
      updatedAt: 1,
    });
    await expect(
      readInactiveVaultEntity("vault-b", "hero", deps, undefined, {
        maxBytes: 250,
      }),
    ).rejects.toMatchObject({
      name: "VaultGraphAnalysisLimitError",
      actual:
        new TextEncoder().encode(emojiText).byteLength +
        new TextEncoder().encode("B secret lore.").byteLength,
      limit: 250,
    });
  });

  it("skips fallback OPFS directory scan on bounded readInactiveVaultEntity when missing from index and default path", async () => {
    opfs.seedFile(
      ["vaults", "vault-b", "nested", "sub-entity.md"],
      stringifyEntity({
        id: "sub-entity",
        title: "Subdirectory Entity",
        type: "note",
        labels: [],
        aliases: [],
        connections: [],
        content: "Stored in a subdirectory.",
        lore: "",
        updatedAt: 100,
      } as any),
      1000,
    );
    opfs.seedFile(
      ["vaults", "vault-b", "nested", "other.md"],
      stringifyEntity({
        id: "other",
        title: "Other Nested",
        type: "note",
        labels: [],
        aliases: [],
        connections: [],
        content: "Unrelated nested note.",
        lore: "",
        updatedAt: 100,
      } as any),
      1000,
    );

    let entriesCalls = 0;
    const textReadFiles: string[] = [];
    const wrapDirSpy = (
      dir: FileSystemDirectoryHandle,
    ): FileSystemDirectoryHandle => {
      const origGetDir = dir.getDirectoryHandle.bind(dir);
      const origGetFile = dir.getFileHandle.bind(dir);
      const origEntries = dir.entries.bind(dir);
      const wrapFileSpy = (
        fh: FileSystemFileHandle,
        name: string,
      ): FileSystemFileHandle => ({
        ...fh,
        getFile: async () => {
          const f = await fh.getFile();
          return {
            ...f,
            size: f.size,
            lastModified: f.lastModified,
            text: async () => {
              textReadFiles.push(name);
              return await f.text();
            },
          } as File;
        },
      });
      return {
        ...dir,
        getDirectoryHandle: async (name, opts) =>
          wrapDirSpy(await origGetDir(name, opts)),
        getFileHandle: async (name, opts) =>
          wrapFileSpy(await origGetFile(name, opts), name),
        entries: async function* () {
          entriesCalls++;
          for await (const [entryName, entryHandle] of origEntries()) {
            yield [
              entryName,
              entryHandle.kind === "directory"
                ? wrapDirSpy(entryHandle as FileSystemDirectoryHandle)
                : wrapFileSpy(entryHandle as FileSystemFileHandle, entryName),
            ] as [string, FileSystemHandle];
          }
        },
      } as FileSystemDirectoryHandle;
    };

    const bounded = await readInactiveVaultEntity(
      "vault-b",
      "sub-entity",
      { ...deps, getOpfsRoot: async () => wrapDirSpy(opfs.rootHandle) },
      undefined,
      { maxBytes: 1024 },
    );
    expect(bounded).toEqual({ ok: true, value: null });
    expect(entriesCalls).toBe(0);
    expect(textReadFiles).toEqual([]);

    // Contrast: an unbounded read still falls back to OPFS scan and finds it.
    const unbounded = await readInactiveVaultEntity(
      "vault-b",
      "sub-entity",
      deps,
    );
    expect(unbounded).toMatchObject({
      ok: true,
      value: {
        id: "sub-entity",
        title: "Subdirectory Entity",
        content: "Stored in a subdirectory.",
      },
    });
  });
});
