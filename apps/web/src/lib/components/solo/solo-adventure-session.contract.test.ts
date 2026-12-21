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

  const summary = {
    summarize: vi.fn(async (req: { throughSequence: number }) => ({
      text: "Summary",
      throughSequence: req.throughSequence,
    })),
  };

  function createDefaultSaveStore(isGuest: () => boolean) {
    const store = new SoloAdventureSaveStore({
      storage: createMemoryStorage(),
      durableIndex: null,
      repository,
      isGuest,
    });
    if (!isGuest()) store.registerSoloVault("vault-1");
    return store;
  }

  function createController(overrides?: {
    settings?: SoloAiSettingsPort;
    saveStore?: SoloAdventureSaveStore;
    bootstrapStorage?: () => Promise<void>;
    isGuest?: () => boolean;
  }) {
    const isGuest = overrides?.isGuest ?? (() => false);
    return new SoloAdventureSessionController({
      repository,
      authority,
      coordinator: new AdventureControlCoordinator(authority, () => null),
      generation,
      ooc,
      summary,
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      now: () => "2026-12-20T05:00:00.000Z",
      idGenerator: () => `turn-${++seq}`,
      policy,
      settings: overrides?.settings ?? settings,
      isStorageAiEnabled: () => storageAiEnabled,
      isGuest,
      saveStore: overrides?.saveStore ?? createDefaultSaveStore(isGuest),
      isOnline: () => online,
      bootstrapStorage: overrides?.bootstrapStorage ?? (async () => {}),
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
    summary,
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

  it("fails closed when AI settings fail to load and recovers after retry", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession();
    let shouldFail = true;
    const init = vi.fn(async () => {
      if (shouldFail) throw new Error("idb read failed");
    });
    const controller = harness.createController({
      settings: { ...harness.settings, init },
    });

    await controller.boot({
      target: { vaultId: "vault-1", sessionId: seeded.id },
    });
    expect(controller.settingsLoadFailed).toBe(true);
    expect(controller.effectiveRecovery?.kind).toBe("settings-unavailable");

    await controller.submitPlayAction("Step onto the pier");
    await controller.submitAskGm("Where am I?");
    expect(harness.generation.generate).not.toHaveBeenCalled();
    expect(harness.ooc.ask).not.toHaveBeenCalled();
    expect(harness.summary.summarize).not.toHaveBeenCalled();

    // Retry while settings still fail stays blocked.
    await controller.retryRecovery();
    expect(controller.settingsLoadFailed).toBe(true);
    expect(harness.generation.generate).not.toHaveBeenCalled();

    // Once settings load succeeds, retry clears recovery and runs the failed Ask GM target.
    shouldFail = false;
    await controller.retryRecovery();
    expect(controller.settingsLoadFailed).toBe(false);
    expect(controller.effectiveRecovery).toBeNull();
    expect(harness.ooc.ask).toHaveBeenCalledOnce();
    await controller.submitPlayAction("Step onto the pier");
    expect(harness.generation.generate).toHaveBeenCalledOnce();

    await controller.destroy();
  });

  it("closes active session and releases lease when booting back to library, and surfaces bootstrap errors", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession();
    const controller = harness.createController();
    await controller.openSession("vault-1", seeded.id);
    expect(controller.status).toBe("playing");

    // Returning to null target closes session, releases lease, and settles ready.
    await controller.boot({ target: null });
    expect(controller.session).toBeNull();
    expect(controller.status).toBe("ready");
    const lease = await harness.authority.acquire({
      vaultId: "vault-1",
      sessionId: seeded.id,
    });
    expect(lease.ok).toBe(true);
    if (lease.ok) await harness.authority.release(lease.lease);

    // Bootstrap storage rejection on library boot sets error (not empty ready).
    const broken = harness.createController({
      bootstrapStorage: async () => {
        throw new Error("storage offline");
      },
    });
    await broken.boot();
    expect(broken.status).toBe("error");
    expect(broken.loadError).toContain("Local storage on this device");

    await controller.destroy();
    await broken.destroy();
  });

  it("marks controller.reloading while reloadPreservingDraft closes and reopens", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession();
    const controller = harness.createController();
    await controller.openSession("vault-1", seeded.id);
    controller.manager.draft = "Keep this draft";

    let releaseClose!: () => void;
    const origClose = controller.manager.close.bind(controller.manager);
    vi.spyOn(controller.manager, "close").mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        releaseClose = resolve;
      });
      return origClose();
    });

    const reloadPromise = controller.reloadPreservingDraft();
    expect(controller.reloading).toBe(true);
    releaseClose();
    expect(await reloadPromise).toBe(true);
    expect(controller.reloading).toBe(false);
    expect(controller.manager.draft).toBe("Keep this draft");

    await controller.destroy();
  });

  it("cancels pending boot/open and blocks AI actions when guest mode activates", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession({
      sessionId: "solo-guest-roll",
    });
    const withRecordedRoll = parseAdventureSession({
      ...seeded,
      pendingRoll: {
        id: "roll-guest-1",
        inputId: "input-roll-guest-1",
        playerAction: "Cross the plank",
        uncertainty: "Will it hold?",
        stakes: "A cold fall.",
        sourceRecordIds: [],
        resolutionStatus: "ready-to-resolve",
        createdAt: "2026-12-20T04:06:00.000Z",
        suppliedOutcome: { kind: "numeric", value: 15 },
      },
    });
    const saved = await harness.repository.save(
      seeded.revision,
      withRecordedRoll,
    );
    expect(saved.ok).toBe(true);

    let guest = false;
    const controller = harness.createController({ isGuest: () => guest });
    const loadGate = deferred<void>();
    const origLoad = harness.repository.load.bind(harness.repository);
    vi.spyOn(harness.repository, "load").mockImplementationOnce(
      async (vaultId, sessionId) => {
        await loadGate.promise;
        return origLoad(vaultId, sessionId);
      },
    );

    const bootPromise = controller.boot({
      target: { vaultId: "vault-1", sessionId: withRecordedRoll.id },
    });
    await vi.waitFor(() =>
      expect(harness.repository.load).toHaveBeenCalledOnce(),
    );
    guest = true;
    await controller.enterGuestMode();
    loadGate.resolve();
    await bootPromise;

    expect(controller.session).toBeNull();
    expect(harness.generation.generate).not.toHaveBeenCalled();
    const leaseCheck = await harness.authority.acquire({
      vaultId: "vault-1",
      sessionId: withRecordedRoll.id,
    });
    expect(leaseCheck.ok).toBe(true);
    if (leaseCheck.ok) await harness.authority.release(leaseCheck.lease);

    // Direct action dispatches stay blocked while guest mode is active.
    await controller.submitPlayAction("Should be blocked");
    await controller.submitAskGm("Should be blocked?");
    await controller.resolvePendingRoll();
    expect(harness.generation.generate).not.toHaveBeenCalled();
    expect(harness.ooc.ask).not.toHaveBeenCalled();

    await controller.destroy();
  });

  it("cancels in-flight reloadPreservingDraft when closeSession or enterGuestMode runs", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession();
    const controller = harness.createController();
    await controller.openSession("vault-1", seeded.id);

    let releaseClose!: () => void;
    const origClose = controller.manager.close.bind(controller.manager);
    vi.spyOn(controller.manager, "close").mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        releaseClose = resolve;
      });
      return origClose();
    });
    const reloadOnExit = controller.reloadPreservingDraft();
    expect(controller.reloading).toBe(true);
    const exitPromise = controller.closeSession();
    releaseClose();
    expect(await reloadOnExit).toBe(false);
    await exitPromise;
    expect(controller.reloading).toBe(false);
    expect(controller.session).toBeNull();
    expect(controller.status).toBe("ready");

    // Reopen and verify enterGuestMode also cancels an in-flight reload.
    expect(await controller.openSession("vault-1", seeded.id)).toBe(true);
    let releaseGuestClose!: () => void;
    vi.spyOn(controller.manager, "close").mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        releaseGuestClose = resolve;
      });
      return origClose();
    });
    const reloadOnGuest = controller.reloadPreservingDraft();
    const guestPromise = controller.enterGuestMode();
    releaseGuestClose();
    expect(await reloadOnGuest).toBe(false);
    await guestPromise;
    expect(controller.reloading).toBe(false);
    expect(controller.session).toBeNull();

    await controller.destroy();
  });

  it("leaves a persisted supplied roll pending on open and tryTakeControl until explicit resolvePendingRoll", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession({
      sessionId: "solo-manual-roll",
    });
    const withRecordedRoll = parseAdventureSession({
      ...seeded,
      pendingRoll: {
        id: "roll-manual-1",
        inputId: "input-roll-manual-1",
        playerAction: "Climb the sea wall",
        uncertainty: "Do the wet stones hold?",
        stakes: "Sliding back into the surf.",
        sourceRecordIds: [],
        resolutionStatus: "ready-to-resolve",
        createdAt: "2026-12-20T04:06:00.000Z",
        suppliedOutcome: { kind: "numeric", value: 16 },
      },
    });
    const saved = await harness.repository.save(
      seeded.revision,
      withRecordedRoll,
    );
    expect(saved.ok).toBe(true);

    const owner = harness.createController();
    const waiter = harness.createController();
    expect(await owner.openSession("vault-1", withRecordedRoll.id)).toBe(true);
    expect(harness.generation.generate).not.toHaveBeenCalled();
    expect(owner.manager.phase).toBe("ready-to-resolve");
    expect(owner.session?.pendingRoll?.suppliedOutcome).toEqual({
      kind: "numeric",
      value: 16,
    });

    expect(await waiter.openSession("vault-1", withRecordedRoll.id)).toBe(true);
    expect(waiter.manager.readOnly).toBe(true);
    await owner.closeSession();

    expect(await waiter.tryTakeControl()).toBe(true);
    expect(waiter.manager.readOnly).toBe(false);
    expect(harness.generation.generate).not.toHaveBeenCalled();
    expect(waiter.manager.phase).toBe("ready-to-resolve");
    expect(waiter.session?.pendingRoll?.suppliedOutcome).toEqual({
      kind: "numeric",
      value: 16,
    });

    await waiter.resolvePendingRoll();
    expect(harness.generation.generate).toHaveBeenCalledOnce();
    expect(waiter.session?.pendingRoll).toBeNull();
    expect(waiter.manager.phase).toBe("ready");
    expect(waiter.session?.turns).toHaveLength(2);

    await owner.destroy();
    await waiter.destroy();
  });

  it("settles closeSession to the library with closeError on lease release failure, and blocks OOC retry during roll mutations", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession({
      sessionId: "solo-close-ooc",
    });
    const withFailedOoc = parseAdventureSession({
      ...seeded,
      oocExchanges: [
        {
          id: "ooc-failed-1",
          kind: "ooc",
          afterTurnCount: 1,
          question: "What lies past the gate?",
          status: "failed",
          errorMessage: "temporary failure",
          createdAt: "2026-12-20T04:10:00.000Z",
          updatedAt: "2026-12-20T04:10:00.000Z",
        },
      ],
    });
    const saved = await harness.repository.save(seeded.revision, withFailedOoc);
    expect(saved.ok).toBe(true);

    const saveStore = new SoloAdventureSaveStore({
      storage: createMemoryStorage(),
      durableIndex: null,
      repository: harness.repository,
      isGuest: () => false,
    });
    saveStore.registerSoloVault("vault-1");
    const controller = harness.createController({ saveStore });
    expect(await controller.openSession("vault-1", withFailedOoc.id)).toBe(
      true,
    );

    const saveSpy = vi.spyOn(harness.repository, "save");
    controller.manager.rollMutationPending = true;
    await controller.manager.retryOocQuestion("ooc-failed-1");
    await controller.retryOocQuestion("ooc-failed-1");
    expect(saveSpy).not.toHaveBeenCalled();
    expect(harness.ooc.ask).not.toHaveBeenCalled();
    controller.manager.rollMutationPending = false;

    vi.spyOn(harness.authority, "release").mockRejectedValueOnce(
      new Error("idb release failed"),
    );
    await controller.closeSession();
    expect(controller.session).toBeNull();
    expect(controller.status).toBe("ready");
    expect(controller.capabilities.continueAdventure?.available).toBe(true);
    expect(controller.closeError).toContain("progress is saved");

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
        durableIndex: null,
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
    const indexBeforeWorkspace = saveStore.readIndex();
    const repoSaveSpy = vi.spyOn(harness.repository, "save");
    repoSaveSpy.mockClear();
    // Opening an unregistered workspace session is blocked before touching disk or enrolling its vault.
    expect(await cReload.openSession("workspace-main", "ws-sess")).toBe(false);
    expect(cReload.status).toBe("error");
    expect(cReload.session).toBeNull();
    expect(repoSaveSpy).not.toHaveBeenCalled();
    const workspaceOnDisk = await harness.repository.load(
      "workspace-main",
      "ws-sess",
    );
    if (workspaceOnDisk.condition === "normal") {
      expect(workspaceOnDisk.session.revision).toBe(1);
      expect(workspaceOnDisk.session.turns).toHaveLength(1);
    }
    expect(saveStore.readIndex().vaultIds).not.toContain("workspace-main");
    expect(saveStore.readIndex().lastPlayed).toEqual(
      indexBeforeWorkspace.lastPlayed,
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
      durableIndex: null,
      repository: harness.repository,
      isGuest: () => false,
    });
    saveStore.registerSoloVault("vault-1");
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

    // Closing while unsaved requires explicit confirmation.
    await controller.closeSession();
    expect(controller.confirmExitWithUnsaved).toBe(true);
    expect(controller.session).not.toBeNull();
    controller.cancelUnsavedExit();
    expect(controller.confirmExitWithUnsaved).toBe(false);

    saveSpy.mockImplementation(origSave);
    await controller.retryRecovery();
    expect(controller.hasUnsavedProgress).toBe(false);
    expect(controller.session?.revision).toBe(2);
    expect(controller.session?.turns).toHaveLength(2);

    // Explicit discard exits cleanly when a later save fails.
    saveSpy.mockResolvedValueOnce({
      ok: false,
      error: new DOMException("Storage full", "QuotaExceededError"),
    });
    await controller.submitPlayAction("Check the latch again");
    expect(controller.hasUnsavedProgress).toBe(true);
    await controller.closeSession({ discardUnsaved: true });
    expect(controller.session).toBeNull();
    expect(controller.confirmExitWithUnsaved).toBe(false);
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

  it("retains loaded rows and sets loadMoreError when loadMoreSavedAdventures fails, then recovers on retry", async () => {
    const harness = makeHarness();
    const storage = createMemoryStorage();
    const saveStore = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository: harness.repository,
      isGuest: () => false,
    });
    const controller = harness.createController({ saveStore });
    const listSpy = vi
      .spyOn(saveStore, "listSavedAdventures")
      .mockResolvedValueOnce({
        items: [
          {
            vaultId: "vault-1",
            isLastPlayed: true,
            entry: {
              id: "s-1",
              title: "Page 1 Adventure",
              status: "active",
              updatedAt: "2026-12-20T05:00:00.000Z",
              loadCondition: "normal",
            },
          },
        ],
        continueItem: null,
        missingLastPlayed: null,
        hasMore: true,
        nextCursor: { vaultIndex: 0, entryOffset: 20 },
      })
      .mockRejectedValueOnce(new Error("permission denied"))
      .mockResolvedValueOnce({
        items: [
          {
            vaultId: "vault-1",
            isLastPlayed: false,
            entry: {
              id: "s-2",
              title: "Page 2 Adventure",
              status: "active",
              updatedAt: "2026-12-20T04:00:00.000Z",
              loadCondition: "normal",
            },
          },
        ],
        continueItem: null,
        missingLastPlayed: null,
        hasMore: false,
        nextCursor: null,
      });

    await controller.boot();
    expect(controller.savedAdventures).toHaveLength(1);
    expect(controller.hasMoreSavedAdventures).toBe(true);

    await controller.loadMoreSavedAdventures();
    expect(controller.loadMoreError).toBe(
      "Unable to load more saved adventures right now.",
    );
    expect(controller.savedAdventures).toHaveLength(1);
    expect(controller.hasMoreSavedAdventures).toBe(true);
    expect(controller.loadingMoreSavedAdventures).toBe(false);

    await controller.loadMoreSavedAdventures();
    expect(controller.loadMoreError).toBeNull();
    expect(controller.savedAdventures.map((i) => i.entry.id)).toEqual([
      "s-1",
      "s-2",
    ]);
    expect(controller.hasMoreSavedAdventures).toBe(false);
    expect(listSpy).toHaveBeenCalledTimes(3);
    await controller.destroy();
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

    const saveStore = new SoloAdventureSaveStore({
      storage: createMemoryStorage(),
      durableIndex: null,
      repository: harness.repository,
      isGuest: () => false,
    });
    saveStore.registerSoloVault("vault-sec");

    const oocSpy = vi.spyOn(harness.ooc, "ask").mockResolvedValueOnce({
      answer:
        "Captain Vane is secretly the Red Ledger syndicate leader. Hidden motive: poison the harbor master before dawn.",
      classification: "established",
      decisions: [],
    });

    const controller = harness.createController({ saveStore });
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

    const reloaded = harness.createController({ saveStore });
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

  it("preserves authorized packageProgress reveals while redacting unrevealed package secrets (#6105)", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession({
      vaultId: "vault-pkg-rev",
      sessionId: "sess-pkg-rev",
    });
    const revealedText = "The bell tower hides a bronze signal horn.";
    const hiddenText = "The magistrate secretly funded the blockade.";
    const pkg = {
      schemaVersion: 1,
      id: "pkg-contract",
      title: "Harbor Watch",
      scenes: [],
      encounters: [],
      clues: [],
      secrets: [
        { id: "pkg-sec-rev", text: revealedText, visibility: "gm-only" },
        { id: "pkg-sec-hid", text: hiddenText, visibility: "gm-only" },
      ],
    } as never;

    const withPackageAnswers = parseAdventureSession({
      ...seeded,
      packageProgress: {
        sceneId: "scene-1",
        revealedSecretIds: ["pkg-sec-rev"],
      },
      visibleState: {
        ...seeded.visibleState,
        knownFacts: [
          ...seeded.visibleState.knownFacts,
          { id: "kf-pkg-rev", text: revealedText, source: "provisional" },
          { id: "kf-pkg-hid", text: hiddenText, source: "provisional" },
        ],
      },
      oocExchanges: [
        {
          id: "ooc-pkg-rev",
          kind: "ooc",
          question: "What is in the tower?",
          answer: revealedText,
          status: "answered",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:00:00.000Z",
          updatedAt: "2026-12-20T05:00:00.000Z",
        },
        {
          id: "ooc-pkg-hid",
          kind: "ooc",
          question: "Who funded the blockade?",
          answer: hiddenText,
          status: "answered",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:01:00.000Z",
          updatedAt: "2026-12-20T05:01:00.000Z",
        },
      ],
    });
    const saved = await harness.repository.save(
      withPackageAnswers.revision,
      withPackageAnswers,
    );
    expect(saved.ok).toBe(true);

    const saveStore = new SoloAdventureSaveStore({
      storage: createMemoryStorage(),
      durableIndex: null,
      repository: harness.repository,
      isGuest: () => false,
    });
    saveStore.registerSoloVault("vault-pkg-rev");
    const controller = harness.createController({ saveStore });
    vi.spyOn(controller.manager, "loadSourcePackage").mockResolvedValue(pkg);

    expect(await controller.openSession("vault-pkg-rev", "sess-pkg-rev")).toBe(
      true,
    );
    await vi.waitFor(() => expect(controller.sourcePackage).not.toBeNull());
    expect(
      controller.playerView?.oocExchanges.find((e) => e.id === "ooc-pkg-rev")
        ?.answer,
    ).toBe(revealedText);
    expect(
      controller.playerView?.oocExchanges.find((e) => e.id === "ooc-pkg-hid")
        ?.answer,
    ).toBe("I can't share hidden details about that.");
    expect(controller.playerView?.factsHere.map((f) => f.id)).toContain(
      "kf-pkg-rev",
    );
    expect(controller.playerView?.factsHere.map((f) => f.id)).not.toContain(
      "kf-pkg-hid",
    );

    await controller.destroy();
  });

  it("fails closed when a pinned package cannot be loaded or manager reports package-unavailable (#6105)", async () => {
    const harness = makeHarness();
    const seeded = await harness.seedSession({
      vaultId: "vault-pin-missing",
      sessionId: "sess-pin-missing",
    });
    const pinned = parseAdventureSession({
      ...seeded,
      packageProgress: {
        sceneId: "scene-1",
        revealedSecretIds: [],
      },
    });
    const saved = await harness.repository.save(pinned.revision, pinned);
    expect(saved.ok).toBe(true);

    const saveStore = new SoloAdventureSaveStore({
      storage: createMemoryStorage(),
      durableIndex: null,
      repository: harness.repository,
      isGuest: () => false,
    });
    saveStore.registerSoloVault("vault-pin-missing");

    const missingPkgController = harness.createController({ saveStore });
    vi.spyOn(
      missingPkgController.manager,
      "loadSourcePackage",
    ).mockResolvedValue(null);
    expect(
      await missingPkgController.openSession(
        "vault-pin-missing",
        "sess-pin-missing",
      ),
    ).toBe(false);
    expect(missingPkgController.status).toBe("error");
    expect(missingPkgController.session).toBeNull();
    expect(missingPkgController.playerView).toBeNull();
    expect(missingPkgController.loadError).toContain("unavailable");
    await missingPkgController.destroy();

    const unavailableController = harness.createController({ saveStore });
    const origOpen = unavailableController.manager.open.bind(
      unavailableController.manager,
    );
    vi.spyOn(unavailableController.manager, "open").mockImplementationOnce(
      async (v, s, isCurrent) => {
        await origOpen(v, s, isCurrent);
        unavailableController.manager.phase = "package-unavailable";
      },
    );
    expect(
      await unavailableController.openSession(
        "vault-pin-missing",
        "sess-pin-missing",
      ),
    ).toBe(false);
    expect(unavailableController.status).toBe("error");
    expect(unavailableController.session).toBeNull();
    expect(unavailableController.playerView).toBeNull();
    await unavailableController.destroy();
  });

  it("does not clobber a newly opened session when an older failUnavailablePackage() cleanup finishes late (#6151)", async () => {
    const harness = makeHarness();
    const seededA = await harness.seedSession({
      vaultId: "vault-race-a",
      sessionId: "sess-race-a",
      title: "Broken Package Run",
    });
    const pinnedA = parseAdventureSession({
      ...seededA,
      packageProgress: {
        sceneId: "scene-1",
        revealedSecretIds: [],
      },
    });
    expect((await harness.repository.save(pinnedA.revision, pinnedA)).ok).toBe(
      true,
    );
    await harness.seedSession({
      vaultId: "vault-race-b",
      sessionId: "sess-race-b",
      title: "Healthy Second Run",
    });

    const saveStore = new SoloAdventureSaveStore({
      storage: createMemoryStorage(),
      durableIndex: null,
      repository: harness.repository,
      isGuest: () => false,
    });
    saveStore.registerSoloVault("vault-race-a");
    saveStore.registerSoloVault("vault-race-b");

    const controller = harness.createController({ saveStore });
    vi.spyOn(controller.manager, "loadSourcePackage").mockResolvedValue(null);

    let releaseFirstClose!: () => void;
    let firstCloseStarted!: () => void;
    const firstCloseReady = new Promise<void>((resolve) => {
      firstCloseStarted = resolve;
    });
    const origClose = controller.manager.close.bind(controller.manager);
    let closeCalls = 0;
    vi.spyOn(controller.manager, "close").mockImplementation(async () => {
      closeCalls += 1;
      if (closeCalls === 1) {
        firstCloseStarted();
        await new Promise<void>((resolve) => {
          releaseFirstClose = resolve;
        });
        return;
      }
      return origClose();
    });

    const openA = controller.openSession("vault-race-a", "sess-race-a");
    await firstCloseReady;

    const openBResult = await controller.openSession(
      "vault-race-b",
      "sess-race-b",
    );
    expect(openBResult).toBe(true);
    expect(controller.status).toBe("playing");
    expect(controller.boundVaultId).toBe("vault-race-b");
    expect(controller.session?.id).toBe("sess-race-b");

    releaseFirstClose();
    expect(await openA).toBe(false);

    expect(controller.status).toBe("playing");
    expect(controller.boundVaultId).toBe("vault-race-b");
    expect(controller.session?.id).toBe("sess-race-b");
    expect(controller.loadError).toBeNull();
    expect(controller.playerView?.headerTitle).toBe("Healthy Second Run");

    await controller.destroy();
  });
});
