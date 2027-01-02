import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMemoryStorage,
  type MergeEntity,
} from "@codex/cloud-backup-sync";
import type { StoredChange } from "chat-bridge-engine";
import { normalizeParentId, revisionOf } from "chat-bridge-engine";

const onlineState = vi.hoisted(() => ({ current: true }));
vi.mock("#lib/stores/online.svelte.js", () => ({
  onlineStatus: onlineState,
}));

import { CHAT_BRIDGE_CHANGES_PREFIX } from "#lib/config/chat-bridge.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { withPendingChangesLock } from "./chat-bridge-changes-lock";
import { ChatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultWriter } from "./chat-bridge-write";
import { CloudBackupBaseStore, memoryBaseStorage } from "./cloud-backup-base";
import { CloudBackupMediaCache } from "./cloud-backup-media-cache";
import { CloudBackupPulls } from "./cloud-backup-pulls";
import type {
  CloudBackupDeps,
  CloudBackupViewState,
} from "./cloud-backup-types";
import { createEntity } from "./vault/entities";

type Entry = ReturnType<typeof createEntity>;

const VAULT_ID = "v-1";
const CHANGES_KEY = CHAT_BRIDGE_CHANGES_PREFIX + VAULT_ID;
const MANIFEST = {
  schemaVersion: 1,
  backupId: "b-1",
  vaultTitle: "Saltmere",
  sizeBytes: 256,
  createdAt: "2026-11-01T00:00:00.000Z",
  lastPushedAt: "t2",
  revision: 2,
};

async function makePendingContentEdit(
  entity: Entry,
  newBody: string,
  overrides: Partial<StoredChange> = {},
): Promise<StoredChange> {
  const snapshot = {
    id: entity.id,
    title: entity.title,
    type: entity.type,
    content: entity.content ?? "",
    gmOnlyLore: entity.lore ?? "",
    labels: entity.labels ?? [],
    aliases: entity.aliases ?? [],
    parentId: normalizeParentId(entity.parent),
  };
  const revision = await revisionOf(snapshot);
  const edit = {
    id: entity.id,
    revision,
    requestId: "r-edit-1",
    field: "content" as const,
    body: newBody,
  };
  return {
    kind: "edit",
    requestId: edit.requestId,
    payload: JSON.stringify(edit),
    title: entity.title,
    client: "chatgpt",
    vaultId: VAULT_ID,
    before: snapshot,
    edit,
    ...overrides,
  } as StoredChange;
}

