import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onOpfsMutation, type OpfsMutationEvent } from "#lib/utils/opfs.js";
import { parseAdventureSession } from "@codex/adventure-engine";
import { AdventureSessionRepository } from "./adventure-session-repository";
import type { AdventurePackagePinLock } from "./adventure-package-pin-lock";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";

const archivedSession = {
  id: "session-1",
  vaultId: "vault-1",
  status: "archived",
  revision: 3,
};

describe("AdventureSessionRepository backup enumeration", () => {
  const session = (id: string, status: "active" | "archived") => ({
    ...initialSession({
      vaultId: "vault-1",
      title: "Journey",
      premise: "Explore",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
      now: "2026-01-01T00:00:00.000Z",
      idGenerator: () => id,
    }),
    status,
  });
  it("reads active and archived original documents, preserving opaque artwork", async () => {
    const one = {
      ...session("a1", "active"),
      artwork: { version: 2, secret: true },
    };
    const two = session("a2", "archived");
    const directory = {
      async *entries() {
        yield [
          "a1.json",
          {
            kind: "file",
            getFile: async () => ({ text: async () => JSON.stringify(one) }),
          },
        ];
        yield [
          "a2.json",
          {
            kind: "file",
            getFile: async () => ({ text: async () => JSON.stringify(two) }),
          },
        ];
      },
    };
    const repository = new AdventureSessionRepository(
      async () =>
        ({
          getDirectoryHandle: async () => ({
            getDirectoryHandle: async () => directory,
          }),
        }) as never,
    );
    expect(await repository.readAllForBackup("vault-1")).toEqual([one, two]);
  });
  it("distinguishes a missing directory from denied or unreadable documents", async () => {
    let open = async (): Promise<unknown> => {
      throw new DOMException("missing", "NotFoundError");
    };
    const repository = new AdventureSessionRepository(
      async () => ({ getDirectoryHandle: () => open() }) as never,
    );
    expect(await repository.readAllForBackup("vault-1")).toEqual([]);
    open = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
    await expect(repository.readAllForBackup("vault-1")).rejects.toThrow();
    open = async () => ({
      getDirectoryHandle: async () => ({
        async *entries() {
          yield [
            "bad.json",
            {
              kind: "file",
              getFile: async () => ({ text: async () => "invalid json" }),
            },
          ];
        },
      }),
    });
    await expect(repository.readAllForBackup("vault-1")).rejects.toThrow();
  });
  it("does not treat an unavailable Vault or cancelled read as an empty backup", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new DOMException("missing vault", "NotFoundError");
    });
    await expect(repository.readAllForBackup("vault-1")).rejects.toThrow();
    const controller = new AbortController();
    controller.abort();
    await expect(
      repository.readAllForBackup("vault-1", controller.signal),
    ).rejects.toThrow("cancelled");
  });
});

describe("AdventureSessionRepository.deleteArchived", () => {
  it("notifies backup after a durable delete without turning listener failure into a failed delete", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new Error("not used");
    });
    const listener = vi.fn(async () => {
      throw new Error("backup unavailable");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    repository.setChangeListener(listener);
    (repository as any).load = vi.fn(async () => ({
      condition: "normal",
      session: archivedSession,
    }));
    (repository as any).adventuresDirectory = vi.fn(async () => ({
      removeEntry: vi.fn(async () => undefined),
    }));
    await expect(
      repository.deleteArchived("vault-1", "session-1", 3),
    ).resolves.toEqual({ ok: true });
    expect(listener).toHaveBeenCalledWith("vault-1");
    listener.mockClear();
    await repository.deleteArchived("vault-1", "session-1", 2);
    expect(listener).not.toHaveBeenCalled();
    warn.mockRestore();
  });
  it("removes an archived session after its revision is verified", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new Error("not used");
    });
    const removeEntry = vi.fn(async () => undefined);
    (repository as any).load = vi.fn(async () => ({
      condition: "normal",
      session: archivedSession,
    }));
    (repository as any).adventuresDirectory = vi.fn(async () => ({
      removeEntry,
    }));

    await expect(
      repository.deleteArchived("vault-1", "session-1", 3),
    ).resolves.toEqual({ ok: true });
    expect(removeEntry).toHaveBeenCalledWith("session-1.json");
  });

  it("refuses to delete an active session", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new Error("not used");
    });
    (repository as any).load = vi.fn(async () => ({
      condition: "normal",
      session: { ...archivedSession, status: "active" },
    }));
    (repository as any).adventuresDirectory = vi.fn();

    await expect(
      repository.deleteArchived("vault-1", "session-1", 3),
    ).resolves.toEqual({
      ok: false,
      error: expect.objectContaining({
        message: "active-session-cannot-be-deleted",
      }),
    });
    expect((repository as any).adventuresDirectory).not.toHaveBeenCalled();
  });

  it("refuses to delete an archived migration-recovery session", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new Error("not used");
    });
    const removeEntry = vi.fn();
    (repository as any).load = vi.fn(async () => ({
      condition: "migration-recovery",
      session: { ...archivedSession, status: "archived" },
      exportDocument: {},
    }));
    (repository as any).adventuresDirectory = vi.fn(async () => ({
      removeEntry,
    }));

    await expect(
      repository.deleteArchived("vault-1", "session-1", 3),
    ).resolves.toEqual({
      ok: false,
      error: expect.objectContaining({
        message: "migration-recovery-read-only",
      }),
    });
    expect(removeEntry).not.toHaveBeenCalled();
  });
});

