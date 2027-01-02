import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (globalThis as any).$state = (v: unknown) => v;
  (globalThis as any).$state.raw = (v: unknown) => v;
  (globalThis as any).$state.snapshot = (v: unknown) => v;
});

import {
  VaultGraphAnalysisLimitError,
  type GrantRegistryState,
  type RequestEnvelope,
} from "schema";
import { revisionOfScoped } from "chat-bridge-engine";
import { answerCommand } from "chat-bridge-engine/src/answer";
import { edgeRefsOf, edgeTokensOf } from "chat-bridge-engine/src/edges";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_GRANTS_KEY,
} from "#lib/config/chat-bridge.js";
import { entityEditingRegistry } from "#lib/stores/entity-editing-registry.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { getDB, type VaultRecord } from "#lib/utils/idb.js";
import { stringifyEntity } from "#lib/utils/markdown.js";
import { cacheService } from "./cache.svelte";
import {
  InactiveVaultAccessProvider,
  refuseForegroundOnlyImageOperation,
} from "./chat-bridge-inactive-source";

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
  let tick = 20_000;
  const rootNode: MockNode = {
    kind: "directory",
    content: "",
    lastModified: tick,
    children: new Map(),
  };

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
        let child = node.children.get(childName);
        if (!child) {
          if (!create) throw makeNotFoundError(`Missing dir ${childName}`);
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
          if (!create) throw makeNotFoundError(`Missing file ${childName}`);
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
      entries: async function* () {
        for (const [k, v] of node.children.entries()) {
          yield [
            k,
            v.kind === "directory" ? wrapDir(k, v) : wrapFile(k, v),
          ] as [string, FileSystemHandle];
        }
      },
    }) as unknown as FileSystemDirectoryHandle;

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

  return { rootHandle: wrapDir("", rootNode), rootNode, seedFile };
}

function makeRegistry(
  now: number,
  overrides?: Partial<GrantRegistryState["grants"]["g-b"]>,
): GrantRegistryState {
  return {
    schemaVersion: 1,
    migratedFromLegacy: false,
    syncVersion: 1,
    connections: {
      c1: {
        connectionId: "c1",
        sessionKey: "c1.secret",
        clientId: "client-1",
        clientName: "ChatGPT",
        oauthScopeCeiling: "read_write",
        createdAt: now - 10_000,
        expiresAt: now + 60_000,
        version: 1,
      },
    },
    grants: {
      "g-b": {
        grantId: "g-b",
        connectionId: "c1",
        vaultId: "vault-b",
        scope: "read_write",
        createdAt: now - 10_000,
        updatedAt: now - 10_000,
        expiresAt: now + 60_000,
        consentVersion: 1,
        imagesConsented: true,
        version: 1,
        ...overrides,
      },
    },
  };
}

function makeEnvelope(
  now: number,
  vaultId = "vault-b",
  scope: "read" | "read_write" = "read_write",
): RequestEnvelope {
  return {
    contractVersion: 2,
    requestId: "req-1",
    connectionId: "c1",
    clientId: "client-1",
    grantId: "g-b",
    vaultId,
    scope,
    expectedVaultId: vaultId,
    grantVersion: 1,
    admittedAt: now - 500,
    expiresAt: now + 60_000,
  };
}

