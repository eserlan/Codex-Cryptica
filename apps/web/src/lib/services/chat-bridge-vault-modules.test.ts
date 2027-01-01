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
} from "schema";
import { revisionOfScoped, toSharedNote } from "chat-bridge-engine";
import { entityDb } from "#lib/utils/entity-db.js";
import { stringifyEntity } from "#lib/utils/markdown.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import {
  consumeDiagnosticEdgeBudget,
  consumeDiagnosticOpfsBytes,
  MAX_DIAGNOSTICS_OPFS_BYTES,
  measureUtf8Bytes,
  recordScanBytes,
} from "./chat-bridge-vault-budgets";
import {
  parseVaultEntityMarkdown,
  toLocalEntityFromView,
  toVaultEntry,
} from "./chat-bridge-vault-entity";
import {
  getOpfsFileHandle,
  iterateOpfsFiles,
  resolveInactiveVaultHandle,
  verifyReadAccess,
} from "./chat-bridge-vault-storage";
import {
  readEntityFromOpfsFile,
  readInactiveVaultEntity,
} from "./chat-bridge-vault-read";
import { listInactiveVaultEntities } from "./chat-bridge-vault-list";
import { persistInactiveEntityWrite } from "./chat-bridge-vault-persistence";
import {
  createInactiveVaultCommitAliases,
  createInactiveVaultCommitNote,
  createInactiveVaultCommitMove,
} from "./chat-bridge-vault-mutations";
import { createInactiveVaultCreateRecord } from "./chat-bridge-vault-create";
import { createMockOpfs, makeEnvelope } from "./chat-bridge-vault-test-helpers";
import type { InactiveVaultAccessDeps } from "./chat-bridge-vault-types";

const hero = (): LocalEntity =>
  ({
    id: "hero",
    title: "Hero",
    type: "character",
    status: "active",
    labels: [],
    aliases: [],
    connections: [],
    content: "Public",
    lore: "Secret",
    contentLoaded: true,
    _path: ["hero.md"],
  }) as LocalEntity;

let opfs: ReturnType<typeof createMockOpfs>;
let deps: InactiveVaultAccessDeps;
let dir: FileSystemDirectoryHandle;
const envelope = makeEnvelope("vault-b");

beforeEach(async () => {
  opfs = createMockOpfs();
  opfs.seedFile(
    ["vaults", "vault-b", "hero.md"],
    stringifyEntity(hero()),
    1000,
  );
  const handle = await resolveInactiveVaultHandle(
    async () => opfs.rootHandle,
    "vault-b",
  );
  if (!handle.ok) throw new Error(handle.message);
  dir = handle.value;
  deps = {
    getOpfsRoot: async () => opfs.rootHandle,
    getVaultRecord: async () => ({ id: "vault-b" }) as any,
    isAiDisabled: async () => false,
    isGrantValid: async () => true,
    db: entityDb,
    getCodexDb: async () => {
      throw new Error("offline");
    },
    updateLastInternalChange: vi.fn().mockResolvedValue(undefined),
    notifyVaultUpdated: vi.fn(),
    now: () => 2000,
    locks: null,
  };
});
afterEach(async () => {
  await Promise.all(entityDb.tables.map((table) => table.clear()));
  vi.restoreAllMocks();
});

describe("inactive-vault budgets", () => {
  it("counts UTF-8 bytes and accepts the exact scan limit", () => {
    expect(measureUtf8Bytes("é")).toBe(2);
    expect(measureUtf8Bytes(undefined)).toBe(0);
    expect(recordScanBytes({ size: 3 } as File, 2, 5)).toBe(5);
  });
  it("rejects overflow without consuming the byte or edge budget", () => {
    const bytes = { used: MAX_DIAGNOSTICS_OPFS_BYTES };
    expect(() =>
      consumeDiagnosticOpfsBytes({ size: 1 } as File, bytes),
    ).toThrow(VaultGraphAnalysisLimitError);
    expect(bytes.used).toBe(MAX_DIAGNOSTICS_OPFS_BYTES);
    const edges = { used: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES };
    expect(() => consumeDiagnosticEdgeBudget([{}], edges)).toThrow(
      VaultGraphAnalysisLimitError,
    );
    expect(edges.used).toBe(MAX_GRAPH_ANALYSIS_EXAMINED_EDGES);
  });
});

describe("mock OPFS file size", () => {
  it("reports the UTF-8 byte size for multibyte content", async () => {
    const fixture = createMockOpfs();
    fixture.seedFile(["multibyte.txt"], "é");
    const fileHandle = await fixture.rootHandle.getFileHandle("multibyte.txt");

    expect((await fileHandle.getFile()).size).toBe(2);
  });
});

