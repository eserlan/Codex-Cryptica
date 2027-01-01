import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  appendVisibilityJournalEntry,
  applyFailClosedTargets,
  createOpfsVisibilityJournalAdapter,
  MAX_VISIBILITY_JOURNAL_BYTES,
  MAX_VISIBILITY_JOURNAL_ENTRIES,
  MAX_VISIBILITY_JOURNAL_TARGETS,
  recoverVisibilityJournal,
  removeVisibilityJournalEntry,
  retireVisibilityJournalEntries,
  VisibilityJournalCapacityError,
  type ConnectionVisibilityJournalAdapter,
  type VisibilityJournalEntry,
} from "./connection-visibility-journal";
import type { LocalEntity } from "./types";

vi.mock("../debug.svelte", () => ({
  debugStore: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function makeMemoryJournalAdapter(): ConnectionVisibilityJournalAdapter & {
  getEntries: () => VisibilityJournalEntry[];
} {
  let stored: VisibilityJournalEntry[] = [];
  return {
    async read() {
      return structuredClone(stored);
    },
    async write(_vaultId, entries) {
      stored = structuredClone(entries);
    },
    getEntries: () => stored,
  };
}

function makeFakeOpfsRoot() {
  const files = new Map<string, string>();
  const makeDir = (prefix: string): FileSystemDirectoryHandle =>
    ({
      kind: "directory",
      name: prefix || "root",
      async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
        const nextPrefix = prefix ? `${prefix}/${name}` : name;
        const exists = [...files.keys()].some((k) =>
          k.startsWith(`${nextPrefix}/`),
        );
        if (!exists && !opts?.create) {
          throw Object.assign(new Error("Not found"), {
            name: "NotFoundError",
          });
        }
        return makeDir(nextPrefix);
      },
      async getFileHandle(name: string, opts?: { create?: boolean }) {
        const full = prefix ? `${prefix}/${name}` : name;
        if (!files.has(full) && !opts?.create) {
          throw Object.assign(new Error("Not found"), {
            name: "NotFoundError",
          });
        }
        return {
          kind: "file",
          name,
          async getFile() {
            return { text: async () => files.get(full) ?? "" };
          },
          async createWritable() {
            let buffer = "";
            return {
              write: async (data: string) => {
                buffer += data;
              },
              close: async () => {
                files.set(full, buffer);
              },
            };
          },
        } as unknown as FileSystemFileHandle;
      },
      async removeEntry(name: string) {
        const full = prefix ? `${prefix}/${name}` : name;
        if (!files.delete(full)) {
          throw Object.assign(new Error("Not found"), {
            name: "NotFoundError",
          });
        }
      },
    }) as unknown as FileSystemDirectoryHandle;

  return { root: makeDir(""), files };
}

function makeEntity(
  id: string,
  connections: LocalEntity["connections"],
): LocalEntity {
  return {
    id,
    title: id,
    type: "character",
    content: "",
    lore: "",
    labels: [],
    aliases: [],
    connections,
    metadata: {},
  } as LocalEntity;
}

describe("connection-visibility-journal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serializes concurrent append and remove calls through the OPFS adapter", async () => {
    const { root, files } = makeFakeOpfsRoot();
    const adapter = createOpfsVisibilityJournalAdapter(async () => root);

    await Promise.all([
      appendVisibilityJournalEntry(adapter, "vault-1", {
        id: "e1",
        failClosedTargets: [],
      }),
      appendVisibilityJournalEntry(adapter, "vault-1", {
        id: "e2",
        failClosedTargets: [],
      }),
    ]);
    expect((await adapter.read("vault-1")).map((e) => e.id).sort()).toEqual([
      "e1",
      "e2",
    ]);

    await removeVisibilityJournalEntry(adapter, "vault-1", "e1");
    await removeVisibilityJournalEntry(adapter, "vault-1", "e2");
    expect(files.has(".codex/connection-visibility-journal.json")).toBe(false);
  });

  it("forces targets hidden on recovery, skips deleted owners, and keeps unresolved entries until disk saves succeed", async () => {
    const adapter = makeMemoryJournalAdapter();
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "op-1",
      failClosedTargets: [
        {
          sourceId: "tobin",
          targetId: "odile",
          type: "parent_of",
          hidden: true,
          label: "Mother",
        },
        {
          sourceId: "odile",
          targetId: "tobin",
          type: "child_of",
          hidden: true,
          label: "Daughter",
        },
        {
          sourceId: "deleted",
          targetId: "tobin",
          type: "knows",
          hidden: true,
          label: "",
        },
      ],
    });

    const entities: Record<string, LocalEntity> = {
      tobin: makeEntity("tobin", [
        { target: "odile", type: "parent_of", label: "Mother", strength: 1 },
      ]),
      odile: makeEntity("odile", [
        {
          target: "tobin",
          type: "child_of",
          label: "Daughter",
          strength: 1,
          hidden: true,
        },
      ]),
    };

    const failFirst = await recoverVisibilityJournal({
      vaultId: "vault-1",
      adapter,
      entities,
      persistEntity: async (entity) => {
        if (entity.id === "tobin") throw new Error("disk full");
      },
    });
    expect(failFirst.recoveredCount).toBe(0);
    expect(failFirst.remainingCount).toBe(1);
    expect(entities.tobin.connections[0].hidden).toBe(true);
    expect(entities.odile.connections[0].hidden).toBe(true);
    expect(adapter.getEntries()).toHaveLength(1);

    const retry = await recoverVisibilityJournal({
      vaultId: "vault-1",
      adapter,
      entities,
      persistEntity: async () => {},
    });
    expect(retry.recoveredCount).toBe(1);
    expect(retry.remainingCount).toBe(0);
    expect(adapter.getEntries()).toHaveLength(0);
  });

  it("applies fail-closed visibility in memory without writing when readOnly is true", async () => {
    const adapter = makeMemoryJournalAdapter();
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "op-1",
      failClosedTargets: [
        {
          sourceId: "tobin",
          targetId: "odile",
          type: "knows",
          hidden: true,
          label: "Spy",
        },
      ],
    });
    const entities: Record<string, LocalEntity> = {
      tobin: makeEntity("tobin", [
        { target: "odile", type: "knows", label: "Spy", strength: 1 },
      ]),
    };
    const persistEntity = vi.fn();

    const result = await recoverVisibilityJournal({
      vaultId: "vault-1",
      adapter,
      entities,
      persistEntity,
      readOnly: true,
    });
    expect(entities.tobin.connections[0].hidden).toBe(true);
    expect(persistEntity).not.toHaveBeenCalled();
    expect(result.remainingCount).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("throws instead of wiping when journal JSON fails schema validation", async () => {
    const { root } = makeFakeOpfsRoot();
    const codexDir = await root.getDirectoryHandle(".codex", { create: true });
    const file = await codexDir.getFileHandle(
      "connection-visibility-journal.json",
      { create: true },
    );
    const writable = await file.createWritable();
    await writable.write('[{"bad": true}]');
    await writable.close();

    const adapter = createOpfsVisibilityJournalAdapter(async () => root);
    await expect(adapter.read("vault-1")).rejects.toThrow(/Invalid/i);

    const recovery = await recoverVisibilityJournal({
      vaultId: "vault-1",
      adapter,
      entities: {},
      persistEntity: async () => {},
    });
    expect(recovery.readFailed).toBe(true);
  });

  it("retires removed entries and prunes superseded targets from older journal entries", async () => {
    const adapter = makeMemoryJournalAdapter();
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "older-partial",
      failClosedTargets: [
        {
          sourceId: "tobin",
          targetId: "odile",
          type: "parent_of",
          hidden: true,
          label: "Mother",
        },
        {
          sourceId: "tobin",
          targetId: "mira",
          type: "parent_of",
          hidden: true,
          label: "Mother",
        },
      ],
    });
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "older-full",
      failClosedTargets: [
        {
          sourceId: "odile",
          targetId: "tobin",
          type: "child_of",
          hidden: true,
          label: "Daughter",
        },
      ],
    });
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "current",
      failClosedTargets: [
        {
          sourceId: "tobin",
          targetId: "odile",
          type: "parent_of",
          hidden: true,
          label: "Mother",
        },
      ],
    });

    await retireVisibilityJournalEntries(adapter, "vault-1", {
      removeEntryId: "current",
      supersededTargets: [
        {
          sourceId: "tobin",
          targetId: "odile",
          type: "parent_of",
          label: "Mother",
          hidden: false,
        },
        {
          sourceId: "odile",
          targetId: "tobin",
          type: "child_of",
          label: "Daughter",
          hidden: false,
        },
      ],
    });

    expect(adapter.getEntries()).toEqual([
      {
        id: "older-partial",
        failClosedTargets: [
          {
            sourceId: "tobin",
            targetId: "mira",
            type: "parent_of",
            hidden: true,
            label: "Mother",
          },
        ],
      },
    ]);
  });

  it("reports remaining entries when writing the updated journal fails during recovery", async () => {
    const adapter = makeMemoryJournalAdapter();
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "op-1",
      failClosedTargets: [
        {
          sourceId: "tobin",
          targetId: "odile",
          type: "parent_of",
          hidden: true,
          label: "Mother",
        },
      ],
    });
    const failingWriteAdapter: ConnectionVisibilityJournalAdapter = {
      read: (vId) => adapter.read(vId),
      write: async () => {
        throw new Error("journal write failed");
      },
    };
    const entities: Record<string, LocalEntity> = {
      tobin: makeEntity("tobin", [
        { target: "odile", type: "parent_of", label: "Mother", strength: 1 },
      ]),
    };

    const result = await recoverVisibilityJournal({
      vaultId: "vault-1",
      adapter: failingWriteAdapter,
      entities,
      persistEntity: async () => {},
    });

    expect(entities.tobin.connections[0].hidden).toBe(true);
    expect(result.recoveredCount).toBe(0);
    expect(result.remainingCount).toBe(1);
  });

  it("batches fail-closed target updates per owner while skipping missing entities and connections", () => {
    const entities: Record<string, LocalEntity> = {
      tobin: makeEntity("tobin", [
        { target: "odile", type: "parent_of", label: "Mother", strength: 1 },
        { target: "mira", type: "parent_of", label: "Mother", strength: 1 },
        { target: "other", type: "knows", label: "Friend", strength: 1 },
      ]),
      odile: makeEntity("odile", [
        { target: "tobin", type: "child_of", label: "Daughter", strength: 1 },
      ]),
      untouched: makeEntity("untouched", []),
    };

    const applied = applyFailClosedTargets(entities, [
      {
        sourceId: "missing-entity",
        targetId: "tobin",
        type: "knows",
        hidden: true,
      },
      {
        sourceId: "tobin",
        targetId: "missing-conn",
        type: "knows",
        hidden: true,
      },
      {
        sourceId: "tobin",
        targetId: "odile",
        type: "parent_of",
        label: "Mother",
        hidden: true,
      },
      {
        sourceId: "tobin",
        targetId: "mira",
        type: "parent_of",
        label: "Mother",
        hidden: true,
      },
      {
        sourceId: "odile",
        targetId: "tobin",
        type: "child_of",
        label: "Daughter",
        hidden: true,
      },
    ]);

    expect(applied.updatedSources.map((s) => s.id).sort()).toEqual([
      "odile",
      "tobin",
    ]);
    expect(applied.entities.tobin.connections[0].hidden).toBe(true);
    expect(applied.entities.tobin.connections[1].hidden).toBe(true);
    expect(applied.entities.tobin.connections[2].hidden).toBeUndefined();
    expect(applied.entities.odile.connections[0].hidden).toBe(true);
    expect(applied.entities.untouched).toBe(entities.untouched);
    expect(Object.keys(applied.patches).sort()).toEqual(["odile", "tobin"]);
  });

  it("coalesces targets across multiple journal entries so each owner is persisted once and partial failures retain only affected entries", async () => {
    const adapter = makeMemoryJournalAdapter();
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "entry-1",
      failClosedTargets: [
        {
          sourceId: "tobin",
          targetId: "odile",
          type: "parent_of",
          label: "Mother",
          hidden: true,
        },
      ],
    });
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "entry-2",
      failClosedTargets: [
        {
          sourceId: "tobin",
          targetId: "mira",
          type: "parent_of",
          label: "Mother",
          hidden: true,
        },
      ],
    });
    await appendVisibilityJournalEntry(adapter, "vault-1", {
      id: "entry-3",
      failClosedTargets: [
        {
          sourceId: "odile",
          targetId: "tobin",
          type: "child_of",
          label: "Daughter",
          hidden: true,
        },
      ],
    });

    const entities: Record<string, LocalEntity> = {
      tobin: makeEntity("tobin", [
        { target: "odile", type: "parent_of", label: "Mother", strength: 1 },
        { target: "mira", type: "parent_of", label: "Mother", strength: 1 },
      ]),
      odile: makeEntity("odile", [
        { target: "tobin", type: "child_of", label: "Daughter", strength: 1 },
      ]),
    };

    const persistEntity = vi.fn(async (entity: LocalEntity) => {
      if (entity.id === "tobin") throw new Error("disk full");
    });

    const result = await recoverVisibilityJournal({
      vaultId: "vault-1",
      adapter,
      entities,
      persistEntity,
    });

    // Tobin appeared in two entries but must be persisted only once per recovery pass.
    expect(
      persistEntity.mock.calls.filter(([e]) => e.id === "tobin"),
    ).toHaveLength(1);
    expect(
      persistEntity.mock.calls.filter(([e]) => e.id === "odile"),
    ).toHaveLength(1);
    expect(entities.tobin.connections[0].hidden).toBe(true);
    expect(entities.tobin.connections[1].hidden).toBe(true);
    expect(entities.odile.connections[0].hidden).toBe(true);
    expect(result.recoveredCount).toBe(1);
    expect(result.remainingCount).toBe(2);
    expect(adapter.getEntries().map((e) => e.id)).toEqual([
      "entry-1",
      "entry-2",
    ]);
  });

  it("coalesces repeated failed batches on the same canonical link targets instead of growing linearly", async () => {
    const adapter = makeMemoryJournalAdapter();

    for (let i = 0; i < 20; i++) {
      await appendVisibilityJournalEntry(adapter, "vault-1", {
        id: `attempt-${i}`,
        failClosedTargets: [
          {
            sourceId: "tobin",
            targetId: "odile",
            type: "parent_of",
            hidden: true,
            label: i % 2 === 0 ? "Mother" : "  mother  ",
          },
          {
            sourceId: "tobin",
            targetId: "odile",
            type: "parent_of",
            hidden: true,
            label: "MOTHER",
          },
          {
            sourceId: "odile",
            targetId: "tobin",
            type: "child_of",
            hidden: true,
            label: "Daughter",
          },
        ],
      });
    }

    const entries = adapter.getEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe("attempt-19");
    expect(entries[0].failClosedTargets).toHaveLength(2);
  });

  it("enforces entry, target, and byte-size capacity limits fail-closed without mutating existing journal entries", async () => {
    const entryAdapter = makeMemoryJournalAdapter();
    for (let i = 0; i < MAX_VISIBILITY_JOURNAL_ENTRIES; i++) {
      await appendVisibilityJournalEntry(entryAdapter, "vault-1", {
        id: `e-${i}`,
        failClosedTargets: [
          {
            sourceId: `s-${i}`,
            targetId: `t-${i}`,
            type: "ally",
            hidden: true,
            label: "",
          },
        ],
      });
    }

    await expect(
      appendVisibilityJournalEntry(entryAdapter, "vault-1", {
        id: "overflow-entry",
        failClosedTargets: [
          {
            sourceId: "s-overflow",
            targetId: "t-overflow",
            type: "ally",
            hidden: true,
            label: "",
          },
        ],
      }),
    ).rejects.toBeInstanceOf(VisibilityJournalCapacityError);
    expect(entryAdapter.getEntries()).toHaveLength(
      MAX_VISIBILITY_JOURNAL_ENTRIES,
    );

    const targetAdapter = makeMemoryJournalAdapter();
    const tooManyTargets = Array.from(
      { length: MAX_VISIBILITY_JOURNAL_TARGETS + 1 },
      (_, i) => ({
        sourceId: `s-${i}`,
        targetId: `t-${i}`,
        type: "ally",
        hidden: true,
        label: "",
      }),
    );
    await expect(
      appendVisibilityJournalEntry(targetAdapter, "vault-1", {
        id: "too-many-targets",
        failClosedTargets: tooManyTargets,
      }),
    ).rejects.toBeInstanceOf(VisibilityJournalCapacityError);
    expect(targetAdapter.getEntries()).toHaveLength(0);

    const byteAdapter = makeMemoryJournalAdapter();
    await expect(
      appendVisibilityJournalEntry(byteAdapter, "vault-1", {
        id: "oversized-bytes",
        failClosedTargets: [
          {
            sourceId: "s-big",
            targetId: "t-big",
            type: "ally",
            hidden: true,
            label: "x".repeat(MAX_VISIBILITY_JOURNAL_BYTES),
          },
        ],
      }),
    ).rejects.toBeInstanceOf(VisibilityJournalCapacityError);
    expect(byteAdapter.getEntries()).toHaveLength(0);
  });

  it("recovers legacy v1 array-format journals on disk and writes v2 format on update", async () => {
    const { root, files } = makeFakeOpfsRoot();
    const codexDir = await root.getDirectoryHandle(".codex", { create: true });
    const file = await codexDir.getFileHandle(
      "connection-visibility-journal.json",
      { create: true },
    );
    const legacyV1: VisibilityJournalEntry[] = [
      {
        id: "legacy-1",
        failClosedTargets: [
          {
            sourceId: "tobin",
            targetId: "odile",
            type: "parent_of",
            hidden: true,
            label: "Mother",
          },
        ],
      },
      {
        id: "legacy-2",
        failClosedTargets: [
          {
            sourceId: "odile",
            targetId: "tobin",
            type: "child_of",
            hidden: true,
            label: "Daughter",
          },
        ],
      },
    ];
    const writable = await file.createWritable();
    await writable.write(JSON.stringify(legacyV1));
    await writable.close();

    const adapter = createOpfsVisibilityJournalAdapter(async () => root);
    const entities: Record<string, LocalEntity> = {
      tobin: makeEntity("tobin", [
        { target: "odile", type: "parent_of", label: "Mother", strength: 1 },
      ]),
      odile: makeEntity("odile", [
        { target: "tobin", type: "child_of", label: "Daughter", strength: 1 },
      ]),
    };

    const partial = await recoverVisibilityJournal({
      vaultId: "vault-1",
      adapter,
      entities,
      persistEntity: async (entity) => {
        if (entity.id === "odile") throw new Error("disk busy");
      },
    });
    expect(partial.recoveredCount).toBe(1);
    expect(partial.remainingCount).toBe(1);
    expect(entities.tobin.connections[0].hidden).toBe(true);
    expect(entities.odile.connections[0].hidden).toBe(true);

    const persistedRaw = JSON.parse(
      files.get(".codex/connection-visibility-journal.json") ?? "null",
    );
    expect(persistedRaw).toEqual({
      version: 2,
      entries: [legacyV1[1]],
    });

    const finished = await recoverVisibilityJournal({
      vaultId: "vault-1",
      adapter,
      entities,
      persistEntity: async () => {},
    });
    expect(finished.recoveredCount).toBe(1);
    expect(finished.remainingCount).toBe(0);
    expect(files.has(".codex/connection-visibility-journal.json")).toBe(false);
  });
});
