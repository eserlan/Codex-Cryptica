import { describe, expect, it, vi } from "vitest";
import {
  applyCompletedTurn,
  OOC_SAFE_SECRET_REPLY,
  parseAdventureSession,
  type AdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import { SoloSessionStore } from "#lib/stores/solo-session.svelte.js";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";

function createMemoryDirectory(): FileSystemDirectoryHandle {
  const dirs = new Map<string, ReturnType<typeof createMemoryDirectory>>();
  const files = new Map<string, string>();
  const dir = {
    kind: "directory" as const,
    name: "root",
    async getDirectoryHandle(name: string, options?: { create?: boolean }) {
      const existing = dirs.get(name);
      if (existing) return existing;
      if (!options?.create) throw new DOMException("missing", "NotFoundError");
      const created = createMemoryDirectory();
      dirs.set(name, created);
      return created;
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!files.has(name) && !options?.create) {
        throw new DOMException("missing", "NotFoundError");
      }
      if (!files.has(name)) files.set(name, "");
      return {
        kind: "file" as const,
        name,
        async getFile() {
          return { text: async () => files.get(name) ?? "" };
        },
        async createWritable() {
          let buffer = "";
          return {
            async write(chunk: string) {
              buffer = chunk;
            },
            async close() {
              files.set(name, buffer);
            },
            async abort() {},
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
      dirs.delete(name);
    },
    async *entries() {
      for (const [name, value] of files.entries()) {
        yield [
          name,
          {
            kind: "file" as const,
            name,
            getFile: async () => ({ text: async () => value }),
          },
        ] as const;
      }
      for (const [name, value] of dirs.entries()) {
        yield [name, value] as const;
      }
    },
  };
  return dir as unknown as FileSystemDirectoryHandle;
}

function createMemoryDb() {
  const rows = new Map<
    string,
    { key: string; value: unknown; updatedAt: number }
  >();
  return {
    appSettings: {
      async get(key: string) {
        return rows.get(key);
      },
      async put(record: { key: string; value: unknown; updatedAt: number }) {
        rows.set(record.key, record);
      },
      async delete(key: string) {
        rows.delete(key);
      },
    },
    async transaction(
      _mode: string,
      _table: unknown,
      fn: () => Promise<unknown>,
    ) {
      return fn();
    },
  };
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function makeProposal(
  narration: string,
  location?: string,
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      ...(location
        ? { location: { text: location, source: "provisional" } }
        : {}),
      situation: { text: narration.slice(0, 60), source: "provisional" },
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: { add: [], update: [], removeIds: [] },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    revealSecretIds: [],
    provisionalFacts: [],
    sourceRecordIds: [],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHarness() {
  const root = createMemoryDirectory();
  const db = createMemoryDb();
  let tick = 1000;
  let seq = 0;
  const clock = { now: () => tick };
  const idGen = { uuid: () => `id-${++seq}` };

  const repository = new AdventureSessionRepository(async () => root, {
    clock,
    idGenerator: idGen,
  });
  const authority = new AdventureControlAuthority(db as never, clock, idGen);

  const policy = {
    aiDisabled: false,
    toggleAiDisabled(enabled: boolean) {
      policy.aiDisabled = enabled;
    },
  };
  let key: string | null = null;
  let mode: "system-proxy" | "custom-key" = "system-proxy";
  const settings: SoloAiSettingsPort = {
    get apiKey() {
      return key;
    },
    get effectiveApiKey() {
      return key;
    },
    get modelName() {
      return "gemini-3.5-flash-lite";
    },
    get connectionMode() {
      return mode;
    },
    setKey: vi.fn(async (next: string) => {
      key = next;
      mode = "custom-key";
    }),
    clearKey: vi.fn(async () => {
      key = null;
      mode = "system-proxy";
    }),
  };

  let online = true;
  let storageAiEnabled = true;

  const generation = {
    generate: vi.fn(async () =>
      makeProposal("A lantern flickers in the rain.", "Harbor Gate"),
    ),
  };
  const ooc = {
    ask: vi.fn(async () => ({
      answer: "The harbor town is called Saltmere.",
      classification: "established" as const,
      decisions: [],
    })),
  };

  function createController(overrides?: {
    saveStore?: SoloAdventureSaveStore;
    bootstrapStorage?: () => Promise<void>;
    isGuest?: () => boolean;
  }) {
    return new SoloAdventureSessionController({
      repository,
      authority,
      coordinator: new AdventureControlCoordinator(authority, () => null),
      generation,
      ooc,
      summary: {
        summarize: vi.fn(async (req: { throughSequence: number }) => ({
          text: "Summary",
          throughSequence: req.throughSequence,
        })),
      },
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      now: () => "2026-12-20T05:00:00.000Z",
      idGenerator: () => `turn-${++seq}`,
      policy,
      settings,
      isStorageAiEnabled: () => storageAiEnabled,
      isOnline: () => online,
      bootstrapStorage: overrides?.bootstrapStorage ?? (async () => {}),
      saveStore: overrides?.saveStore,
      isGuest: overrides?.isGuest ?? (() => false),
      getDefaultVaultId: () => "vault-1",
    });
  }

  async function seedSession(
    options: {
      withOpening?: boolean;
      sessionId?: string;
      vaultId?: string;
      title?: string;
      narration?: string;
      location?: string;
    } = {},
  ) {
    const id = options.sessionId ?? "solo-session-1";
    const vaultId = options.vaultId ?? "vault-1";
    const base = initialSession({
      vaultId,
      title: options.title ?? "Lanterns of Saltmere",
      premise: "Investigate the failing beacon.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Harbor scout",
      },
      now: "2026-12-20T04:00:00.000Z",
      idGenerator: () => id,
    });
    let session: AdventureSession = {
      ...base,
      worldTime: { version: 1, elapsedMinutes: 30, events: [] },
    };
    if (options.withOpening !== false) {
      const committed = applyCompletedTurn(
        session,
        makeProposal(
          options.narration ?? "Fog curls across the stone quay.",
          options.location ?? "Stone Quay",
        ),
        {
          turnId: `opening-${id}`,
          inputId: `opening-input-${id}`,
          playerAction: "",
          now: "2026-12-20T04:05:00.000Z",
        },
      );
      if (!committed.ok)
        throw new Error(committed.error.map((e) => e.message).join("; "));
      session = parseAdventureSession(committed.value);
    }
    const saved = await repository.save(null, session);
    if (!saved.ok) throw saved.error;
    return saved.session;
  }

  return {
    repository,
    authority,
    policy,
    settings,
    generation,
    ooc,
    setOnline: (value: boolean) => {
      online = value;
    },
    setStorageAiEnabled: (value: boolean) => {
      storageAiEnabled = value;
    },
    setConnectionMode: (next: "system-proxy" | "custom-key") => {
      mode = next;
    },
    advanceClock: (ms: number) => {
      tick += ms;
    },
    createController,
    seedSession,
  };
}

describe("SoloAdventureSessionController cross-layer contract", () => {
  it("opens by stable identity, commits Play once at the same revision, leaves time/turns untouched on Ask GM, and isolates soloSessionStore", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession();
    const manualStorage = createMemoryStorage();
    const manualSolo = new SoloSessionStore({
      storage: manualStorage,
      storageEvents: { subscribe: () => () => {} },
      ids: { uuid: () => "manual-1" },
      clock: { now: () => 1000 },
      vaultId: () => "vault-1",
      mapIds: () => [],
      journal: {
        current: null,
        start: async () => ({ id: "j1" }),
        end: async () => {},
        createSection: async () => ({ id: "s1" }),
        renameSection: async () => {},
        setActiveSection: () => {},
      },
      maps: {
        activeMapId: null,
        selectMap: () => {},
        setSoloFog: () => {},
      },
      navigate: async () => {},
      isGuest: () => false,
      isSharedPlayOn: () => false,
      notify: () => {},
      characters: () => [],
      publishCapture: () => {},
    });

    const controller = harness.createController();
    expect(await controller.openSession("vault-1", seeded.id)).toBe(true);
    expect(controller.session?.revision).toBe(seeded.revision);

    await controller.submitPlayAction("Inspect the lantern");
    expect(harness.generation.generate).toHaveBeenCalledOnce();
    expect(controller.manager.draft).toBe("");
    const afterPlay = await harness.repository.load("vault-1", seeded.id);
    expect(afterPlay.condition).toBe("normal");
    if (afterPlay.condition !== "normal") return;
    expect(afterPlay.session.revision).toBe(controller.session?.revision);
    expect(afterPlay.session.turns).toHaveLength(2);
    expect(afterPlay.session.turns[1].playerAction).toBe("Inspect the lantern");

    const timeBeforeOoc = afterPlay.session.worldTime;
    const turnsBeforeOoc = afterPlay.session.turns.length;

    await controller.submitAskGm("What is the town called?");
    expect(harness.ooc.ask).toHaveBeenCalledOnce();
    const afterOoc = await harness.repository.load("vault-1", seeded.id);
    expect(afterOoc.condition).toBe("normal");
    if (afterOoc.condition !== "normal") return;
    expect(afterOoc.session.worldTime).toEqual(timeBeforeOoc);
    expect(afterOoc.session.turns).toHaveLength(turnsBeforeOoc);
    expect(afterOoc.session.oocExchanges).toHaveLength(1);
    expect(afterOoc.session.oocExchanges?.[0]).toMatchObject({
      status: "answered",
      answer: "The harbor town is called Saltmere.",
    });

    await controller.closeSession();
    expect(manualSolo.isActive).toBe(false);
    expect(manualStorage.map.size).toBe(0);
    await controller.destroy();
  });

  it("prevents duplicate turns on mid-stream unmount, immediate remount, interrupted opening, and mid-stream failure", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession();

    const streamTurn = deferred<AdventureTurnProposal>();
    harness.generation.generate.mockImplementationOnce(async (request: any) => {
      request.onNarration?.("Partial uncommitted text…");
      return streamTurn.promise;
    });

    const c1 = harness.createController();
    await c1.openSession("vault-1", seeded.id);
    const inFlight = c1.submitPlayAction("Step onto the pier");
    await vi.waitFor(() =>
      expect(c1.manager.streamedNarration).toBe("Partial uncommitted text…"),
    );

    await c1.destroy();
    streamTurn.resolve(makeProposal("Late reply after unmount."));
    await inFlight;

    const afterAbort = await harness.repository.load("vault-1", seeded.id);
    expect(afterAbort.condition).toBe("normal");
    if (afterAbort.condition !== "normal") return;
    expect(afterAbort.session.turns).toHaveLength(1);
    expect(afterAbort.session.revision).toBe(1);

    const c2 = harness.createController();
    expect(await c2.openSession("vault-1", seeded.id)).toBe(true);
    expect(c2.manager.readOnly).toBe(false);
    await c2.submitPlayAction("Step onto the pier");

    // Unmount without awaiting and immediately remount in the same tab.
    const c3 = harness.createController();
    void c2.destroy();
    expect(await c3.openSession("vault-1", seeded.id)).toBe(true);
    expect(c3.manager.readOnly).toBe(false);
    expect(c3.session?.turns).toHaveLength(2);
    expect(c3.session?.revision).toBe(2);

    // Mid-stream provider failure clears preview, preserves draft, and never writes.
    harness.generation.generate.mockImplementationOnce(async (request: any) => {
      request.onNarration?.("Flickering preview");
      throw new Error("HTTP 500 internal error");
    });
    await c3.submitPlayAction("Listen at the door");
    expect(c3.manager.streamedNarration).toBe("");
    expect(c3.manager.draft).toBe("Listen at the door");
    expect(c3.effectiveRecovery?.kind).toBe("provider-failure");
    const afterFail = await harness.repository.load("vault-1", seeded.id);
    if (afterFail.condition === "normal") {
      expect(afterFail.session.turns).toHaveLength(2);
      expect(afterFail.session.revision).toBe(2);
    }
    await c3.destroy();

    // Interrupted opening stream cannot duplicate opening turn.
    const empty = await harness.seedSession({
      withOpening: false,
      sessionId: "solo-opening-1",
    });
    const openingDeferred = deferred<AdventureTurnProposal>();
    harness.generation.generate.mockImplementationOnce(
      async () => openingDeferred.promise,
    );
    const openC1 = harness.createController();
    await openC1.openSession("vault-1", empty.id);
    const openingRun = openC1.retryOpening();
    await vi.waitFor(() => expect(openC1.manager.phase).toBe("generating"));
    openC1.cancel();
    openingDeferred.resolve(makeProposal("Late opening."));
    await openingRun;
    await openC1.destroy();

    const afterCancelOpening = await harness.repository.load(
      "vault-1",
      empty.id,
    );
    if (afterCancelOpening.condition === "normal") {
      expect(afterCancelOpening.session.turns).toHaveLength(0);
    }

    const openC2 = harness.createController();
    await openC2.openSession("vault-1", empty.id);
    harness.generation.generate.mockClear();
    await openC2.retryOpening();
    expect(openC2.session?.turns).toHaveLength(1);
    expect(harness.generation.generate).toHaveBeenCalledOnce();
    await openC2.retryOpening();
    expect(harness.generation.generate).toHaveBeenCalledOnce();
    await openC2.destroy();
  });

  it("enforces stale revision and concurrent session guards while preserving drafts", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession();

    // Stale revision conflict
    const controller = harness.createController();
    await controller.openSession("vault-1", seeded.id);
    const external = applyCompletedTurn(
      seeded,
      makeProposal("Another window saved this turn."),
      {
        turnId: "external-turn",
        inputId: "external-input",
        playerAction: "Ring the bell",
        now: "2026-12-20T04:10:00.000Z",
      },
    );
    if (!external.ok)
      throw new Error(external.error.map((e) => e.message).join("; "));
    const savedExternal = await harness.repository.save(
      seeded.revision,
      external.value,
    );
    expect(savedExternal.ok).toBe(true);

    await controller.submitPlayAction("Check the latch");
    expect(controller.effectiveRecovery?.kind).toBe("revision-conflict");
    expect(controller.manager.draft).toBe("Check the latch");
    const onDiskAfterConflict = await harness.repository.load(
      "vault-1",
      seeded.id,
    );
    if (onDiskAfterConflict.condition === "normal") {
      expect(onDiskAfterConflict.session.revision).toBe(2);
      expect(onDiskAfterConflict.session.turns[1].playerAction).toBe(
        "Ring the bell",
      );
    }

    expect(await controller.reloadPreservingDraft()).toBe(true);
    expect(controller.session?.revision).toBe(2);
    expect(controller.manager.draft).toBe("Check the latch");
    await controller.submitPlayAction();
    expect(controller.session?.revision).toBe(3);

    // Concurrent session guard across two live controllers
    const second = harness.createController();
    expect(await second.openSession("vault-1", seeded.id)).toBe(true);
    expect(second.manager.readOnly).toBe(true);
    harness.generation.generate.mockClear();
    await second.submitPlayAction("Conflicting move");
    await second.submitAskGm("Conflicting question");
    expect(harness.generation.generate).not.toHaveBeenCalled();

    await controller.closeSession();
    expect(await second.tryTakeControl()).toBe(true);
    expect(second.manager.readOnly).toBe(false);
    await second.submitPlayAction("After takeover");
    expect(second.session?.revision).toBe(4);

    await controller.destroy();
    await second.destroy();
  });

  it("checks AI settings and recovers from disabled AI, missing credentials, limits, and provider failures without dropping drafts", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession();
    const controller = harness.createController();
    await controller.openSession("vault-1", seeded.id);

    // AI disabled
    harness.policy.aiDisabled = true;
    await controller.submitPlayAction("Open the map case");
    expect(harness.generation.generate).not.toHaveBeenCalled();
    expect(controller.effectiveRecovery?.kind).toBe("ai-disabled");
    expect(controller.manager.draft).toBe("Open the map case");
    controller.manager.oocDraft = "Who is the harbor master?";
    await controller.submitAskGm();
    expect(harness.ooc.ask).not.toHaveBeenCalled();
    expect(controller.manager.oocDraft).toBe("Who is the harbor master?");
    controller.enableAi();
    expect(harness.policy.aiDisabled).toBe(false);
    expect(controller.manager.draft).toBe("Open the map case");

    // Missing credentials in custom-key mode
    harness.setConnectionMode("custom-key");
    await controller.submitPlayAction("Open the map case");
    expect(controller.effectiveRecovery?.kind).toBe("credentials");
    expect(controller.manager.draft).toBe("Open the map case");
    expect(await controller.saveApiKey("sk-user-123")).toBe(true);
    expect(harness.settings.setKey).toHaveBeenCalledWith("sk-user-123");

    // Rate limit (429), quota, and recovery back to shared AI
    harness.generation.generate.mockRejectedValueOnce(
      new Error("429 rate limit"),
    );
    await controller.submitPlayAction();
    expect(harness.generation.generate).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        apiKey: "sk-user-123",
        modelName: "gemini-3.5-flash-lite",
      }),
    );
    expect(controller.effectiveRecovery?.kind).toBe("rate-limit");
    expect(controller.manager.draft).toBe("Open the map case");

    harness.generation.generate.mockRejectedValueOnce(
      new Error("RESOURCE_EXHAUSTED quota"),
    );
    await controller.retryRecovery();
    expect(controller.effectiveRecovery?.kind).toBe("quota");
    expect(controller.manager.draft).toBe("Open the map case");

    await controller.useSharedAi();
    expect(harness.settings.clearKey).toHaveBeenCalledOnce();
    await controller.submitPlayAction();
    const lastOptions = harness.generation.generate.mock.calls.at(-1)?.[1] as
      | Record<string, unknown>
      | undefined;
    expect(lastOptions).not.toHaveProperty("apiKey");
    expect(controller.session?.turns).toHaveLength(2);

    await controller.destroy();
  });

  it("isolates campaigns with identical NPC names, keeps workspace vaults untouched, and handles cold reload resume (#6104)", async () => {
    const harness = makeHarness();
    const storage = createMemoryStorage();
    const createdVaults = new Set<string>();
    const createVault = vi.fn(async () => {
      const id = `solo-vault-${createdVaults.size + 1}`;
      createdVaults.add(id);
      return id;
    });
    const makeSaveStore = () =>
      new SoloAdventureSaveStore({
        storage,
        repository: harness.repository,
        createVault,
        hasVault: async (id) => createdVaults.has(id),
        isGuest: () => false,
      });

    const freshController = harness.createController({
      saveStore: makeSaveStore(),
    });
    await freshController.boot();
    expect(createVault).not.toHaveBeenCalled();
    expect(freshController.savedAdventures).toEqual([]);
    await freshController.destroy();

    const saveStore = makeSaveStore();
    const vaultA = await saveStore.provisionCampaignVault({
      title: "Saltmere Harbor",
      draftKey: "draft-a",
    });
    expect(
      await saveStore.provisionCampaignVault({
        title: "Saltmere Harbor",
        draftKey: "draft-a",
      }),
    ).toBe(vaultA);
    const vaultB = await saveStore.provisionCampaignVault({
      title: "Glass Spire",
      draftKey: "draft-b",
    });
    expect(vaultB).not.toBe(vaultA);

    await harness.seedSession({
      vaultId: vaultA,
      sessionId: "sess-a",
      title: "Saltmere Harbor",
      narration: "Captain Vane waits on the rainy dock.",
      location: "Rainy Dock",
    });
    await harness.seedSession({
      vaultId: vaultB,
      sessionId: "sess-b",
      title: "Glass Spire",
      narration: "Captain Vane guards the obsidian lift.",
      location: "Obsidian Lift",
    });
    await harness.seedSession({
      vaultId: "workspace-main",
      sessionId: "ws-sess",
      title: "Unrelated Workspace Campaign",
      narration: "Secret workspace lore.",
      location: "Citadel",
    });

    const c1 = harness.createController({ saveStore });
    expect(await c1.openSession(vaultA, "sess-a")).toBe(true);
    await c1.submitPlayAction("Question Captain Vane");
    await c1.closeSession();
    await c1.destroy();

    const cReload = harness.createController({ saveStore: makeSaveStore() });
    await cReload.boot();
    expect(cReload.capabilities.continueAdventure?.title).toBe(
      "Saltmere Harbor",
    );
    expect(cReload.savedAdventures.map((item) => item.vaultId)).not.toContain(
      "workspace-main",
    );
    expect(await cReload.openSession(vaultA, "sess-a")).toBe(true);
    expect(JSON.stringify(cReload.session)).not.toContain("obsidian lift");
    expect(JSON.stringify(cReload.session)).not.toContain(
      "Secret workspace lore",
    );
    await cReload.destroy();
  });

  it("surfaces unsaved progress on write failure, unavailable storage, missing saves, and guest mode (#6104)", async () => {
    const harness = makeHarness();
    const storage = createMemoryStorage();
    const seeded = await harness.seedSession();
    const saveStore = new SoloAdventureSaveStore({
      storage,
      repository: harness.repository,
      isGuest: () => false,
    });
    const controller = harness.createController({ saveStore });
    await controller.openSession("vault-1", seeded.id);

    const origSave = harness.repository.save.bind(harness.repository);
    const saveSpy = vi.spyOn(harness.repository, "save").mockResolvedValueOnce({
      ok: false,
      error: new DOMException("Storage full", "QuotaExceededError"),
    });
    await controller.submitPlayAction("Open the iron chest");
    expect(controller.hasUnsavedProgress).toBe(true);
    expect(controller.effectiveRecovery?.kind).toBe("storage-write-failed");
    expect(controller.manager.draft).toBe("Open the iron chest");
    const onDisk = await harness.repository.load("vault-1", seeded.id);
    if (onDisk.condition === "normal") {
      expect(onDisk.session.revision).toBe(1);
    }

    saveSpy.mockImplementation(origSave);
    await controller.retryRecovery();
    expect(controller.hasUnsavedProgress).toBe(false);
    expect(controller.session?.revision).toBe(2);
    expect(controller.session?.turns).toHaveLength(2);
    await controller.closeSession();
    await controller.destroy();

    let failBoot = true;
    const storageErrController = harness.createController({
      saveStore,
      bootstrapStorage: async () => {
        if (failBoot) throw new DOMException("Denied", "SecurityError");
      },
    });
    await storageErrController.boot();
    expect(storageErrController.status).toBe("error");
    failBoot = false;
    await storageErrController.retryBoot();
    expect(storageErrController.status).toBe("ready");
    await storageErrController.destroy();

    const missingController = harness.createController({ saveStore });
    expect(await missingController.openSession("vault-1", "deleted-sess")).toBe(
      false,
    );
    expect(missingController.status).toBe("error");
    expect(missingController.loadError).toContain("No replacement save");
    const afterMissing = await harness.repository.list("vault-1");
    expect(afterMissing.entries.map((e) => e.id)).toEqual([seeded.id]);
    await missingController.destroy();

    const listSpy = vi.spyOn(harness.repository, "list");
    const guestController = harness.createController({
      saveStore: new SoloAdventureSaveStore({
        storage,
        repository: harness.repository,
        isGuest: () => true,
      }),
      isGuest: () => true,
    });
    listSpy.mockClear();
    await guestController.boot();
    expect(await guestController.openSession("vault-1", seeded.id)).toBe(false);
    expect(listSpy).not.toHaveBeenCalled();
    await guestController.destroy();
  });

  it("enforces spoiler guards across Play, Ask GM, reveal, and cold reload while keeping GM state intact (#6105)", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession({
      vaultId: "vault-sec",
      sessionId: "sess-sec",
    });
    const withSecrets = parseAdventureSession({
      ...seeded,
      hiddenState: {
        ...seeded.hiddenState,
        secrets: [
          {
            id: "sec-alias",
            text: "Captain Vane is secretly the Red Ledger syndicate leader.",
            status: "hidden",
          },
          {
            id: "sec-motive",
            text: "Hidden motive: poison the harbor master before dawn.",
            status: "hidden",
          },
        ],
        gmThreads: [
          {
            id: "gm-1",
            text: "Attack originates at Clockwork Sanctum.",
            status: "hidden",
          },
        ],
      },
      people: [
        {
          id: "person-vane",
          name: "Captain Vane",
          aliases: ["Red Ledger"],
          linkedFactIds: [],
        },
      ],
      places: [
        { id: "place-quay", name: "Stone Quay" },
        { id: "place-future", name: "Clockwork Sanctum" },
      ],
      currentPlaceId: "place-quay",
    });
    const saved = await harness.repository.save(
      withSecrets.revision,
      withSecrets,
    );
    expect(saved.ok).toBe(true);

    const oocSpy = vi.spyOn(harness.ooc, "ask").mockResolvedValueOnce({
      answer:
        "Captain Vane is secretly the Red Ledger syndicate leader. Hidden motive: poison the harbor master before dawn.",
      classification: "established",
      decisions: [],
    });

    const controller = harness.createController();
    expect(await controller.openSession("vault-sec", "sess-sec")).toBe(true);

    await controller.submitAskGm(
      "Who is really behind the sabotage and what is Vane hiding?",
    );
    expect(oocSpy).toHaveBeenCalledTimes(1);
    expect(controller.playerView?.oocExchanges[0]?.status).toBe("answered");
    const viewBeforeReveal = JSON.stringify(controller.playerView);
    expect(viewBeforeReveal).toContain(OOC_SAFE_SECRET_REPLY);
    expect(viewBeforeReveal).not.toContain("Red Ledger");
    expect(viewBeforeReveal).not.toContain("poison the harbor master");
    expect(viewBeforeReveal).not.toContain("Clockwork Sanctum");

    const revealSpy = vi
      .spyOn(harness.generation, "generate")
      .mockResolvedValueOnce({
        ...makeProposal(
          "A tide-stained raven seal slips from the mooring ring.",
          "Stone Quay",
        ),
        provisionalFacts: [
          {
            kind: "clue",
            name: "Raven wax seal",
            summary: "Stamped with a silver raven near the mooring ring.",
            visibility: "player-visible",
          },
          {
            kind: "clue",
            name: "Secret ledger page",
            summary: "Signed by Red Ledger inside Clockwork Sanctum.",
            visibility: "gm-only",
          },
        ],
      });
    await controller.submitPlayAction("Inspect the mooring ring");
    expect(revealSpy).toHaveBeenCalledTimes(1);
    await controller.closeSession();
    await controller.destroy();

    const reloaded = harness.createController();
    expect(await reloaded.openSession("vault-sec", "sess-sec")).toBe(true);
    const viewAfterReload = JSON.stringify(reloaded.playerView);
    expect(viewAfterReload).toContain("Raven wax seal");
    expect(viewAfterReload).not.toContain("Secret ledger page");
    expect(viewAfterReload).not.toContain("Red Ledger");
    expect(viewAfterReload).not.toContain("poison the harbor master");
    expect(viewAfterReload).not.toContain("Clockwork Sanctum");

    const persisted = await harness.repository.load("vault-sec", "sess-sec");
    expect(persisted.condition).toBe("normal");
    if (persisted.condition === "normal") {
      expect(JSON.stringify(persisted.session.hiddenState)).toContain(
        "Red Ledger",
      );
      expect(JSON.stringify(persisted.session.hiddenState)).toContain(
        "poison the harbor master",
      );
    }
    await reloaded.destroy();
  });
});