describe("inactive-vault entity mapping", () => {
  it("round-trips view fields while preserving loaded bodies and local fields", () => {
    const entity = hero();
    expect(
      toLocalEntityFromView(toVaultEntry(entity), undefined, entity),
    ).toMatchObject(entity);
    const parsed = parseVaultEntityMarkdown(stringifyEntity(entity), [
      "parent",
      "hero.md",
    ]);
    expect(parsed).toMatchObject({
      id: "hero",
      parent: "parent",
      content: "Public",
    });
  });
  it("filters malformed connections and uses fallback metadata", () => {
    const parsed = parseVaultEntityMarkdown(
      '---\nid: hero\ntitle: 123\ntype: 123\nconnections: [null, {target: ""}, {target: castle}]\n---\nBody',
      ["hero.md"],
    );
    expect(parsed).toMatchObject({
      title: "hero",
      type: "note",
      connections: [{ target: "castle" }],
    });
  });
});

describe("inactive-vault storage", () => {
  it("opens existing files without creating storage", async () => {
    expect(await getOpfsFileHandle(dir, ["hero.md"])).not.toBeNull();
    expect(await getOpfsFileHandle(dir, ["missing.md"])).toBeNull();
    expect(opfs.createCalls.every((call) => !call.create)).toBe(true);
  });
  it("denies revoked grants before opening storage and bounds directory walking", async () => {
    deps.isGrantValid = async () => false;
    expect(await verifyReadAccess("vault-b", deps, envelope)).toMatchObject({
      ok: false,
      errorCode: "grant_revoked",
    });
    const walk = async () => {
      for await (const _entry of iterateOpfsFiles(dir, [], {
        maxVisitedEntries: 0,
      })) {
        /* exhaust */
      }
    };
    await expect(walk()).rejects.toThrow(VaultGraphAnalysisLimitError);
  });
});

describe("inactive-vault reads and listing", () => {
  it("reads a file and lists bodyless descriptions", async () => {
    const handle = await getOpfsFileHandle(dir, ["hero.md"]);
    expect(
      await readEntityFromOpfsFile(handle!, ["hero.md"], "vault-b", entityDb),
    ).toMatchObject({ content: "Public", lore: "Secret" });
    const result = await listInactiveVaultEntities("vault-b", deps, envelope, {
      includeBodies: false,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.get("hero")).toMatchObject({ hasDescription: true });
      expect(result.value.get("hero")).not.toHaveProperty("content");
      expect(result.value.get("hero")).not.toHaveProperty("lore");
    }
  });
  it("rejects oversized reads and entity lists beyond the cap", async () => {
    await expect(
      readInactiveVaultEntity("vault-b", "hero", deps, envelope, {
        maxBytes: 1,
      }),
    ).rejects.toThrow(VaultGraphAnalysisLimitError);
    await expect(
      listInactiveVaultEntities("vault-b", deps, envelope, { maxExamined: 0 }),
    ).rejects.toThrow(VaultGraphAnalysisLimitError);
  });
});

describe("inactive-vault persistence", () => {
  it("writes OPFS and both scoped cache rows before notifying", async () => {
    await persistInactiveEntityWrite(
      dir,
      "vault-b",
      { ...hero(), content: "Changed" },
      deps,
    );
    expect(opfs.readRaw(["vaults", "vault-b", "hero.md"])?.content).toContain(
      "Changed",
    );
    expect(await entityDb.graphEntities.get(["vault-b", "hero"])).toMatchObject(
      { title: "Hero" },
    );
    expect(await entityDb.entityContent.get(["vault-b", "hero"])).toMatchObject(
      { content: "Changed", lore: "Secret" },
    );
    expect(deps.notifyVaultUpdated).toHaveBeenCalledWith("vault-b", ["hero"]);
  });
  it("does not update caches or notify after a file write fails", async () => {
    vi.spyOn(dir, "getFileHandle").mockRejectedValue(new Error("write failed"));
    await expect(
      persistInactiveEntityWrite(dir, "vault-b", hero(), deps),
    ).rejects.toThrow("write failed");
    expect(await entityDb.graphEntities.count()).toBe(0);
    expect(deps.notifyVaultUpdated).not.toHaveBeenCalled();
  });
});