describe("AdventureSessionRepository.deleteUnreadable", () => {
  it("removes an unreadable session without attempting to parse it", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new Error("not used");
    });
    const removeEntry = vi.fn(async () => undefined);
    (repository as any).load = vi.fn(async () => ({
      condition: "unreadable",
      entry: {},
      error: new Error("invalid-json"),
    }));
    (repository as any).adventuresDirectory = vi.fn(async () => ({
      removeEntry,
    }));

    await expect(
      repository.deleteUnreadable("vault-1", "broken-1"),
    ).resolves.toEqual({ ok: true });
    expect(removeEntry).toHaveBeenCalledWith("broken-1.json");
  });

  it("does not delete a readable session through the unreadable path", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new Error("not used");
    });
    (repository as any).load = vi.fn(async () => ({
      condition: "normal",
      session: archivedSession,
    }));

    await expect(
      repository.deleteUnreadable("vault-1", "session-1"),
    ).resolves.toEqual({
      ok: false,
      error: expect.objectContaining({ message: "session-is-readable" }),
    });
  });
});

function mockWritableRepository(session: unknown, now?: () => number) {
  const repository = new AdventureSessionRepository(
    async () => {
      throw new Error("not used");
    },
    now ? { clock: { now } } : undefined,
  );
  const writes: string[] = [];
  (repository as any).load = vi.fn(async () => ({
    condition: "normal",
    session,
  }));
  (repository as any).adventuresDirectory = vi.fn(async () => ({
    getFileHandle: async () => ({
      createWritable: async () => ({
        write: async (data: string) => writes.push(data),
        close: async () => undefined,
      }),
    }),
  }));
  return { repository, writes };
}

describe("AdventureSessionRepository.rename", () => {
  it("rejects an empty title without writing", async () => {
    const { repository, writes } = mockWritableRepository(archivedSession);

    await expect(
      repository.rename("vault-1", "session-1", 3, "   "),
    ).resolves.toEqual({
      ok: false,
      error: expect.objectContaining({ message: "title-required" }),
    });
    expect(writes).toHaveLength(0);
  });

  it("rejects a stale revision without writing", async () => {
    const { repository, writes } = mockWritableRepository(archivedSession);

    await expect(
      repository.rename("vault-1", "session-1", 99, "New Title"),
    ).resolves.toEqual({
      ok: false,
      error: expect.objectContaining({ message: "revision-conflict" }),
    });
    expect(writes).toHaveLength(0);
  });

  it("saves the new title and bumps revision without touching other fields", async () => {
    const fixedTime = 1600000000000;
    const { repository, writes } = mockWritableRepository(
      archivedSession,
      () => fixedTime,
    );

    const result = await repository.rename(
      "vault-1",
      "session-1",
      3,
      "  New Title  ",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.session.title).toBe("New Title");
    expect(result.session.revision).toBe(4);
    expect(result.session.status).toBe(archivedSession.status);
    expect(result.session.updatedAt).toBe(new Date(fixedTime).toISOString());
    expect(writes).toHaveLength(1);
    const written = JSON.parse(writes[0]!);
    expect(written.updatedAt).toBe(new Date(fixedTime).toISOString());
  });
});