async function setupHarness(
  remoteEntity: MergeEntity | null,
  opts: {
    alone?: (run: () => Promise<void>) => Promise<void>;
    loadEntityContent?: () => Promise<void>;
    extraEntities?: Entry[];
    extraRemoteEntities?: MergeEntity[];
    tombstones?: {
      id: string;
      rev: number;
      deletedBy: string;
      deletedAt: string;
      title: string;
    }[];
    resync?: boolean;
    ensureAssets?: () => Promise<Record<string, string>>;
    omitPendingLock?: boolean;
    withPendingChangesLock?: CloudBackupDeps["withPendingChangesLock"];
    readPendingEntityIds?: CloudBackupDeps["readPendingEntityIds"];
  } = {},
) {
  const order: string[] = [];
  const king = createEntity(
    "King",
    "character",
    { content: "Old.", lore: "Secret." },
    {},
  );
  king.id = "king";
  const entities: Record<string, Entry> = { king };
  for (const extra of opts.extraEntities ?? []) {
    entities[extra.id] = extra;
  }

  const notes = {
    entities,
    activeVaultId: VAULT_ID as string | null,
    isInitialized: true,
    isGuest: false,
    status: "idle" as "idle" | "loading" | "saving" | "error",
    loadEntityContent: vi.fn(opts.loadEntityContent ?? (async () => {})),
    isContentVerified: () => true,
    confirmSaved: vi.fn(async () => true),
    updateEntity: vi.fn(async (id: string, patch: Partial<Entry>) => {
      if (!entities[id]) return false;
      Object.assign(entities[id], patch);
      return true;
    }),
  };

  let aloneImpl: (run: () => Promise<void>) => Promise<void> =
    opts.alone ?? (async (run) => run());
  const changes = new ChatBridgeChanges({
    notes,
    write: vaultWriter(notes, () => false),
    settings: entityDb.appSettings,
    alone: (run) => aloneImpl(run),
    listen: () => () => {},
    notify: vi.fn(),
  });

  const storage = createMemoryStorage();
  await storage.write(VAULT_ID, {
    vaultId: VAULT_ID,
    backupId: "b-1",
    ownerCode: "code-1",
    enabled: true,
    status: "idle",
    lastPushedAt: "t0",
    consentedAt: "2026-11-01T00:00:00.000Z",
    revision: 1,
  });

  const base = new CloudBackupBaseStore(memoryBaseStorage());
  await base.recordSent(
    VAULT_ID,
    Object.values(entities).map((entity) => JSON.parse(JSON.stringify(entity))),
    [],
  );

  const state: Pick<
    CloudBackupViewState,
    "status" | "autoState" | "lastPushedAt" | "mergeNotice" | "syncStopped"
  > = {
    status: "idle",
    autoState: "idle",
    lastPushedAt: "t0",
    mergeNotice: null,
    syncStopped: false,
  };

  const fetchCalls: string[] = [];
  let flushImpl: NonNullable<CloudBackupDeps["flushPendingChanges"]> = async (
    vaultId,
  ) => {
    order.push("flush:start");
    const result = await changes.settle(vaultId);
    order.push(
      `flush:done:${entities.king?.content ?? "missing"}:drained=${result.drained}`,
    );
    return result;
  };
  let ensureAssetsImpl: () => Promise<Record<string, string>> =
    opts.ensureAssets ?? (async () => ({}));

  const remoteList = [
    ...(remoteEntity ? [remoteEntity] : []),
    ...(opts.extraRemoteEntities ?? []),
  ];
  const notifyDeletes = vi.fn();

  const deps: CloudBackupDeps = {
    runtime: {
      baseUrl: "https://worker.test",
      storage,
      fetch: (async (url: string) => {
        const tail = url.split("?")[0].split("/").pop()!;
        fetchCalls.push(tail);
        const body =
          tail === "status"
            ? { lastPushedAt: "t2" }
            : tail === "changes"
              ? opts.resync
                ? { status: "resync", revision: 2 }
                : {
                    status: "changes",
                    revision: 2,
                    entities: remoteList.map((entity) => ({ entity })),
                    tombstones: opts.tombstones ?? [],
                  }
              : tail === "bundle"
                ? {
                    manifest: MANIFEST,
                    bundle: { entities: remoteList },
                  }
                : { manifest: MANIFEST };
        return {
          ok: true,
          status: 200,
          json: async () => body,
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }) as never,
    },
    buildPayload: async () => ({
      vaultTitle: "Saltmere",
      bundle: { entities: [] },
    }),
    activeVaultId: () => notes.activeVaultId,
    base,
    notifyDeletes,
    flushPendingChanges: (vaultId) => flushImpl(vaultId),
    ...(!opts.omitPendingLock
      ? {
          withPendingChangesLock:
            opts.withPendingChangesLock ??
            ((vaultId, work) => changes.withPendingLock(vaultId, work)),
          readPendingEntityIds:
            opts.readPendingEntityIds ??
            ((vaultId) => changes.readPendingEntityIds(vaultId)),
        }
      : {}),
    remote: {
      readLocal: async (_vaultId, ids) => {
        order.push(`readLocal:${entities.king?.content ?? "missing"}`);
        return Object.fromEntries(
          (ids ?? Object.keys(entities))
            .filter((id) => entities[id])
            .map((id) => [
              id,
              structuredClone(entities[id]) as unknown as MergeEntity,
            ]),
        );
      },
      apply: async (_vaultId, { updates, creates, deletes }) => {
        order.push("apply");
        for (const entity of [...updates, ...creates]) {
          entities[entity.id] = entity as unknown as Entry;
        }
        for (const id of deletes) delete entities[id];
      },
      ensureAssets: async () => ensureAssetsImpl(),
      readLocalWhole: async () => ({}),
      applyWhole: async () => ({ hashes: {}, failed: [] }),
      isWholeOpen: () => false,
      isEditing: () => false,
      onEditingReleased: () => () => {},
      newId: () => "copy-1",
      newWholeId: () => "00000000-0000-4000-8000-000000000001",
    },
  };

  const uploads = {
    pushing: false,
    media: new CloudBackupMediaCache({ get: () => null, set: () => {} }),
  };
  const pulls = new CloudBackupPulls(
    state,
    () => deps,
    uploads,
    () => {},
  );

  return {
    order,
    fetchCalls,
    entities,
    state,
    pulls,
    changes,
    notes,
    base,
    storage,
    notifyDeletes,
    setAlone: (fn: (run: () => Promise<void>) => Promise<void>) => {
      aloneImpl = fn;
    },
    setFlush: (fn: NonNullable<CloudBackupDeps["flushPendingChanges"]>) => {
      flushImpl = fn;
    },
    setEnsureAssets: (fn: () => Promise<Record<string, string>>) => {
      ensureAssetsImpl = fn;
    },
  };
}

beforeEach(async () => {
  onlineState.current = true;
  await entityDb.appSettings.delete(CHANGES_KEY);
});

describe("chat-bridge + CloudBackupPulls 3-way merge contract", () => {
  it("flushes pending chat-bridge edits before reading local state for non-conflicting 3-way merge", async () => {
    const h = await setupHarness({
      id: "king",
      title: "High King",
      type: "character",
      content: "Old.",
      lore: "Secret.",
    });
    const pending = await makePendingContentEdit(h.entities.king, "From chat.");
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.order).toEqual([
      "flush:start",
      "flush:done:From chat.:drained=true",
      "readLocal:From chat.",
      "readLocal:From chat.",
      "apply",
    ]);
    expect(h.entities.king.title).toBe("High King");
    expect(h.entities.king.content).toBe("From chat.");
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
  });

  it("preserves a flushed chat-bridge edit as a conflict copy when the cloud also edited the same field", async () => {
    const h = await setupHarness({
      id: "king",
      title: "King",
      type: "character",
      content: "From cloud.",
      lore: "Secret.",
    });
    const pending = await makePendingContentEdit(h.entities.king, "From chat.");
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.entities.king.content).toBe("From cloud.");
    expect(h.entities["copy-1"]?.content).toBe("From chat.");
    expect(h.state.mergeNotice?.copies).toHaveLength(1);
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
  });

  it("logs a warning without secrets and aborts pull without applying tombstones when flushPendingChanges throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setupHarness(null, {
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
      ],
    });
    h.setFlush(async () => {
      h.order.push("flush:throw");
      throw new Error("secret queue unavailable");
    });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({
      kind: "failed",
      error: "Could not verify pending chat-app changes before syncing.",
    });
    expect(warn).toHaveBeenCalledWith(
      "[CloudBackup] Pending chat-bridge changes failed to verify before pull; aborting pull",
    );
    expect(h.order).toEqual(["flush:throw"]);
    expect(h.fetchCalls).toEqual([]);
    expect(h.entities.king).toBeDefined();
    expect(h.entities.king.content).toBe("Old.");
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(1);
    expect(h.notifyDeletes).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("aborts pull without applying remote tombstone when initial queue read rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setupHarness(null, {
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
      ],
    });
    const getSpy = vi
      .spyOn(entityDb.appSettings, "get")
      .mockRejectedValueOnce(new Error("idb unavailable"));
    try {
      const outcome = await h.pulls.pullForPush();
      expect(outcome).toEqual({
        kind: "failed",
        error: "Could not verify pending chat-app changes before syncing.",
      });
    } finally {
      getSpy.mockRestore();
    }
    expect(h.fetchCalls).toEqual([]);
    expect(h.order).toEqual(["flush:start", "flush:done:Old.:drained=false"]);
    expect(h.entities.king).toBeDefined();
    expect(h.entities.king.content).toBe("Old.");
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(1);
    expect(h.notifyDeletes).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("aborts pull without applying remote tombstone when initial queue read times out", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setupHarness(null, {
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
      ],
    });
    let releaseRead!: (value: unknown) => void;
    let readStarted = false;
    const getSpy = vi
      .spyOn(entityDb.appSettings, "get")
      .mockImplementationOnce(() => {
        readStarted = true;
        return new Promise((resolve) => {
          releaseRead = resolve;
        }) as never;
      });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let outcome;
    try {
      const pullPromise = h.pulls.pullForPush();
      await vi.waitFor(() => expect(readStarted).toBe(true));
      vi.advanceTimersByTime(2_000);
      outcome = await pullPromise;
    } finally {
      vi.useRealTimers();
      releaseRead?.(undefined);
      getSpy.mockRestore();
    }
    expect(outcome).toEqual({
      kind: "failed",
      error: "Could not verify pending chat-app changes before syncing.",
    });
    expect(h.fetchCalls).toEqual([]);
    expect(h.order).toEqual(["flush:start", "flush:done:Old.:drained=false"]);
    expect(h.entities.king).toBeDefined();
    expect(h.entities.king.content).toBe("Old.");
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(1);
    expect(h.notifyDeletes).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("aborts pull without applying remote tombstone when active vault switches during settlement", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let releaseRead!: (value: unknown) => void;
    let readStarted = false;
    const h = await setupHarness(null, {
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
      ],
    });
    const pending = await makePendingContentEdit(h.entities.king, "From chat.");
    const getSpy = vi
      .spyOn(entityDb.appSettings, "get")
      .mockImplementationOnce(() => {
        readStarted = true;
        return new Promise((resolve) => {
          releaseRead = resolve;
        }) as never;
      });
    try {
      const pullPromise = h.pulls.pullForPush();
      await vi.waitFor(() => expect(readStarted).toBe(true));
      h.notes.activeVaultId = "v-2";
      releaseRead({ key: CHANGES_KEY, value: [pending] });
      const outcome = await pullPromise;
      expect(outcome).toEqual({
        kind: "failed",
        error: "Could not verify pending chat-app changes before syncing.",
      });
    } finally {
      releaseRead?.(undefined);
      getSpy.mockRestore();
    }
    expect(h.fetchCalls).toEqual([]);
    expect(h.order).toEqual(["flush:start", "flush:done:Old.:drained=false"]);
    expect(h.entities.king).toBeDefined();
    expect(h.entities.king.content).toBe("Old.");
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(1);
    expect(h.notifyDeletes).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("logs a warning and continues through 3-way merge when the cross-tab lock is busy, keeping pending changes intact", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setupHarness(
      {
        id: "king",
        title: "High King",
        type: "character",
        content: "Old.",
        lore: "Secret.",
      },
      { alone: async () => {} },
    );
    const pending = await makePendingContentEdit(h.entities.king, "From chat.");
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(warn).toHaveBeenCalledWith(
      "[CloudBackup] Pending chat-bridge changes did not drain before pull; continuing with 3-way merge",
    );
    expect(h.order).toEqual([
      "flush:start",
      "flush:done:Old.:drained=false",
      "readLocal:Old.",
      "readLocal:Old.",
      "apply",
    ]);
    expect(h.entities.king.title).toBe("High King");
    expect(h.entities.king.content).toBe("Old.");
    expect((await entityDb.appSettings.get(CHANGES_KEY))?.value).toHaveLength(
      1,
    );
    warn.mockRestore();
  });

  it("serializes with an in-flight slow write after settle() times out and merges the completed chat edit", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let finishWrite = () => {};
    let holdWrite = true;
    const h = await setupHarness(
      {
        id: "king",
        title: "High King",
        type: "character",
        content: "Old.",
        lore: "Secret.",
      },
      {
        loadEntityContent: () =>
          holdWrite
            ? new Promise<void>((resolve) => {
                finishWrite = () => {
                  holdWrite = false;
                  resolve();
                };
              })
            : Promise.resolve(),
      },
    );
    const pending = await makePendingContentEdit(h.entities.king, "From chat.");
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let outcome;
    try {
      const pullPromise = h.pulls.pullForPush();
      await vi.waitFor(() =>
        expect(h.notes.loadEntityContent).toHaveBeenCalled(),
      );
      vi.advanceTimersByTime(2_000);
      await vi.waitFor(() =>
        expect(warn).toHaveBeenCalledWith(
          "[CloudBackup] Pending chat-bridge changes did not drain before pull; continuing with 3-way merge",
        ),
      );
      // Pull has not applied yet because the slow chat write still holds the lock.
      await vi.waitFor(() => expect(h.order).toContain("readLocal:Old."));
      expect(h.order).not.toContain("apply");

      finishWrite();
      outcome = await pullPromise;
    } finally {
      vi.useRealTimers();
    }

    expect(outcome).toEqual({ kind: "done" });
    expect(h.order).toEqual([
      "flush:start",
      "flush:done:Old.:drained=false",
      "readLocal:Old.",
      "readLocal:From chat.",
      "apply",
    ]);
    expect(h.entities.king.title).toBe("High King");
    expect(h.entities.king.content).toBe("From chat.");
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
    warn.mockRestore();
  });

  it("leaves held chat-bridge changes intact in storage and still completes the pull", async () => {
    const h = await setupHarness({
      id: "king",
      title: "High King",
      type: "character",
      content: "Old.",
      lore: "Secret.",
    });
    const held = await makePendingContentEdit(h.entities.king, "Held edit.", {
      problem: "conflict",
    });
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [held] });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.order).toEqual([
      "flush:start",
      "flush:done:Old.:drained=true",
      "readLocal:Old.",
      "readLocal:Old.",
      "apply",
    ]);
    expect(h.entities.king.title).toBe("High King");
    const remaining = await entityDb.appSettings.get(CHANGES_KEY);
    expect(remaining?.value).toHaveLength(1);
  });

  it("preserves an entity with an undrained queued edit against a remote tombstone while merging unrelated updates and advancing revision", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const queen = createEntity("Queen", "character", { content: "Q0" }, {});
    queen.id = "queen";
    const pawn = createEntity("Pawn", "character", { content: "P0" }, {});
    pawn.id = "pawn";
    const h = await setupHarness(null, {
      alone: async () => {},
      extraEntities: [queen, pawn],
      extraRemoteEntities: [
        {
          id: "queen",
          title: "Queen Regent",
          type: "character",
          content: "Q0",
          lore: "",
        },
      ],
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
        {
          id: "pawn",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "Pawn",
        },
      ],
    });
    const pending = await makePendingContentEdit(h.entities.king, "From chat.");
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(warn).toHaveBeenCalledWith(
      "[CloudBackup] Pending chat-bridge changes did not drain before pull; continuing with 3-way merge",
    );
    expect(h.entities.king).toBeDefined();
    expect(h.entities.king.content).toBe("Old.");
    expect(await h.base.get(VAULT_ID, "king")).toMatchObject({
      title: "King",
      content: "Old.",
    });
    expect(h.entities.queen.title).toBe("Queen Regent");
    expect(h.entities.pawn).toBeUndefined();
    expect(await h.base.get(VAULT_ID, "pawn")).toBeUndefined();
    expect(h.notifyDeletes).toHaveBeenCalledWith(VAULT_ID, [
      expect.objectContaining({ id: "pawn" }),
    ]);
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(2);

    // Once the lock clears, the queued edit applies cleanly instead of failing as missing.
    h.setAlone(async (run) => run());
    await h.changes.save();
    expect(h.entities.king.content).toBe("From chat.");
    expect(h.changes.problems).toEqual([]);
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
    warn.mockRestore();
  });

  it("preserves an entity with a held queued edit against a remote tombstone so the user can still apply it", async () => {
    const queen = createEntity("Queen", "character", { content: "Q0" }, {});
    queen.id = "queen";
    const h = await setupHarness(null, {
      extraEntities: [queen],
      extraRemoteEntities: [
        {
          id: "queen",
          title: "Queen",
          type: "character",
          content: "Q1",
          lore: "",
        },
      ],
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
      ],
    });
    const held = await makePendingContentEdit(h.entities.king, "Held edit.", {
      problem: "conflict",
    });
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [held] });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.entities.king).toBeDefined();
    expect(await h.base.get(VAULT_ID, "king")).toMatchObject({ title: "King" });
    expect(h.entities.queen.content).toBe("Q1");
    expect(h.notifyDeletes).not.toHaveBeenCalled();
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(2);

    await h.changes.useTheirs(held);
    expect(h.entities.king.content).toBe("Held edit.");
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
  });

  it("preserves an entity and its base across a resync that omits it while a queued edit is pending", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const queen = createEntity("Queen", "character", { content: "Q0" }, {});
    queen.id = "queen";
    const h = await setupHarness(null, {
      alone: async () => {},
      resync: true,
      extraEntities: [queen],
      extraRemoteEntities: [
        {
          id: "queen",
          title: "Queen Resynced",
          type: "character",
          content: "Q0",
          lore: "",
        },
      ],
    });
    const pending = await makePendingContentEdit(h.entities.king, "From chat.");
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.entities.king).toBeDefined();
    expect(await h.base.get(VAULT_ID, "king")).toMatchObject({
      title: "King",
      content: "Old.",
    });
    expect(h.entities.queen.title).toBe("Queen Resynced");
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(2);

    h.setAlone(async (run) => run());
    await h.changes.save();
    expect(h.entities.king.content).toBe("From chat.");
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
    warn.mockRestore();
  });

  it("merges a delayed chat edit that finishes and removes its queue row during asset download without overwriting it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setupHarness({
      id: "king",
      title: "High King",
      type: "character",
      content: "Old.",
      lore: "Secret.",
    });
    const pending = await makePendingContentEdit(
      h.entities.king,
      "New chat edit.",
    );
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });
    // Simulate settle() timing out before the delayed chat edit finishes writing.
    h.setFlush(async () => ({
      drained: false,
      known: true,
      pendingEntityIds: new Set(["king"]),
    }));
    // Complete the chat edit (writing to vault and removing its queue row) mid-pull during asset download.
    h.setEnsureAssets(async () => {
      h.order.push("assets:start");
      await h.changes.save();
      h.order.push(`assets:done:${h.entities.king.content}`);
      return {};
    });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.order).toEqual([
      "readLocal:Old.",
      "assets:start",
      "assets:done:New chat edit.",
      "readLocal:New chat edit.",
      "apply",
    ]);
    expect(h.entities.king.title).toBe("High King");
    expect(h.entities.king.content).toBe("New chat edit.");
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
    warn.mockRestore();
  });

  it("preserves a delayed conflicting chat edit as a conflict copy when it finishes during asset download", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setupHarness({
      id: "king",
      title: "King",
      type: "character",
      content: "From cloud.",
      lore: "Secret.",
    });
    const pending = await makePendingContentEdit(
      h.entities.king,
      "New chat edit.",
    );
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });
    h.setFlush(async () => ({
      drained: false,
      known: true,
      pendingEntityIds: new Set(["king"]),
    }));
    h.setEnsureAssets(async () => {
      await h.changes.save();
      return {};
    });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.entities.king.content).toBe("From cloud.");
    expect(h.entities["copy-1"]?.content).toBe("New chat edit.");
    expect(h.state.mergeNotice?.copies).toHaveLength(1);
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
    warn.mockRestore();
  });

  it("protects an entity from a remote tombstone when a new chat edit arrives during asset download", async () => {
    const queen = createEntity("Queen", "character", { content: "Q0" }, {});
    queen.id = "queen";
    const h = await setupHarness(null, {
      extraEntities: [queen],
      extraRemoteEntities: [
        {
          id: "queen",
          title: "Queen Regent",
          type: "character",
          content: "Q0",
          lore: "",
        },
      ],
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
      ],
    });
    const pending = await makePendingContentEdit(
      h.entities.king,
      "Late arrival.",
    );
    h.setEnsureAssets(async () => {
      await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });
      return {};
    });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.entities.king).toBeDefined();
    expect(h.entities.king.content).toBe("Old.");
    expect(await h.base.get(VAULT_ID, "king")).toMatchObject({ title: "King" });
    expect(h.entities.queen.title).toBe("Queen Regent");
    expect(h.notifyDeletes).not.toHaveBeenCalled();

    await h.changes.save();
    expect(h.entities.king.content).toBe("Late arrival.");
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
  });

  it("fails closed without applying a stale plan or tombstone when the pending-changes lock times out", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let finishWrite = () => {};
    let holdWrite = true;
    const h = await setupHarness(null, {
      loadEntityContent: () =>
        holdWrite
          ? new Promise<void>((resolve) => {
              finishWrite = () => {
                holdWrite = false;
                resolve();
              };
            })
          : Promise.resolve(),
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
      ],
    });
    const pending = await makePendingContentEdit(h.entities.king, "From chat.");
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let outcome;
    try {
      const pullPromise = h.pulls.pullForPush();
      await vi.waitFor(() =>
        expect(h.notes.loadEntityContent).toHaveBeenCalled(),
      );
      // Expire settle() (2s) so the pull reaches withPendingChangesLock.
      vi.advanceTimersByTime(2_000);
      await vi.waitFor(() => expect(h.order).toContain("readLocal:Old."));
      // Expire the pending-changes lock wait timeout (5s) while the write is still stuck.
      vi.advanceTimersByTime(5_000);
      outcome = await pullPromise;
    } finally {
      vi.useRealTimers();
    }

    expect(outcome).toEqual({
      kind: "failed",
      error: `Timed out acquiring write lock for vault "${VAULT_ID}" after 5000ms.`,
    });
    expect(h.order).not.toContain("apply");
    expect(h.entities.king).toBeDefined();
    expect(h.entities.king.content).toBe("Old.");
    expect(h.notifyDeletes).not.toHaveBeenCalled();
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(1);

    // Releasing the stuck write lets the lock clear cleanly for future operations.
    finishWrite();
    await h.changes.save();
    expect(h.entities.king.content).toBe("From chat.");
    warn.mockRestore();
  });

  it("fails closed without applying changes when reading pending IDs inside the lock fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setupHarness(null, {
      tombstones: [
        {
          id: "king",
          rev: 2,
          deletedBy: "Mara",
          deletedAt: "2026-11-01T00:00:00.000Z",
          title: "King",
        },
      ],
      readPendingEntityIds: async () => {
        throw new Error("secret queue read failure");
      },
    });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({
      kind: "failed",
      error: "Could not verify pending chat-app changes before syncing.",
    });
    expect(warn).toHaveBeenCalledWith(
      "[CloudBackup] Pending chat-bridge changes failed to verify before apply; aborting pull",
    );
    expect(h.order).not.toContain("apply");
    expect(h.entities.king).toBeDefined();
    expect(h.notifyDeletes).not.toHaveBeenCalled();
    expect((await h.storage.read(VAULT_ID))?.revision).toBe(1);
    warn.mockRestore();
  });

  it("re-reads local state and re-plans before apply even when withPendingChangesLock is not injected", async () => {
    const h = await setupHarness(
      {
        id: "king",
        title: "High King",
        type: "character",
        content: "Old.",
        lore: "Secret.",
      },
      { omitPendingLock: true },
    );
    const pending = await makePendingContentEdit(
      h.entities.king,
      "New chat edit.",
    );
    await entityDb.appSettings.put({ key: CHANGES_KEY, value: [pending] });
    h.setFlush(async () => ({
      drained: false,
      known: true,
      pendingEntityIds: new Set(["king"]),
    }));
    h.setEnsureAssets(async () => {
      await h.changes.save();
      return {};
    });

    const outcome = await h.pulls.pullForPush();
    expect(outcome).toEqual({ kind: "done" });
    expect(h.order).toEqual([
      "readLocal:Old.",
      "readLocal:New chat edit.",
      "apply",
    ]);
    expect(h.entities.king.title).toBe("High King");
    expect(h.entities.king.content).toBe("New chat edit.");
    expect(await entityDb.appSettings.get(CHANGES_KEY)).toBeUndefined();
  });

  it("fails closed without mutating local entities when requireCrossContext is enabled and navigator.locks is unavailable", async () => {
    const originalLocks = Object.getOwnPropertyDescriptor(
      globalThis.navigator,
      "locks",
    );
    delete (globalThis.navigator as { locks?: unknown }).locks;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const h = await setupHarness(
        {
          id: "king",
          title: "High King",
          type: "character",
          content: "Old.",
          lore: "Secret.",
        },
        {
          withPendingChangesLock: (vaultId, work) =>
            withPendingChangesLock(vaultId, work, {
              requireCrossContext: true,
            }),
        },
      );
      const outcome = await h.pulls.pullForPush();
      expect(outcome).toEqual({
        kind: "failed",
        error:
          "Cannot safely pull cloud changes in this browser without Web Locks coordination.",
      });
      expect(warn).toHaveBeenCalledWith(
        "[CloudBackup] Web Locks unavailable; aborting pull to preserve cross-context serialization",
      );
      expect(h.order).not.toContain("apply");
      expect(h.entities.king).toBeDefined();
      expect(h.notifyDeletes).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      if (originalLocks) {
        Object.defineProperty(globalThis.navigator, "locks", originalLocks);
      }
    }
  });
});