describe("InactiveVaultAccessProvider contract", () => {
  let opfs: ReturnType<typeof createMockOpfs>;
  let now: number;
  let multiVaultEnabled: boolean;
  let activeVaultId: string | null;
  let folderHandles: Map<string, FileSystemDirectoryHandle>;
  let provider: InactiveVaultAccessProvider;

  beforeEach(async () => {
    now = Date.now();
    multiVaultEnabled = true;
    activeVaultId = "vault-a";
    folderHandles = new Map();
    opfs = createMockOpfs();

    const db = await getDB();
    const recordA: VaultRecord = {
      id: "vault-a",
      name: "Active Vault A",
      createdAt: 1,
      lastOpenedAt: 1,
      entityCount: 1,
    };
    const recordB: VaultRecord = {
      id: "vault-b",
      name: "Inactive Vault B",
      createdAt: 1,
      lastOpenedAt: 1,
      entityCount: 2,
    };
    const recordSecret: VaultRecord = {
      id: "vault-ungranted",
      name: "Secret Ungranted Vault",
      createdAt: 1,
      lastOpenedAt: 1,
      entityCount: 0,
    };
    await db.put("vaults", recordA);
    await db.put("vaults", recordB);
    await db.put("vaults", recordSecret);

    const heroA = {
      id: "hero",
      title: "Hero A",
      type: "character",
      labels: ["a-only"],
      aliases: [],
      connections: [],
      content: "Silvermoon A hero",
      lore: "Vault A secret",
      visibility: "visible" as const,
      _path: ["hero.md"],
      updatedAt: 100,
    };
    const heroB = {
      id: "hero",
      title: "Hero B",
      type: "character",
      labels: ["b-only"],
      aliases: ["Wanderer"],
      connections: [{ target: "keep", type: "guards" }],
      content: "Vault B hero chronicle",
      lore: "Vault B hero lore",
      visibility: "visible" as const,
      image: "images/hero-b.webp",
      _path: ["hero.md"],
      updatedAt: 100,
    };
    const keepB = {
      id: "keep",
      title: "Iron Keep",
      type: "location",
      labels: ["hidden"],
      aliases: [],
      connections: [],
      content: "Hidden keep",
      lore: "Keep secret",
      visibility: "hidden" as const,
      _path: ["keep.md"],
      updatedAt: 100,
    };

    opfs.seedFile(
      ["vaults", "vault-a", "hero.md"],
      stringifyEntity(heroA as any),
    );
    opfs.seedFile(
      ["vaults", "vault-b", "hero.md"],
      stringifyEntity(heroB as any),
    );
    opfs.seedFile(
      ["vaults", "vault-b", "keep.md"],
      stringifyEntity(keepB as any),
    );
    opfs.seedFile(
      ["vaults", "vault-b", ".codex", "config.json"],
      JSON.stringify({ defaultVisibility: "visible" }),
    );
    opfs.seedFile(
      ["vaults", "vault-ungranted", "secret.md"],
      stringifyEntity({ ...heroA, id: "secret", title: "Secret" } as any),
    );

    await cacheService.set("vault-a:hero.md", 100, heroA as any);
    await cacheService.set("vault-b:hero.md", 100, heroB as any);
    await cacheService.set("vault-b:keep.md", 100, keepB as any);

    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: now,
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(now),
      updatedAt: now,
    });

    provider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => opfs.rootHandle,
      getFolderHandle: async (id) => folderHandles.get(id),
      getActiveVaultId: () => activeVaultId,
      locks: null,
      now: () => now,
    });
  });

  afterEach(async () => {
    cacheService.invalidatePreload();
    await Promise.all(entityDb.tables.map((t) => t.clear()));
    const db = await getDB();
    await db.clear("vaults");
    await db.clear("settings");
  });

  it("reports availability across ready, ungranted, ai_disabled, deleted, and permission_required states", async () => {
    expect(await provider.getAvailability("vault-b")).toEqual({
      vaultId: "vault-b",
      displayName: "Inactive Vault B",
      availability: "ready",
    });

    // Ungranted vault never leaks displayName
    expect(await provider.getAvailability("vault-ungranted")).toMatchObject({
      vaultId: "vault-ungranted",
      displayName: null,
      availability: "unavailable",
    });

    // AI disabled pauses access
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: true,
      updatedAt: now,
    });
    expect(await provider.getAvailability("vault-b")).toMatchObject({
      vaultId: "vault-b",
      displayName: null,
      availability: "paused",
    });

    // Restore AI enabled, then delete vault-b record
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: now,
    });
    const db = await getDB();
    await db.delete("vaults", "vault-b");
    expect(await provider.getAvailability("vault-b")).toMatchObject({
      vaultId: "vault-b",
      displayName: null,
      availability: "deleted",
    });

    // Restore vault record, remove OPFS dir, add locked folderHandle -> permission_required
    await db.put("vaults", {
      id: "vault-b",
      name: "Inactive Vault B",
      createdAt: 1,
      lastOpenedAt: 1,
      entityCount: 2,
    });
    const vaultsNode = opfs.rootNode.children.get("vaults")!;
    vaultsNode.children.delete("vault-b");
    folderHandles.set("vault-b", {
      queryPermission: async () => "prompt",
    } as unknown as FileSystemDirectoryHandle);

    expect(await provider.getAvailability("vault-b")).toMatchObject({
      vaultId: "vault-b",
      displayName: "Inactive Vault B",
      availability: "permission_required",
    });
  });

  it("rejects disabled multi-vault flag, ungranted, revoked, and expired envelopes", async () => {
    const env = makeEnvelope(now);

    multiVaultEnabled = false;
    expect(await provider.openScopedSource(env)).toBeNull();
    multiVaultEnabled = true;

    expect(
      await provider.openScopedSource(makeEnvelope(now, "vault-ungranted")),
    ).toBeNull();

    // Expired envelope
    expect(
      await provider.openScopedSource({ ...env, expiresAt: now - 1 }),
    ).toBeNull();

    // Revoked grant in registry
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(now, {
        revokedAt: now - 5,
        revokedReason: "user_revoked",
      }),
      updatedAt: now,
    });
    expect(await provider.openScopedSource(env)).toBeNull();
  });

  it("serves vault-scoped reads, search, connections, labels, and image metadata while omitting write handlers on read grants", async () => {
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(now, { scope: "read" }),
      updatedAt: now,
    });

    const opened = await provider.openScopedSource(
      makeEnvelope(now, "vault-b", "read"),
    );
    expect(opened).not.toBeNull();
    if (!opened) throw new Error("expected opened source");

    expect(opened.commitNote).toBeUndefined();
    expect(opened.commitLabels).toBeUndefined();
    expect(opened.commitMove).toBeUndefined();
    expect(opened.createRecord).toBeUndefined();

    expect(opened.source.activeVaultId()).toBe("vault-b");
    const hero = await opened.source.readNote("hero");
    expect(hero).toMatchObject({
      id: "hero",
      title: "Hero B",
      content: "Vault B hero chronicle",
      lore: "Vault B hero lore",
      hidden: false,
      hasImage: true,
      imageCount: 1,
    });
    const found = await opened.source.findNotes("chronicle", 10);
    expect(found).toEqual(["hero"]);
    expect(await opened.source.findNotes("Silvermoon", 10)).toEqual([]);

    const labels = await opened.source.listLabels?.();
    expect(labels).toEqual([
      { label: "b-only", count: 1, hiddenCount: 0 },
      { label: "hidden", count: 1, hiddenCount: 1 },
    ]);

    expect(opened.source.connectionsOf("hero")).toEqual([
      expect.objectContaining({
        id: "keep",
        title: "Iron Keep",
        direction: "to",
        relation: "guards",
        hidden: true,
      }),
    ]);

    const images = await opened.source.readEntityImages?.("hero");
    expect(images).toMatchObject({
      id: "hero",
      image: "images/hero-b.webp",
      hidden: false,
    });

    opened.release();
    expect(opened.source.activeVaultId()).toBeNull();
    expect(await opened.source.readNote("hero")).toBeNull();
  });

  it("changes one relationship, and shows it to the next read", async () => {
    const opened = await provider.openScopedSource(
      makeEnvelope(now, "vault-b", "read_write"),
    );
    if (!opened?.commitRelationship) throw new Error("expected writable");
    const [{ edge }] = edgeRefsOf("hero", [{ target: "keep", type: "guards" }]);
    const command = {
      name: "update_relationship" as const,
      requestId: "rel-1",
      sourceId: "hero",
      targetId: "keep",
      ...(await edgeTokensOf(edge)),
      relation: "enemy",
    };
    await opened.source.listLabels?.();
    expect(opened.source.connectionsOf("hero")).toMatchObject([
      { relation: "guards" },
    ]);
    expect(await opened.commitRelationship(command, () => true)).toMatchObject({
      status: "saved",
      relation: "enemy",
    });
    await opened.source.listLabels?.();
    expect(opened.source.connectionsOf("hero")).toMatchObject([
      { relation: "enemy" },
    ]);
    opened.release();
    expect(await opened.commitRelationship(command, () => true)).toEqual({
      status: "unavailable",
    });
  });

  it.each(["the request ends", "the vault is released"])(
    "leaves a relationship alone when %s while it works",
    async (event) => {
      const env = makeEnvelope(now, "vault-b", "read_write");
      const opened = await provider.openScopedSource(env);
      if (!opened?.commitRelationship) throw new Error("expected writable");
      const links = [{ target: "keep", type: "guards" }];
      const tokens = await edgeTokensOf(edgeRefsOf("hero", links)[0].edge);
      let isCurrent = true;
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      const spy = vi
        .spyOn(crypto.subtle, "digest")
        .mockImplementation((...args) => {
          if (event === "the request ends") isCurrent = false;
          else opened.release();
          return digest(...args);
        });
      const answer = await opened.commitRelationship(
        {
          name: "delete_relationship",
          requestId: "rel-2",
          sourceId: "hero",
          targetId: "keep",
          ...tokens,
        },
        () => isCurrent,
      );
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
      expect(answer).toEqual({ status: "unavailable" });

      const again = await provider.openScopedSource(env);
      await again!.source.listLabels?.();
      expect(again!.source.connectionsOf("hero")).toMatchObject([
        { relation: "guards" },
      ]);
    },
  );

  it("aborts mid-flight writes on revocation and respects entityEditingRegistry only for activeVaultId", async () => {
    const env = makeEnvelope(now, "vault-b", "read_write");
    const opened = await provider.openScopedSource(env);
    if (!opened || !opened.commitNote) throw new Error("expected writable");

    const hero = await opened.source.readNote("hero");
    if (!hero) throw new Error("expected hero");
    const rev = await revisionOfScoped("vault-b", hero);
    const snapshot = {
      id: hero.id,
      title: hero.title,
      content: hero.content,
      gmOnlyLore: hero.lore,
      labels: hero.labels,
      parentId: hero.parentId ?? null,
    };

    // Editing "hero" in vault-a does NOT block writing "hero" in inactive vault-b
    const releaseAEdit = entityEditingRegistry.begin("hero");
    const savedWhileAEditing = await opened.commitNote(
      snapshot,
      {
        id: "hero",
        revision: rev,
        requestId: "edit-1",
        field: "content",
        body: "Saved while vault A edits hero.",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(savedWhileAEditing).toBe("saved");

    // When activeVaultId matches envelope.vaultId ("vault-b"), editing blocks the write
    activeVaultId = "vault-b";
    const heroAfter = await opened.source.readNote("hero");
    const rev2 = await revisionOfScoped("vault-b", heroAfter!);
    const blockedByEdit = await opened.commitNote(
      { ...snapshot, content: "Saved while vault A edits hero." },
      {
        id: "hero",
        revision: rev2,
        requestId: "edit-2",
        field: "content",
        body: "Blocked by active edit.",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(blockedByEdit).toBe("editing");
    releaseAEdit();
    activeVaultId = "vault-a";

    // Revoke grant mid-flight -> commitNote aborts before writing
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(now, {
        revokedAt: now,
        revokedReason: "user_revoked",
      }),
      updatedAt: now,
    });
    const abortedAfterRevoke = await opened.commitNote(
      { ...snapshot, content: "Saved while vault A edits hero." },
      {
        id: "hero",
        revision: rev2,
        requestId: "edit-3",
        field: "content",
        body: "Should never land",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(abortedAfterRevoke).toBe("unavailable");
    expect(await opened.source.readNote("hero")).toBeNull();
  });

  it("retains foreground-required refusal for image mutations and exports when inactive", async () => {
    const opened = await provider.openScopedSource(
      makeEnvelope(now, "vault-b", "read_write"),
    );
    expect(opened).not.toBeNull();
    // VaultAccessProvider intentionally omits foreground-only image handlers on inactive sources.
    expect("commitEntityImage" in opened!).toBe(false);
    expect("readEntityImageForExport" in opened!).toBe(false);

    for (const op of [
      "request_image_transfer_direct",
      "add_entity_image",
      "update_entity_image",
      "detach_entity_image",
      "get_entity_image_preview",
      "export_entity_image",
      "get_map_preview",
      "export_map_image",
      "stage_map_image_export",
    ] as const) {
      expect(refuseForegroundOnlyImageOperation("vault-b", op)).toMatchObject({
        status: "unavailable",
        errorCode: "tab_offline",
        reason: "foreground_required",
        vaultId: "vault-b",
        operation: op,
      });
    }
    opened?.release();
  });

  it("enforces sessionKey isolation so a connection cannot use another connection's stronger grant", async () => {
    const registry: GrantRegistryState = {
      schemaVersion: 1,
      migratedFromLegacy: false,
      syncVersion: 1,
      connections: {
        c1: {
          connectionId: "c1",
          sessionKey: "c1.secret",
          clientId: "client-1",
          clientName: "ChatGPT",
          oauthScopeCeiling: "read",
          createdAt: now - 10_000,
          expiresAt: now + 60_000,
          version: 1,
        },
        c2: {
          connectionId: "c2",
          sessionKey: "c2.secret",
          clientId: "client-2",
          clientName: "Claude",
          oauthScopeCeiling: "read_write",
          createdAt: now - 10_000,
          expiresAt: now + 60_000,
          version: 1,
        },
      },
      grants: {
        "g-read": {
          grantId: "g-read",
          connectionId: "c1",
          vaultId: "vault-b",
          scope: "read",
          createdAt: now - 10_000,
          updatedAt: now - 10_000,
          expiresAt: now + 60_000,
          consentVersion: 1,
          imagesConsented: false,
          version: 1,
        },
        "g-write": {
          grantId: "g-write",
          connectionId: "c2",
          vaultId: "vault-b",
          scope: "read_write",
          createdAt: now - 10_000,
          updatedAt: now - 10_000,
          expiresAt: now + 60_000,
          consentVersion: 1,
          imagesConsented: true,
          version: 1,
        },
      },
    };
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: registry,
      updatedAt: now,
    });

    let activeSessionKey: string | null = "c1.secret";
    const isolatedProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => opfs.rootHandle,
      getActiveVaultId: () => activeVaultId,
      getSessionKey: () => activeSessionKey,
      locks: null,
      now: () => now,
    });

    // c1 attempting to use c2's read_write grant is rejected
    const forgedEnvelope: RequestEnvelope = {
      ...makeEnvelope(now, "vault-b", "read_write"),
      connectionId: "c2",
      clientId: "client-2",
      grantId: "g-write",
    };
    expect(await isolatedProvider.openScopedSource(forgedEnvelope)).toBeNull();

    // c2 using its own grant succeeds, then fails mid-flight if active sessionKey rotates
    activeSessionKey = "c2.secret";
    const opened = await isolatedProvider.openScopedSource(forgedEnvelope);
    expect(opened?.commitNote).toBeDefined();
    const hero = await opened!.source.readNote("hero");
    const rev = await revisionOfScoped("vault-b", hero!);
    activeSessionKey = "c1.secret";
    const writeAfterSwitch = await opened!.commitNote!(
      {
        id: hero!.id,
        title: hero!.title,
        content: hero!.content,
        gmOnlyLore: hero!.lore,
        labels: hero!.labels,
        parentId: hero!.parentId ?? null,
      },
      {
        id: "hero",
        revision: rev,
        requestId: "edit-session-switch",
        field: "content",
        body: "Should be rejected after session key change",
        expectedVaultId: "vault-b",
      },
      () => true,
    );
    expect(writeAfterSwitch).toBe("unavailable");
    opened?.release();
  });

  it("defers full OPFS vault enumeration until listNotes or listLabels is called", async () => {
    const entriesSpy = vi.fn();
    const originalGetDir = opfs.rootHandle.getDirectoryHandle.bind(
      opfs.rootHandle,
    );
    const instrumentedRoot: FileSystemDirectoryHandle = {
      ...opfs.rootHandle,
      getDirectoryHandle: async (name, opts) => {
        const dir = await originalGetDir(name, opts);
        if (name !== "vaults") return dir;
        const origVaultDir = dir.getDirectoryHandle.bind(dir);
        return {
          ...dir,
          getDirectoryHandle: async (vName, vOpts) => {
            const vDir = await origVaultDir(vName, vOpts);
            const origEntries = vDir.entries.bind(vDir);
            return {
              ...vDir,
              entries: async function* () {
                entriesSpy(vName);
                yield* origEntries();
              },
            } as FileSystemDirectoryHandle;
          },
        } as FileSystemDirectoryHandle;
      },
    } as FileSystemDirectoryHandle;

    const lazyProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => instrumentedRoot,
      getActiveVaultId: () => activeVaultId,
      locks: null,
      now: () => now,
    });

    const opened = await lazyProvider.openScopedSource(
      makeEnvelope(now, "vault-b", "read"),
    );
    expect(opened).not.toBeNull();
    // Opening the scoped source and reading a single entity must not enumerate OPFS
    expect(entriesSpy).not.toHaveBeenCalled();
    const hero = await opened!.source.readNote("hero");
    expect(hero?.title).toBe("Hero B");
    expect(entriesSpy).not.toHaveBeenCalled();

    // Unfiltered alias search via answerCommand uses graphEntities index without enumerating OPFS
    const env = makeEnvelope(now, "vault-b", "read");
    const grant = { vaultId: "vault-b", expiresAt: now + 60_000 };
    const aliasReply = JSON.parse(
      (await answerCommand(
        {
          name: "search_entities",
          value: JSON.stringify({ query: "Wanderer" }),
          envelope: env,
        },
        grant,
        opened!.source,
        () => now,
      ))!,
    );
    expect(aliasReply.vaultId).toBe("vault-b");
    expect(aliasReply.results).toHaveLength(1);
    expect(aliasReply.results[0]).toMatchObject({
      id: "hero",
      title: "Hero B",
      matchedBy: "alias",
      matchedAlias: "Wanderer",
    });
    expect(entriesSpy).not.toHaveBeenCalled();

    // Cross-vault content does not leak from vault-a and still avoids OPFS scan
    const crossVaultReply = JSON.parse(
      (await answerCommand(
        {
          name: "search_entities",
          value: JSON.stringify({ query: "Silvermoon" }),
          envelope: env,
        },
        grant,
        opened!.source,
        () => now,
      ))!,
    );
    expect(crossVaultReply.results).toEqual([]);
    expect(entriesSpy).not.toHaveBeenCalled();

    // Calling listNotes triggers a single lazy scan, memoized across listLabels
    const notes = await opened!.source.listNotes?.();
    expect(notes?.length).toBe(2);
    expect(entriesSpy).toHaveBeenCalledTimes(1);

    const labels = await opened!.source.listLabels?.();
    expect(labels?.length).toBe(2);
    expect(entriesSpy).toHaveBeenCalledTimes(1);
    opened?.release();
  });

  it("fails closed on corrupt or failing live grant registry lookups instead of falling back to a stale snapshot", async () => {
    let registryFailureMode: "ok" | "null" | "throw" = "ok";
    const failingRegistryProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => opfs.rootHandle,
      getActiveVaultId: () => activeVaultId,
      getGrantRegistry: async () => {
        if (registryFailureMode === "null") return null;
        if (registryFailureMode === "throw") {
          throw new Error("IndexedDB corrupt");
        }
        return makeRegistry(now);
      },
      locks: null,
      now: () => now,
    });

    const env = makeEnvelope(now, "vault-b", "read_write");
    const opened = await failingRegistryProvider.openScopedSource(env);
    expect(opened?.commitNote).toBeDefined();
    const hero = await opened!.source.readNote("hero");
    const rev = await revisionOfScoped("vault-b", hero!);
    const snapshot = {
      id: hero!.id,
      title: hero!.title,
      content: hero!.content,
      gmOnlyLore: hero!.lore,
      labels: hero!.labels,
      parentId: hero!.parentId ?? null,
    };

    // Live registry returns null -> fail closed on write and read
    registryFailureMode = "null";
    expect(
      await opened!.commitNote!(
        snapshot,
        {
          id: "hero",
          revision: rev,
          requestId: "edit-corrupt-null",
          field: "content",
          body: "Should not write on null registry",
          expectedVaultId: "vault-b",
        },
        () => true,
      ),
    ).toBe("unavailable");
    expect(await opened!.source.readNote("hero")).toBeNull();

    // Live registry throws -> fail closed on write and read
    registryFailureMode = "throw";
    expect(
      await opened!.commitNote!(
        snapshot,
        {
          id: "hero",
          revision: rev,
          requestId: "edit-corrupt-throw",
          field: "content",
          body: "Should not write on throwing registry",
          expectedVaultId: "vault-b",
        },
        () => true,
      ),
    ).toBe("unavailable");
    expect(await opened!.source.readNote("hero")).toBeNull();
    opened?.release();
  });

  it("supports graph, orphan, and missingSummary queries on inactive vaults with warm cache, pending changes, and cross-vault isolation", async () => {
    const cryptB = {
      id: "crypt-b",
      title: "Crypt B",
      type: "location",
      labels: ["crypt"],
      aliases: [],
      parent: "keep",
      connections: [],
      content: "",
      lore: "Buried under Iron Keep.",
      visibility: "visible" as const,
      _path: ["crypt-b.md"],
      updatedAt: 100,
    };
    const draftB = {
      id: "draft-b",
      title: "Draft B",
      type: "note",
      status: "draft" as const,
      labels: ["wip"],
      aliases: [],
      connections: [{ target: "keep", type: "related_to" }],
      content: "",
      lore: "",
      visibility: "visible" as const,
      _path: ["draft-b.md"],
      updatedAt: 100,
    };
    const orphanA = {
      id: "orphan-a",
      title: "Orphan A",
      type: "note",
      labels: ["a-only"],
      aliases: [],
      connections: [],
      content: "",
      lore: "",
      visibility: "visible" as const,
      _path: ["orphan-a.md"],
      updatedAt: 100,
    };

    opfs.seedFile(
      ["vaults", "vault-b", "crypt-b.md"],
      stringifyEntity(cryptB as any),
      100,
    );
    opfs.seedFile(
      ["vaults", "vault-b", "draft-b.md"],
      stringifyEntity(draftB as any),
      100,
    );
    opfs.seedFile(
      ["vaults", "vault-a", "orphan-a.md"],
      stringifyEntity(orphanA as any),
      100,
    );
    // Re-seed existing vault-b OPFS files with matching mtime 100 so cacheService timestamps match
    const existingB = await cacheService.getVaultEntries("vault-b");
    for (const [filePath, cached] of existingB.entries()) {
      const entity = await entityDb.graphEntities.get([
        "vault-b",
        cached.entity.id,
      ]);
      const content = await entityDb.entityContent.get([
        "vault-b",
        cached.entity.id,
      ]);
      if (entity && content) {
        opfs.seedFile(
          ["vaults", "vault-b", ...filePath.split("/")],
          stringifyEntity({ ...entity, ...content } as any),
          cached.lastModified,
        );
      }
    }
    await cacheService.set("vault-b:crypt-b.md", 100, cryptB as any);
    await cacheService.set("vault-b:draft-b.md", 100, draftB as any);
    await cacheService.set("vault-a:orphan-a.md", 100, orphanA as any);

    const env = makeEnvelope(now, "vault-b", "read");
    const grant = { vaultId: "vault-b", expiresAt: now + 60_000 };
    const opened = await provider.openScopedSource(env);
    expect(opened).not.toBeNull();

    const ask = async (args: Record<string, unknown>) =>
      JSON.parse(
        (await answerCommand(
          {
            name: "search_entities",
            value: JSON.stringify(args),
            envelope: env,
          },
          grant,
          opened!.source,
          () => now,
        ))!,
      );

    expect(await ask({ maxConnections: 0, includeContainment: true })).toEqual({
      vaultId: "vault-b",
      results: [],
      truncated: false,
      totalMatches: 0,
    });
    expect(
      await ask({ maxConnections: 0, includeContainment: false }),
    ).toMatchObject({
      vaultId: "vault-b",
      results: [{ id: "crypt-b" }],
      truncated: false,
      totalMatches: 1,
    });
    expect(await ask({ missingSummary: true })).toMatchObject({
      vaultId: "vault-b",
      results: [{ id: "crypt-b" }],
      truncated: false,
      totalMatches: 1,
    });
    expect(await ask({ missingDescription: true })).toEqual({
      vaultId: "vault-b",
      results: [],
      truncated: false,
      totalMatches: 0,
    });
    expect(
      await ask({ draftPolicy: "only", includeConnectionCount: true }),
    ).toMatchObject({
      vaultId: "vault-b",
      results: [
        {
          id: "draft-b",
          connectionCount: { inbound: 0, outbound: 0, total: 0 },
        },
      ],
      truncated: false,
      totalMatches: 1,
    });
    opened?.release();

    // Pending bridge change in vault-b preserves contentLoaded: false on cached crypt-b
    await entityDb.appSettings.put({
      key: `${CHAT_BRIDGE_CHANGES_PREFIX}vault-b`,
      value: [
        {
          kind: "entry",
          requestId: "pending-orphan-b",
          payload: "{}",
          title: "Pending Orphan B",
          id: "pending-orphan-b",
          command: {
            name: "create_entity",
            requestId: "pending-orphan-b",
            title: "Pending Orphan B",
            type: "note",
          },
        },
      ],
      updatedAt: now,
    });
    const reopened = await provider.openScopedSource(env);
    const pendingSummaryRes = JSON.parse(
      (await answerCommand(
        {
          name: "search_entities",
          value: JSON.stringify({ missingSummary: true }),
          envelope: env,
        },
        grant,
        reopened!.source,
        () => now,
      ))!,
    );
    expect(pendingSummaryRes.results.map((r: { id: string }) => r.id)).toEqual([
      "crypt-b",
      "pending-orphan-b",
    ]);
    reopened?.release();
  });

  it("enforces maxExamined across OPFS scan and cached snapshot paths without calling getFile() or touching Dexie", async () => {
    const env = makeEnvelope(now, "vault-b", "read");

    const seedExtraEntity = (id: string, title: string) => ({
      id,
      title,
      type: "note",
      labels: [],
      aliases: [],
      connections: [],
      content: `${title} body`,
      lore: "",
      visibility: "visible" as const,
      _path: [`${id}.md`],
      updatedAt: 100,
    });

    const extra1 = seedExtraEntity("extra-1", "Extra One");
    const extra2 = seedExtraEntity("extra-2", "Extra Two");
    const extra3 = seedExtraEntity("extra-3", "Extra Three");
    opfs.seedFile(
      ["vaults", "vault-b", "extra-1.md"],
      stringifyEntity(extra1 as any),
      100,
    );
    opfs.seedFile(
      ["vaults", "vault-b", "extra-2.md"],
      stringifyEntity(extra2 as any),
      100,
    );
    opfs.seedFile(
      ["vaults", "vault-b", "extra-3.md"],
      stringifyEntity(extra3 as any),
      100,
    );
    await cacheService.set("vault-b:extra-1.md", 100, extra1 as any);
    await cacheService.set("vault-b:extra-2.md", 100, extra2 as any);

    const entriesSpy = vi.fn();
    const anyGetFileSpy = vi.fn();
    let fourthGetFileSpy = vi.fn();
    let fifthVisited = false;
    const originalGetDir = opfs.rootHandle.getDirectoryHandle.bind(
      opfs.rootHandle,
    );
    const instrumentedRoot: FileSystemDirectoryHandle = {
      ...opfs.rootHandle,
      getDirectoryHandle: async (name, opts) => {
        const dir = await originalGetDir(name, opts);
        if (name !== "vaults") return dir;
        const origVaultDir = dir.getDirectoryHandle.bind(dir);
        return {
          ...dir,
          getDirectoryHandle: async (vName, vOpts) => {
            const vDir = await origVaultDir(vName, vOpts);
            const origEntries = vDir.entries.bind(vDir);
            return {
              ...vDir,
              entries: async function* () {
                entriesSpy(vName);
                let mdSeen = 0;
                for await (const [entryName, handle] of origEntries()) {
                  if (
                    handle.kind === "file" &&
                    entryName.toLowerCase().endsWith(".md")
                  ) {
                    mdSeen++;
                    const fileHandle = handle as FileSystemFileHandle;
                    const wrappedGetFile = vi.fn(() => {
                      anyGetFileSpy(entryName);
                      return fileHandle.getFile();
                    });
                    if (mdSeen === 4) {
                      fourthGetFileSpy = wrappedGetFile;
                    }
                    if (mdSeen >= 5) {
                      fifthVisited = true;
                    }
                    yield [
                      entryName,
                      {
                        ...fileHandle,
                        getFile: wrappedGetFile,
                      } as FileSystemFileHandle,
                    ];
                    continue;
                  }
                  yield [entryName, handle];
                }
              },
            } as FileSystemDirectoryHandle;
          },
        } as FileSystemDirectoryHandle;
      },
    } as FileSystemDirectoryHandle;

    const instrumentedProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => instrumentedRoot,
      getActiveVaultId: () => activeVaultId,
      locks: null,
      now: () => now,
    });

    // 1. Over-limit OPFS scan path: stops on 4th .md file without calling getFile(), visiting 5th, or touching Dexie
    const graphWhereSpy = vi.spyOn(entityDb.graphEntities, "where");
    const openedOpfs = await instrumentedProvider.openScopedSource(env);
    expect(openedOpfs).not.toBeNull();
    try {
      await openedOpfs!.source.listNotes?.({ maxExamined: 3 });
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect(err).toMatchObject({
        errorCode: "vault_too_large",
        resource: "entities",
        actual: 4,
        limit: 3,
      });
    }
    expect(entriesSpy).toHaveBeenCalledTimes(1);
    expect(anyGetFileSpy).not.toHaveBeenCalled();
    expect(fourthGetFileSpy).not.toHaveBeenCalled();
    expect(fifthVisited).toBe(false);
    expect(graphWhereSpy).not.toHaveBeenCalled();
    graphWhereSpy.mockRestore();

    // 2. Cached snapshot path: an unbounded load followed by a bounded call still enforces maxExamined
    const allNotes = await openedOpfs!.source.listNotes?.();
    expect(allNotes?.length).toBe(5);
    try {
      await openedOpfs!.source.listNotes?.({ maxExamined: 3 });
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect(err).toMatchObject({
        errorCode: "vault_too_large",
        resource: "entities",
        actual: 4,
        limit: 3,
      });
    }
    openedOpfs?.release();
  });

  it("succeeds when stale Dexie graphEntities rows exceed maxExamined while actual OPFS files are within limit", async () => {
    const env = makeEnvelope(now, "vault-b", "read");

    // 2 actual OPFS .md files (hero.md, keep.md) + 5 stale Dexie graphEntities rows
    await entityDb.graphEntities.where("vaultId").equals("vault-b").delete();
    await entityDb.graphEntities.bulkPut(
      Array.from({ length: 5 }, (_, idx) => ({
        vaultId: "vault-b",
        id: `stale-${idx + 1}`,
        title: `Stale ${idx + 1}`,
        type: "note",
        status: "active",
        labels: [],
        aliases: [],
        connections: [],
        visibility: "visible" as const,
        filePath: `stale-${idx + 1}.md`,
        _path: [`stale-${idx + 1}.md`],
        lastModified: 100,
        updatedAt: 100,
      })),
    );

    const limitCalls: number[] = [];
    const returnedCounts: number[] = [];
    const origWhere = entityDb.graphEntities.where.bind(entityDb.graphEntities);
    const whereSpy = vi
      .spyOn(entityDb.graphEntities, "where")
      .mockImplementation(((index: string) => {
        const whereClause = origWhere(index);
        if (index !== "vaultId") return whereClause;
        const origEquals = whereClause.equals.bind(whereClause);
        return {
          ...whereClause,
          equals: (key: string) => {
            const collection = origEquals(key);
            const origLimit = collection.limit.bind(collection);
            return {
              ...collection,
              limit: (n: number) => {
                limitCalls.push(n);
                const limited = origLimit(n);
                const origToArray = limited.toArray.bind(limited);
                return {
                  ...limited,
                  toArray: async () => {
                    const rows = await origToArray();
                    returnedCounts.push(rows.length);
                    return rows;
                  },
                };
              },
            };
          },
        } as unknown as ReturnType<typeof origWhere>;
      }) as typeof entityDb.graphEntities.where);

    try {
      const opened = await provider.openScopedSource(env);
      expect(opened).not.toBeNull();
      const notes = await opened!.source.listNotes?.({ maxExamined: 3 });
      expect(notes).toHaveLength(2);
      expect(notes!.map((n) => n.id).sort()).toEqual(["hero", "keep"]);
      expect(limitCalls).toEqual([4]);
      expect(returnedCounts).toEqual([4]);
      opened?.release();
    } finally {
      whereSpy.mockRestore();
    }
  });

  it("prunes images/ and .codex/ subdirectories before recursion without calling entries() on them", async () => {
    const env = makeEnvelope(now, "vault-b", "read");
    const townEntity = {
      id: "town",
      title: "Silverhollow",
      type: "location",
      labels: [],
      aliases: [],
      connections: [],
      content: "A misty port.",
      lore: "",
      visibility: "visible" as const,
      _path: ["locations", "town.md"],
      updatedAt: 100,
    };

    opfs.seedFile(
      ["vaults", "vault-b", "images", "hero-b.webp"],
      "image-bytes",
      100,
    );
    opfs.seedFile(
      ["vaults", "vault-b", "images", "nested", "map.webp"],
      "nested-image-bytes",
      100,
    );
    opfs.seedFile(
      ["vaults", "vault-b", ".codex", "adventures", "pkg.json"],
      "{}",
      100,
    );
    const dotEntity = {
      id: "dot-note",
      title: "Dot Note",
      type: "note",
      labels: [],
      aliases: [],
      connections: [],
      content: "Valid entity inside user dot-folder.",
      status: "active",
      updatedAt: 100,
    };
    opfs.seedFile(
      ["vaults", "vault-b", ".notes", "dot-note.md"],
      stringifyEntity(dotEntity as any),
      100,
    );
    opfs.seedFile(
      ["vaults", "vault-b", "locations", "town.md"],
      stringifyEntity(townEntity as any),
      100,
    );

    const imagesEntriesSpy = vi.fn();
    const codexEntriesSpy = vi.fn();
    const locationsEntriesSpy = vi.fn();
    const dotNotesEntriesSpy = vi.fn();
    const originalGetDir = opfs.rootHandle.getDirectoryHandle.bind(
      opfs.rootHandle,
    );
    const instrumentedRoot: FileSystemDirectoryHandle = {
      ...opfs.rootHandle,
      getDirectoryHandle: async (name, opts) => {
        const dir = await originalGetDir(name, opts);
        if (name !== "vaults") return dir;
        const origVaultDir = dir.getDirectoryHandle.bind(dir);
        return {
          ...dir,
          getDirectoryHandle: async (vName, vOpts) => {
            const vDir = await origVaultDir(vName, vOpts);
            const origEntries = vDir.entries.bind(vDir);
            return {
              ...vDir,
              entries: async function* () {
                for await (const [entryName, handle] of origEntries()) {
                  if (handle.kind === "directory") {
                    const childHandle = handle as FileSystemDirectoryHandle;
                    const origChildEntries =
                      childHandle.entries.bind(childHandle);
                    yield [
                      entryName,
                      {
                        ...childHandle,
                        entries: async function* () {
                          if (entryName === "images") imagesEntriesSpy();
                          if (entryName === ".codex") codexEntriesSpy();
                          if (entryName === "locations") locationsEntriesSpy();
                          if (entryName === ".notes") dotNotesEntriesSpy();
                          yield* origChildEntries();
                        },
                      } as FileSystemDirectoryHandle,
                    ];
                    continue;
                  }
                  yield [entryName, handle];
                }
              },
            } as FileSystemDirectoryHandle;
          },
        } as FileSystemDirectoryHandle;
      },
    } as FileSystemDirectoryHandle;

    const instrumentedProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => instrumentedRoot,
      getActiveVaultId: () => activeVaultId,
      locks: null,
      now: () => now,
    });

    const opened = await instrumentedProvider.openScopedSource(env);
    expect(opened).not.toBeNull();
    const notes = await opened!.source.listNotes?.({ maxExamined: 5 });
    expect(notes?.map((n) => n.id).sort()).toEqual([
      "dot-note",
      "hero",
      "keep",
      "town",
    ]);
    expect(imagesEntriesSpy).toHaveBeenCalledTimes(0);
    expect(codexEntriesSpy).toHaveBeenCalledTimes(0);
    expect(locationsEntriesSpy).toHaveBeenCalledTimes(1);
    expect(dotNotesEntriesSpy).toHaveBeenCalledTimes(1);
    opened?.release();
  });

  it("throws VaultGraphAnalysisLimitError on an over-budget flood of non-Markdown files without visiting remaining entries", async () => {
    const env = makeEnvelope(now, "vault-b", "read");

    for (let i = 1; i <= 20; i++) {
      opfs.seedFile(
        ["vaults", "vault-b", `noise-${String(i).padStart(2, "0")}.txt`],
        `noise ${i}`,
        100,
      );
    }

    const visitedRootEntries: string[] = [];
    const originalGetDir = opfs.rootHandle.getDirectoryHandle.bind(
      opfs.rootHandle,
    );
    const instrumentedRoot: FileSystemDirectoryHandle = {
      ...opfs.rootHandle,
      getDirectoryHandle: async (name, opts) => {
        const dir = await originalGetDir(name, opts);
        if (name !== "vaults") return dir;
        const origVaultDir = dir.getDirectoryHandle.bind(dir);
        return {
          ...dir,
          getDirectoryHandle: async (vName, vOpts) => {
            const vDir = await origVaultDir(vName, vOpts);
            const origEntries = vDir.entries.bind(vDir);
            return {
              ...vDir,
              entries: async function* () {
                for await (const [entryName, handle] of origEntries()) {
                  visitedRootEntries.push(entryName);
                  yield [entryName, handle];
                }
              },
            } as FileSystemDirectoryHandle;
          },
        } as FileSystemDirectoryHandle;
      },
    } as FileSystemDirectoryHandle;

    const instrumentedProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => instrumentedRoot,
      getActiveVaultId: () => activeVaultId,
      locks: null,
      now: () => now,
    });

    const opened = await instrumentedProvider.openScopedSource(env);
    expect(opened).not.toBeNull();
    try {
      await opened!.source.listNotes?.({ maxExamined: 3 });
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect(err).toMatchObject({
        errorCode: "vault_too_large",
        resource: "entities",
        actual: 13,
        limit: 12,
      });
    }
    expect(visitedRootEntries).toHaveLength(13);
    opened?.release();
  });

  it("omits bodies for includeBodies: false and still reloads full bodies for a subsequent default listNotes()", async () => {
    const env = makeEnvelope(now, "vault-b", "read");
    opfs.seedFile(
      ["vaults", "vault-b", "blank.md"],
      stringifyEntity({
        id: "blank",
        title: "Blank Note",
        type: "note",
        labels: [],
        aliases: [],
        connections: [],
        content: "",
        lore: "",
        visibility: "visible",
        updatedAt: 100,
      } as any),
      100,
    );

    const opened = await provider.openScopedSource(env);
    expect(opened).not.toBeNull();

    const bodyless = await opened!.source.listNotes?.({ includeBodies: false });
    const heroBodyless = bodyless?.find((n) => n.id === "hero");
    const blankBodyless = bodyless?.find((n) => n.id === "blank");
    expect(heroBodyless).toBeDefined();
    expect(Object.hasOwn(heroBodyless!, "content")).toBe(false);
    expect(Object.hasOwn(heroBodyless!, "lore")).toBe(false);
    expect(blankBodyless).toMatchObject({
      id: "blank",
      textLoaded: true,
      hasDescription: false,
    });
    expect(Object.hasOwn(blankBodyless!, "content")).toBe(false);
    expect(Object.hasOwn(blankBodyless!, "lore")).toBe(false);

    // Subsequent default listNotes() must refresh bodies rather than serving the stripped snapshot.
    const full = await opened!.source.listNotes?.();
    const heroFull = full?.find((n) => n.id === "hero");
    expect(heroFull).toMatchObject({
      id: "hero",
      textLoaded: true,
      content: "Vault B hero chronicle",
      lore: "Vault B hero lore",
    });
    opened?.release();
  });

  it("throws VaultGraphAnalysisLimitError from readNote(id, { maxBytes }) before calling file.text()", async () => {
    const env = makeEnvelope(now, "vault-b", "read");
    const padded = "x".repeat(500);
    const textSpy = vi.fn(async () => padded);
    const baseGetDir = opfs.rootHandle.getDirectoryHandle.bind(opfs.rootHandle);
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
            return {
              ...vDir,
              getFileHandle: async (fName, fOpts) => {
                const fh = await origGetFile(fName, fOpts);
                if (fName !== "oversized.md") return fh;
                return {
                  ...fh,
                  getFile: async () =>
                    ({
                      name: "oversized.md",
                      size: 500,
                      lastModified: 100,
                      text: textSpy,
                    }) as unknown as File,
                } as FileSystemFileHandle;
              },
            } as FileSystemDirectoryHandle;
          },
        } as FileSystemDirectoryHandle;
      },
    } as FileSystemDirectoryHandle;

    opfs.seedFile(
      ["vaults", "vault-b", "oversized.md"],
      "---\nid: oversized\ntitle: Oversized\n---\nbody",
      100,
    );

    const boundedProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => instrumentedRoot,
      getActiveVaultId: () => activeVaultId,
      locks: null,
      now: () => now,
    });

    const opened = await boundedProvider.openScopedSource(env);
    expect(opened).not.toBeNull();
    await expect(
      opened!.source.readNote("oversized", { maxBytes: 100 }),
    ).rejects.toMatchObject({
      name: "VaultGraphAnalysisLimitError",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: 500,
      limit: 100,
    });
    expect(textSpy).not.toHaveBeenCalled();
    opened?.release();
  });

  it("refuses audit_vault and analyze_graph without publishing a snapshot when the grant is revoked while listInactiveVaultEntities is in flight", async () => {
    const env = makeEnvelope(now, "vault-b", "read");
    const grant = { vaultId: "vault-b", expiresAt: now + 60_000 };

    let releaseList!: () => void;
    const deferredListGate = new Promise<void>((resolve) => {
      releaseList = resolve;
    });
    let scansReached = 0;
    let notifyTwoScans!: () => void;
    const twoScansStarted = new Promise<void>((resolve) => {
      notifyTwoScans = resolve;
    });

    const originalGetDir = opfs.rootHandle.getDirectoryHandle.bind(
      opfs.rootHandle,
    );
    const deferredRoot: FileSystemDirectoryHandle = {
      ...opfs.rootHandle,
      getDirectoryHandle: async (name, opts) => {
        const dir = await originalGetDir(name, opts);
        if (name !== "vaults") return dir;
        const origVaultDir = dir.getDirectoryHandle.bind(dir);
        return {
          ...dir,
          getDirectoryHandle: async (vName, vOpts) => {
            const vDir = await origVaultDir(vName, vOpts);
            if (vName !== "vault-b") return vDir;
            const origEntries = vDir.entries.bind(vDir);
            return {
              ...vDir,
              entries: async function* () {
                scansReached++;
                if (scansReached === 2) notifyTwoScans();
                await deferredListGate;
                yield* origEntries();
              },
            } as FileSystemDirectoryHandle;
          },
        } as FileSystemDirectoryHandle;
      },
    } as FileSystemDirectoryHandle;

    const deferredProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => multiVaultEnabled,
      getOpfsRoot: async () => deferredRoot,
      getActiveVaultId: () => activeVaultId,
      locks: null,
      now: () => now,
    });

    const opened = await deferredProvider.openScopedSource(env);
    expect(opened).not.toBeNull();

    const auditPromise = answerCommand(
      { name: "audit_vault", value: "{}", envelope: env },
      grant,
      opened!.source,
      () => now,
    );
    const graphPromise = answerCommand(
      { name: "analyze_graph", value: "{}", envelope: env },
      grant,
      opened!.source,
      () => now,
    );

    await twoScansStarted;

    // Revoke the grant in the registry before the deferred listings resolve.
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(now, {
        revokedAt: now,
        revokedReason: "user_revoked",
      }),
      updatedAt: now,
    });

    releaseList();

    const [auditReply, graphReply] = await Promise.all([
      auditPromise,
      graphPromise,
    ]);
    expect(auditReply).toBeNull();
    expect(graphReply).toBeNull();
    expect(await opened!.source.isAuthorized?.()).toBe(false);
    expect(await opened!.source.listNotes?.()).toEqual([]);
    expect(opened!.source.connectionsOf("hero")).toEqual([]);
    opened?.release();
  });
});