describe("AdventureSessionRepository.duplicate", () => {
  it("writes an independent copy under a fresh id, defaulted to archived", async () => {
    const fixedTime = 1600000000000;
    const { repository, writes } = mockWritableRepository(
      {
        ...archivedSession,
        status: "active",
        title: "Original",
      },
      () => fixedTime,
    );
    (repository as any).idGenerator = { uuid: () => "session-copy" };

    const result = await repository.duplicate("vault-1", "session-1");
    expect(result).toEqual({ condition: "duplicated", id: "session-copy" });
    expect(writes).toHaveLength(1);
    const written = JSON.parse(writes[0]!);
    expect(written.id).toBe("session-copy");
    expect(written.status).toBe("archived");
    expect(written.revision).toBe(0);
    expect(written.title).toBe("Original");
    expect(written.createdAt).toBe(new Date(fixedTime).toISOString());
    expect(written.updatedAt).toBe(new Date(fixedTime).toISOString());
  });

  it("surfaces an unreadable source without writing", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new Error("not used");
    });
    (repository as any).load = vi.fn(async () => ({
      condition: "unreadable",
      entry: {},
      error: new Error("invalid-json"),
    }));

    const result = await repository.duplicate("vault-1", "broken-1");
    expect(result).toEqual({
      condition: "unreadable",
      error: expect.objectContaining({ message: "invalid-json" }),
    });
  });

  it("refuses to write a pinned duplicate if the package is removed while duplicating", async () => {
    const hash = "d".repeat(64);
    const files = new Map<string, string>();
    const directory = {
      async getDirectoryHandle(name: string) {
        if (name === ".codex" || name === "adventures") return directory;
        throw new DOMException("NotFound", "NotFoundError");
      },
      async getFileHandle(name: string, options?: { create?: boolean }) {
        if (!files.has(name) && !options?.create) {
          throw new DOMException("NotFound", "NotFoundError");
        }
        return {
          async getFile() {
            const text = files.get(name);
            if (text === undefined) {
              throw new DOMException("NotFound", "NotFoundError");
            }
            return {
              async text() {
                return text;
              },
            };
          },
          async createWritable() {
            let next = "";
            return {
              async write(chunk: string) {
                next = chunk;
              },
              async close() {
                files.set(name, next);
              },
              async abort() {},
            };
          },
        };
      },
      async removeEntry(name: string) {
        files.delete(name);
      },
      async *entries() {
        for (const name of files.keys()) yield [name, { kind: "file" }];
      },
    };
    let tail = Promise.resolve();
    const packageLock: AdventurePackagePinLock = async (
      _vaultId,
      _hash,
      operation,
    ) => {
      const prev = tail;
      let release!: () => void;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      try {
        return await operation();
      } finally {
        release();
      }
    };
    let packageAvailable = true;
    const repository = new AdventureSessionRepository(
      async () => directory as never,
      {
        idGenerator: { uuid: () => "session-copy" } as any,
        withPackagePinLock: packageLock,
        hasApprovedPackage: async () => packageAvailable,
      },
    );
    const pinnedOriginal = {
      ...initialSession({
        vaultId: "vault-1",
        title: "Pinned Journey",
        premise: "Explore",
        playerCharacter: {
          kind: "provisional",
          name: "Mara",
          description: "Guide",
        },
        now: "2026-01-01T00:00:00.000Z",
        idGenerator: () => "session-1",
      }),
      status: "archived" as const,
      sourcePackage: {
        packageId: "source-module",
        version: "1.0.0",
        formatVersion: "adventure-json/v1" as const,
        hash,
      },
    };
    files.set("session-1.json", JSON.stringify(pinnedOriginal));

    const originalLoad = repository.load.bind(repository);
    let releaseDuplicateBeforeSave!: () => void;
    let signalDuplicateLoaded!: () => void;
    const duplicateLoaded = new Promise<void>((resolve) => {
      signalDuplicateLoaded = resolve;
    });
    const gateDuplicateBeforeSave = new Promise<void>((resolve) => {
      releaseDuplicateBeforeSave = resolve;
    });
    vi.spyOn(repository, "load").mockImplementationOnce(async (vaultId, id) => {
      const loaded = await originalLoad(vaultId, id);
      signalDuplicateLoaded();
      await gateDuplicateBeforeSave;
      return loaded;
    });

    const duplicatePromise = repository.duplicate("vault-1", "session-1");
    await duplicateLoaded;

    // Delete original session and remove the now-unpinned package under the lock.
    await repository.deleteArchived("vault-1", "session-1", 0);
    await packageLock("vault-1", hash, async () => {
      const pinned = await repository.listPinnedPackageHashes("vault-1");
      expect(pinned.has(hash)).toBe(false);
      packageAvailable = false;
    });

    releaseDuplicateBeforeSave();
    const result = await duplicatePromise;
    expect(result).toEqual({
      condition: "unreadable",
      error: expect.objectContaining({
        message: "adventure-source-package-not-found",
      }),
    });
    expect(files.has("session-copy.json")).toBe(false);
  });
});