describe("inactive-vault mutations", () => {
  it("commits aliases with a scoped revision", async () => {
    const before = toSharedNote(
      toVaultEntry(hero()),
      { content: "Public", lore: "Secret" },
      false,
    );
    const revision = await revisionOfScoped("vault-b", before);
    const commit = createInactiveVaultCommitAliases(envelope, deps);
    expect(
      await commit(
        { ...before, gmOnlyLore: before.lore },
        {
          id: "hero",
          revision,
          requestId: "alias",
          add: ["Champion"],
          remove: [],
        },
        () => true,
      ),
    ).toMatchObject({ status: "saved", aliases: ["Champion"] });
  });
  it("preserves no-op metadata commits and refuses alias overflow without writing", async () => {
    const before = toSharedNote(
      toVaultEntry(hero()),
      { content: "Public", lore: "Secret" },
      false,
    );
    const revision = await revisionOfScoped("vault-b", before);
    const commit = createInactiveVaultCommitAliases(envelope, deps);
    const edit = {
      id: "hero",
      revision,
      requestId: "aliases",
      remove: ["missing"],
    };
    expect(await commit(before, edit, () => true)).toMatchObject({
      status: "saved",
      aliases: [],
    });
    expect(
      await commit(
        before,
        {
          ...edit,
          add: Array.from({ length: 17 }, (_, index) => `Alias ${index}`),
        },
        () => true,
      ),
    ).toEqual({ status: "invalid" });
    expect(deps.notifyVaultUpdated).not.toHaveBeenCalled();
  });
  it("keeps move-specific missing and stale revision refusals", async () => {
    const before = toSharedNote(
      toVaultEntry(hero()),
      { content: "Public", lore: "Secret" },
      false,
    );
    const commit = createInactiveVaultCommitMove(envelope, deps);
    const edit = {
      id: "hero",
      revision: "stale",
      requestId: "move",
      newParentId: null,
    };
    expect(await commit(before, edit, () => true)).toEqual({
      status: "conflict",
      reason: "stale_revision",
    });
    expect(
      await commit({ ...before, id: "missing" }, edit, () => true),
    ).toEqual({ status: "invalid", reason: "missing_entity" });
    expect(deps.notifyVaultUpdated).not.toHaveBeenCalled();
  });
  it("checks cancellation again after lock acquisition and access validation", async () => {
    const before = toSharedNote(
      toVaultEntry(hero()),
      { content: "Public", lore: "Secret" },
      false,
    );
    let current = true;
    deps.isGrantValid = async () => {
      current = false;
      return true;
    };
    const commit = createInactiveVaultCommitNote(envelope, deps);
    expect(
      await commit(
        before,
        {
          id: "hero",
          revision: "stale",
          requestId: "edit",
          field: "title",
          body: "Changed",
        },
        () => current,
      ),
    ).toBe("unavailable");
    expect(deps.notifyVaultUpdated).not.toHaveBeenCalled();
  });
  it("rejects cancelled, wrong-vault, editing and stale note edits without writing", async () => {
    const before = toSharedNote(
      toVaultEntry(hero()),
      { content: "Public", lore: "Secret" },
      false,
    );
    const edit = {
      id: "hero",
      revision: "stale",
      requestId: "edit",
      field: "title" as const,
      body: "Changed",
    };
    const commit = createInactiveVaultCommitNote(envelope, deps);
    expect(
      await commit({ ...before, gmOnlyLore: before.lore }, edit, () => false),
    ).toBe("unavailable");
    expect(
      await commit(before, { ...edit, expectedVaultId: "other" }, () => true),
    ).toBe("unavailable");
    deps.isEntityEditing = () => true;
    expect(
      await commit({ ...before, gmOnlyLore: before.lore }, edit, () => true),
    ).toBe("editing");
    deps.isEntityEditing = () => false;
    expect(
      await commit({ ...before, gmOnlyLore: before.lore }, edit, () => true),
    ).toBe("conflict");
    expect(deps.notifyVaultUpdated).not.toHaveBeenCalled();
  });
});

describe("inactive-vault creation", () => {
  it("creates records and links, refusing duplicate titles and links", async () => {
    const create = createInactiveVaultCreateRecord(envelope, deps);
    const command = {
      name: "create_entity" as const,
      requestId: "create",
      title: "Castle",
      content: "A keep",
    };
    expect(await create(command, () => true)).toEqual({
      status: "saved",
      id: "castle",
    });
    expect(await create(command, () => true)).toEqual({ status: "conflict" });
    const link = {
      name: "create_relationship" as const,
      requestId: "link",
      sourceId: "hero",
      targetId: "castle",
      relation: "knows",
    };
    expect(await create(link, () => true)).toEqual({
      status: "saved",
      id: "hero",
    });
    expect(await create(link, () => true)).toEqual({ status: "conflict" });
  });
  it("refuses missing parents and cancelled commands", async () => {
    const create = createInactiveVaultCreateRecord(envelope, deps);
    expect(
      await create(
        {
          name: "create_entity",
          requestId: "create",
          title: "Castle",
          parentId: "missing",
        },
        () => true,
      ),
    ).toEqual({ status: "invalid" });
    expect(
      await create(
        { name: "create_entity", requestId: "create", title: "Castle" },
        () => false,
      ),
    ).toEqual({ status: "unavailable" });
    expect(deps.notifyVaultUpdated).not.toHaveBeenCalled();
  });
});