describe("AdventureSessionRepository v3 persistence", () => {
  it("round-trips the scenario collection through the stored session document", async () => {
    const files = new Map<string, string>();
    const directory = {
      async getDirectoryHandle(name: string) {
        if (name === ".codex" || name === "adventures") return directory;
        throw new DOMException("NotFound", "NotFoundError");
      },
      async getFileHandle(name: string, options?: { create?: boolean }) {
        if (!options?.create && !files.has(name))
          throw new Error("NotFoundError");
        return {
          kind: "file",
          async getFile() {
            return { text: async () => files.get(name) ?? "" };
          },
          async createWritable() {
            let contents = "";
            return {
              write: async (text: string) => {
                contents = text;
              },
              close: async () => {
                files.set(name, contents);
              },
              abort: async () => undefined,
            };
          },
        };
      },
      async removeEntry(name: string) {
        files.delete(name);
      },
      async *entries() {
        for (const name of files.keys()) yield [name, { kind: "file" }];
      },
    };
    const packageLock = vi.fn(
      async <T>(_vaultId: string, _hash: string, operation: () => Promise<T>) =>
        operation(),
    ) as AdventurePackagePinLock;
    let packageAvailable = true;
    const repository = new AdventureSessionRepository(
      async () => directory as never,
      {
        withPackagePinLock: packageLock,
        hasApprovedPackage: async () => packageAvailable,
      },
    );
    const at = "2026-11-01T10:00:00.000Z";
    const session = parseAdventureSession({
      schemaVersion: 3,
      id: "session-v3",
      vaultId: "vault-1",
      title: "World",
      status: "active",
      createdAt: at,
      updatedAt: at,
      lastPlayedAt: at,
      revision: 0,
      playerCharacter: { kind: "provisional", name: "A", description: "B" },
      premise: "P",
      sourceRecords: [],
      visibleState: {
        objectives: [],
        activeCharacters: [],
        knownFacts: [],
        relationships: [],
      },
      hiddenState: { secrets: [], gmThreads: [] },
      provisionalFacts: [],
      turns: [],
      pendingRoll: null,
      sourcePackage: {
        packageId: "source-module",
        version: "1.0.0",
        formatVersion: "adventure-json/v1",
        hash: "c".repeat(64),
      },
      dicePresets: [],
      resourceCounters: [],
      scenarioCollection: {
        version: 1,
        focusedScenarioId: null,
        items: [
          {
            version: 1,
            id: "scenario-1",
            origin: { kind: "manual", manualId: "manual-1" },
            playerVisible: { rumour: "A rumour", lead: "A lead" },
            gmOnly: { truth: "Hidden truth" },
            status: "open",
            knowledge: "unheard",
            events: [],
            anchorRefs: [],
            secretBindings: { truth: "secret-1", eventIds: {} },
            revealedSecretIds: [],
          },
        ],
      },
    });

    const changed = vi.fn(async () => undefined);
    repository.setChangeListener(changed);
    await expect(repository.savePinned(session)).resolves.toMatchObject({
      ok: true,
    });
    expect(packageLock).toHaveBeenCalledWith(
      "vault-1",
      "c".repeat(64),
      expect.any(Function),
    );
    expect(changed).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledWith("vault-1");
    packageAvailable = false;
    await expect(
      repository.savePinned({ ...session, id: "stale-session" }),
    ).resolves.toMatchObject({
      ok: false,
      error: new Error("adventure-source-package-not-found"),
    });
    expect(files.has("stale-session.json")).toBe(false);
    await expect(repository.save(5, session)).resolves.toMatchObject({
      ok: false,
    });
    expect(changed).toHaveBeenCalledOnce();
    const loaded = await repository.load("vault-1", "session-v3");
    expect(loaded).toMatchObject({
      condition: "normal",
      session: {
        schemaVersion: 3,
        scenarioCollection: {
          items: [{ id: "scenario-1", knowledge: "unheard" }],
        },
      },
    });
  });
});

describe("AdventureSessionRepository.list with several active adventures", () => {
  let originalLocalStorage: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalLocalStorage = Object.getOwnPropertyDescriptor(
      globalThis,
      "localStorage",
    );
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, String(value));
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });
  });

  afterEach(() => {
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  });
  it("keeps every active adventure playable and picks the most recent", async () => {
    const repository = new AdventureSessionRepository(async () => {
      throw new Error("not used");
    });
    const sessions: Record<string, any> = {
      old: {
        id: "old",
        title: "Old",
        status: "active",
        updatedAt: "2026-01-01T00:00:00.000Z",
        revision: 1,
        premise: "p",
      },
      recent: {
        id: "recent",
        title: "Recent",
        status: "active",
        updatedAt: "2026-02-01T00:00:00.000Z",
        revision: 1,
        premise: "p",
      },
    };
    (repository as any).adventuresDirectory = vi.fn(async () => ({
      async *entries() {
        for (const id of Object.keys(sessions))
          yield [`${id}.json`, { kind: "file" }];
      },
    }));
    (repository as any).readFile = vi.fn(async (_v: string, id: string) => ({
      mode: "writable",
      session: sessions[id],
    }));

    const result = await repository.list("vault-1");
    expect(result.effectiveActiveId).toBe("recent");
    expect(result.entries.map((e) => e.loadCondition)).toEqual([
      "normal",
      "normal",
    ]);
  });

  it("surfaces optional sourcePackage on listed entries while keeping unpinned sessions valid", async () => {
    const repository = new AdventureSessionRepository(
      async () => ({}) as never,
    );
    const sessions: Record<string, any> = {
      pinned: {
        id: "pinned",
        title: "Pinned Module",
        status: "active",
        updatedAt: "2026-02-01T00:00:00.000Z",
        revision: 1,
        premise: "p",
        sourcePackage: {
          packageId: "the-last-grind",
          version: "1.0.0",
          formatVersion: "adventure-json/v1",
          hash: "c".repeat(64),
        },
      },
      legacy: {
        id: "legacy",
        title: "Legacy Session",
        status: "archived",
        updatedAt: "2026-01-01T00:00:00.000Z",
        revision: 1,
        premise: "p",
      },
    };
    (repository as any).adventuresDirectory = vi.fn(async () => ({
      async *entries() {
        for (const id of Object.keys(sessions))
          yield [`${id}.json`, { kind: "file" }];
      },
    }));
    (repository as any).readFile = vi.fn(async (_v: string, id: string) => ({
      mode: "writable",
      session: sessions[id],
    }));

    const result = await repository.list("vault-1");
    expect(result.entries[0]?.sourcePackage).toEqual(
      sessions.pinned.sourcePackage,
    );
    expect(result.entries[1]?.sourcePackage).toBeUndefined();
  });

  it("emits OPFS put and delete mutations on session save and delete", async () => {
    const files = new Map<string, string>();
    const adventuresDir = {
      async getFileHandle(name: string, opts?: { create?: boolean }) {
        if (!files.has(name) && !opts?.create) {
          const err = new Error("NotFoundError");
          err.name = "NotFoundError";
          throw err;
        }
        return {
          getFile: async () => ({
            text: async () => files.get(name) ?? "",
          }),
          createWritable: async () => {
            let next = "";
            return {
              write: async (chunk: string) => {
                next = chunk;
              },
              close: async () => {
                files.set(name, next);
              },
              abort: async () => {},
            };
          },
        };
      },
      async removeEntry(name: string) {
        files.delete(name);
      },
      async *entries() {
        for (const name of files.keys()) yield [name, { kind: "file" }];
      },
    };
    const root = {
      getDirectoryHandle: async () => ({
        getDirectoryHandle: async () => adventuresDir,
      }),
    } as unknown as FileSystemDirectoryHandle;

    const repo = new AdventureSessionRepository(async () => root);
    const events: OpfsMutationEvent[] = [];
    const unsub = onOpfsMutation((e) => events.push(e));
    try {
      const s = {
        ...initialSession({
          vaultId: "vault-1",
          title: "Journey",
          premise: "Explore",
          playerCharacter: {
            kind: "provisional",
            name: "Mara",
            description: "Guide",
          },
          now: "2026-01-01T00:00:00.000Z",
          idGenerator: () => "sess-1",
        }),
        status: "archived" as const,
      };
      const saved = await repo.save(null, s);
      expect(saved.ok).toBe(true);
      const deleted = await repo.deleteArchived("vault-1", "sess-1", 0);
      expect(deleted.ok).toBe(true);
      expect(events).toEqual([
        {
          type: "put",
          vaultId: "vault-1",
          filePath: ".codex/adventures/sess-1.json",
        },
        {
          type: "delete",
          vaultId: "vault-1",
          filePath: ".codex/adventures/sess-1.json",
        },
      ]);
    } finally {
      unsub();
    }
  });

  it("orders paginated list() chronologically and enumerates a vault once across pages until invalidated", async () => {
    const repository = new AdventureSessionRepository(
      async () => ({}) as FileSystemDirectoryHandle,
    );
    const readIds: string[] = [];
    let enumerationCount = 0;
    const files = new Map<string, string>([
      ["s-01", "2026-01-01T00:00:01.000Z"],
      ["s-02", "2026-01-01T00:00:05.000Z"],
      ["s-03", "2026-01-01T00:00:02.000Z"],
      ["s-04", "2026-01-01T00:00:04.000Z"],
      ["s-05", "2026-01-01T00:00:03.000Z"],
    ]);
    (repository as any).adventuresDirectory = vi.fn(async () => ({
      async *entries() {
        enumerationCount += 1;
        for (const id of files.keys()) {
          yield [`${id}.json`, { kind: "file" }];
        }
        yield ["notes.txt", { kind: "file" }];
      },
    }));
    (repository as any).readFile = vi.fn(async (_v: string, id: string) => {
      readIds.push(id);
      return {
        mode: "writable",
        session: {
          id,
          title: `Session ${id}`,
          status: "active",
          updatedAt: files.get(id)!,
          revision: 1,
          premise: "p",
        },
      };
    });

    const page1 = await repository.list("vault-1", { offset: 0, limit: 2 });
    expect(page1.entries.map((entry) => entry.id)).toEqual(["s-02", "s-04"]);
    expect(page1.effectiveActiveId).toBe("s-02");
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);
    expect(enumerationCount).toBe(1);
    expect(readIds).toHaveLength(5);

    const page2 = await repository.list("vault-1", { offset: 2, limit: 2 });
    expect(page2.entries.map((entry) => entry.id)).toEqual(["s-05", "s-03"]);
    expect(page2.hasMore).toBe(true);
    expect(page2.nextOffset).toBe(4);
    expect(enumerationCount).toBe(1);
    expect(readIds).toHaveLength(5);

    const page3 = await repository.list("vault-1", { offset: 4, limit: 2 });
    expect(page3.entries.map((entry) => entry.id)).toEqual(["s-01"]);
    expect(page3.hasMore).toBe(false);
    expect(page3.nextOffset).toBe(5);
    expect(enumerationCount).toBe(1);
    expect(readIds).toHaveLength(5);

    // Explicitly invalidating cache forces fresh enumeration on subsequent cached reads.
    files.set("s-06", "2026-01-01T00:00:09.000Z");
    repository.invalidateListCache("vault-1");
    const refreshed = await repository.list("vault-1", {
      offset: 0,
      limit: 2,
      useCache: true,
    });
    expect(refreshed.entries.map((entry) => entry.id)).toEqual([
      "s-06",
      "s-02",
    ]);
    expect(enumerationCount).toBe(2);
  });

  it("invalidates the cached summary list on save and delete", async () => {
    const files = new Map<string, string>();
    let enumerations = 0;
    const adventuresDir = {
      async getFileHandle(name: string, opts?: { create?: boolean }) {
        if (!files.has(name) && !opts?.create) {
          const err = new Error("NotFoundError");
          err.name = "NotFoundError";
          throw err;
        }
        return {
          getFile: async () => ({ text: async () => files.get(name) ?? "" }),
          createWritable: async () => {
            let next = "";
            return {
              write: async (chunk: string) => {
                next = chunk;
              },
              close: async () => {
                files.set(name, next);
              },
              abort: async () => {},
            };
          },
        };
      },
      async removeEntry(name: string) {
        files.delete(name);
      },
      async *entries() {
        enumerations += 1;
        for (const name of files.keys()) yield [name, { kind: "file" }];
      },
    };
    const root = {
      getDirectoryHandle: async () => ({
        getDirectoryHandle: async () => adventuresDir,
      }),
    } as unknown as FileSystemDirectoryHandle;

    const repo = new AdventureSessionRepository(async () => root);
    const s1 = {
      ...initialSession({
        vaultId: "vault-1",
        title: "First",
        premise: "Explore",
        playerCharacter: {
          kind: "provisional",
          name: "Mara",
          description: "Guide",
        },
        now: "2026-01-01T00:00:01.000Z",
        idGenerator: () => "sess-1",
      }),
      status: "archived" as const,
    };
    expect((await repo.save(null, s1)).ok).toBe(true);
    enumerations = 0;

    const beforeSave = await repo.list("vault-1", {
      offset: 0,
      limit: 10,
      useCache: true,
    });
    expect(beforeSave.entries.map((e) => e.id)).toEqual(["sess-1"]);
    expect(enumerations).toBe(1);

    const cachedRepeat = await repo.list("vault-1", {
      offset: 0,
      limit: 10,
      useCache: true,
    });
    expect(cachedRepeat.entries.map((e) => e.id)).toEqual(["sess-1"]);
    expect(enumerations).toBe(1);

    const s2 = initialSession({
      vaultId: "vault-1",
      title: "Second",
      premise: "Newer",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
      now: "2026-01-01T00:00:05.000Z",
      idGenerator: () => "sess-2",
    });
    expect((await repo.save(null, s2)).ok).toBe(true);
    enumerations = 0;

    const afterSave = await repo.list("vault-1", {
      offset: 0,
      limit: 10,
      useCache: true,
    });
    expect(afterSave.entries.map((e) => e.id)).toEqual(["sess-2", "sess-1"]);
    expect(enumerations).toBe(1);

    expect((await repo.deleteArchived("vault-1", "sess-1", 0)).ok).toBe(true);
    enumerations = 0;
    const afterDelete = await repo.list("vault-1", {
      offset: 0,
      limit: 10,
      useCache: true,
    });
    expect(afterDelete.entries.map((e) => e.id)).toEqual(["sess-2"]);
    expect(enumerations).toBe(1);
  });

  it("bypasses summary cache reuse when localStorage access throws (#6169)", async () => {
    let enumerations = 0;
    const files = new Map<string, string>([
      ["s-01", "2026-01-01T00:00:01.000Z"],
    ]);
    const repository = new AdventureSessionRepository(
      async () => ({}) as FileSystemDirectoryHandle,
    );
    (repository as any).adventuresDirectory = vi.fn(async () => ({
      async *entries() {
        enumerations += 1;
        for (const id of files.keys()) {
          yield [`${id}.json`, { kind: "file" }];
        }
      },
    }));
    (repository as any).readFile = vi.fn(async (_v: string, id: string) => ({
      mode: "writable",
      session: {
        id,
        title: `Session ${id}`,
        status: "active",
        updatedAt: files.get(id)!,
        revision: 1,
        premise: "p",
      },
    }));

    // Seed cache while storage works.
    await repository.list("vault-1", { offset: 0, limit: 2, useCache: true });
    expect(enumerations).toBe(1);

    const original = Object.getOwnPropertyDescriptor(
      globalThis,
      "localStorage",
    );
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Access denied", "SecurityError");
      },
    });
    try {
      await repository.list("vault-1", { offset: 0, limit: 2, useCache: true });
      await repository.list("vault-1", { offset: 0, limit: 2, useCache: true });
      expect(enumerations).toBe(3);
    } finally {
      if (original) {
        Object.defineProperty(globalThis, "localStorage", original);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    }
  });
});
