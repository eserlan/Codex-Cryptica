/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { AdventureTurnProposal } from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import SoloAdventureStartForm from "./SoloAdventureStartForm.svelte";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";

function createMemoryDirectory(): FileSystemDirectoryHandle {
  const dirs = new Map<string, ReturnType<typeof createMemoryDirectory>>();
  const files = new Map<string, string>();
  return {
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
  } as unknown as FileSystemDirectoryHandle;
}

function createMemoryDb() {
  const rows = new Map<
    string,
    { key: string; value: unknown; updatedAt: number }
  >();
  return {
    appSettings: {
      get: async (key: string) => rows.get(key),
      put: async (record: {
        key: string;
        value: unknown;
        updatedAt: number;
      }) => {
        rows.set(record.key, record);
      },
      delete: async (key: string) => {
        rows.delete(key);
      },
    },
    transaction: async (
      _mode: string,
      _table: unknown,
      fn: () => Promise<unknown>,
    ) => fn(),
  };
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function openingProposal(narration: string): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: { text: "Rain batters the lantern.", source: "provisional" },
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
    suggestedActions: [
      "Inspect the lantern post",
      "Hail the dock watch",
      "Step beneath the pier arch",
    ],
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

function makeHarness(settingsOverrides: Partial<SoloAiSettingsPort> = {}) {
  const root = createMemoryDirectory();
  const db = createMemoryDb();
  const storage = createMemoryStorage();
  let tick = 10_000;
  let seq = 0;
  const clock = { now: () => (tick += 10) };
  const idGen = { uuid: () => `s-${++seq}` };

  const repository = new AdventureSessionRepository(async () => root, {
    clock,
    idGenerator: idGen,
  });
  const authority = new AdventureControlAuthority(db as never, clock, idGen);
  const createdVaults: string[] = [];
  const saveStore = new SoloAdventureSaveStore({
    storage,
    durableIndex: null,
    repository,
    isGuest: () => false,
    createVault: async () => {
      const id = `vault-solo-${createdVaults.length + 1}`;
      createdVaults.push(id);
      const vaults = await root.getDirectoryHandle("vaults", { create: true });
      await vaults.getDirectoryHandle(id, { create: true });
      return id;
    },
    hasVault: async (vaultId) => createdVaults.includes(vaultId),
  });

  const policy = { aiDisabled: false, toggleAiDisabled() {} };
  const settings: SoloAiSettingsPort = {
    apiKey: null,
    effectiveApiKey: null,
    modelName: "gemini-3.5-flash-lite",
    connectionMode: "system-proxy",
    setKey: vi.fn(async () => {}),
    clearKey: vi.fn(async () => {}),
    ...settingsOverrides,
  };
  const generation = {
    generate: vi.fn(async () =>
      openingProposal("A bell tolls once through the harbor fog."),
    ),
  };

  function createController() {
    return new SoloAdventureSessionController({
      repository,
      authority,
      coordinator: new AdventureControlCoordinator(authority, () => null),
      generation,
      ooc: {
        ask: vi.fn(async () => ({
          answer: "All clear.",
          classification: "established" as const,
          decisions: [],
        })),
      },
      summary: {
        summarize: vi.fn(async (req: { throughSequence: number }) => ({
          text: "",
          throughSequence: req.throughSequence,
        })),
      },
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      packages: { peek: () => null, load: async () => null } as never,
      policy,
      settings,
      saveStore,
      isStorageAiEnabled: () => true,
      isOnline: () => true,
      requireApiKey: () => false,
      bootstrapStorage: async () => {},
      isGuest: () => false,
      now: () => new Date(clock.now()).toISOString(),
      idGenerator: () => idGen.uuid(),
    });
  }

  return { repository, saveStore, createdVaults, generation, createController };
}

describe("SoloAdventure start & Surprise me contract (#6107)", () => {
  it("starts from named character, premise, and optional d20 rules, and resumes after cold reload", async () => {
    const h = makeHarness();
    const controller = h.createController();
    controller.openStartForm();
    render(SoloAdventureStartForm, { controller });

    await fireEvent.input(screen.getByTestId("solo-start-character-name"), {
      target: { value: "Bran Locke" },
    });
    await fireEvent.input(screen.getByTestId("solo-start-premise"), {
      target: { value: "Recover the stolen harbor beacon." },
    });
    await fireEvent.change(screen.getByTestId("solo-start-rules"), {
      target: { value: "classic-d20" },
    });
    await fireEvent.click(
      screen.getByTestId("solo-start-ai-disclosure-checkbox"),
    );
    await fireEvent.click(screen.getByTestId("solo-start-submit"));

    await waitFor(() => expect(controller.status).toBe("playing"));
    expect(h.createdVaults).toHaveLength(1);
    const vaultId = h.createdVaults[0]!;
    const sessionId = controller.session!.id;
    expect(controller.session?.playerCharacter.name).toBe("Bran Locke");
    expect(controller.session?.dicePresets).toEqual(
      expect.arrayContaining([expect.objectContaining({ expression: "1d20" })]),
    );
    expect(controller.playerView?.transcript[0]?.suggestedActions).toHaveLength(
      3,
    );
    await controller.closeSession();
    await controller.destroy();

    const reloaded = h.createController();
    await reloaded.boot();
    expect(reloaded.capabilities.continueAdventure?.available).toBe(true);
    expect(await reloaded.openSession(vaultId, sessionId)).toBe(true);
    expect(reloaded.session?.turns).toHaveLength(1);
    await reloaded.destroy();
  });

  it("handles Surprise me with spoiler-free loading preview, double-tap protection, cancellation, and retry", async () => {
    const h = makeHarness();
    const controller = h.createController();
    controller.openStartForm();
    render(SoloAdventureStartForm, { controller });

    const firstCall = deferred<AdventureTurnProposal>();
    h.generation.generate.mockReturnValueOnce(firstCall.promise);

    // Double-tap Surprise me: only ONE vault and ONE generation call should occur.
    await fireEvent.click(
      screen.getByTestId("solo-start-ai-disclosure-checkbox"),
    );
    const btn = screen.getByTestId("solo-start-surprise");
    await fireEvent.click(btn);
    await fireEvent.click(btn);
    await waitFor(() =>
      expect(screen.getByTestId("solo-start-loading")).toBeTruthy(),
    );
    await waitFor(() => expect(h.generation.generate).toHaveBeenCalledTimes(1));
    expect(h.createdVaults).toHaveLength(1);

    const loadingText =
      screen.getByTestId("solo-start-loading").textContent ?? "";
    const gmSecretTruth =
      controller.manager.session?.scenarioCollection?.items[0]?.gmOnly.truth ??
      "";
    expect(gmSecretTruth.length).toBeGreaterThan(0);
    expect(loadingText).not.toContain(gmSecretTruth);

    // Cancel mid-opening: stays in start form, does not enter playing.
    await fireEvent.click(screen.getByTestId("solo-start-cancel"));
    firstCall.resolve(openingProposal("Late cancelled reply."));
    await waitFor(() =>
      expect(screen.getByTestId("solo-start-error")).toBeTruthy(),
    );
    expect(controller.status).not.toBe("playing");

    // Failed generation preserves pending seed and surfaces recovery.
    h.generation.generate.mockRejectedValueOnce(new Error("500 upstream"));
    await fireEvent.click(screen.getByTestId("solo-start-surprise"));
    await waitFor(() =>
      expect(screen.getByTestId("solo-recovery-retry")).toBeTruthy(),
    );
    expect(h.createdVaults).toHaveLength(1);

    // Retry succeeds with the exact same vault & session and produces ONE opening.
    h.generation.generate.mockResolvedValueOnce(
      openingProposal("Lantern light reveals two doors ahead."),
    );
    await fireEvent.click(screen.getByTestId("solo-recovery-retry"));
    await waitFor(() => expect(controller.status).toBe("playing"));
    expect(h.createdVaults).toHaveLength(1);
    const listed = await h.repository.list(h.createdVaults[0]!);
    expect(listed.entries).toHaveLength(1);
    expect(controller.session?.turns).toHaveLength(1);
    expect(JSON.stringify(controller.playerView)).not.toContain(gmSecretTruth);
    await controller.destroy();
  });

  it("requires AI preflight disclosure acknowledgement for custom, surprise, and retry launches", async () => {
    const proxyHarness = makeHarness({ connectionMode: "system-proxy" });
    const proxyController = proxyHarness.createController();
    proxyController.openStartForm();
    const { unmount } = render(SoloAdventureStartForm, {
      controller: proxyController,
    });

    const disclosure = (
      screen.getByTestId("solo-start-ai-disclosure").textContent ?? ""
    ).replace(/\s+/g, " ");
    expect(disclosure).toContain("adventure title");
    expect(disclosure).toContain("premise");
    expect(disclosure).toContain("character name");
    expect(disclosure).toContain("character traits or background");
    expect(disclosure).toContain(
      "Google's Gemini API via Codex's shared AI proxy",
    );
    expect(
      (screen.getByTestId("solo-start-submit") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("solo-start-surprise") as HTMLButtonElement).disabled,
    ).toBe(true);

    proxyController.startDraft.characterName = "Bran Locke";
    proxyController.startDraft.premise = "Recover the stolen harbor beacon.";
    expect(await proxyController.startCustomAdventure()).toBe(false);
    expect(await proxyController.startSurpriseAdventure()).toBe(false);
    proxyController.recovery = {
      kind: "provider-failure",
      title: "Temporary issue",
      message: "Try again.",
      target: "opening",
      canEnableAi: false,
      canConfigureKey: false,
      canUseSharedAi: false,
      canRetry: true,
      canReload: false,
    };
    await proxyController.retryRecovery();
    expect(proxyHarness.createdVaults).toHaveLength(0);
    expect(proxyHarness.generation.generate).not.toHaveBeenCalled();

    unmount();
    await proxyController.destroy();

    const keyHarness = makeHarness({
      connectionMode: "custom-key",
      effectiveApiKey: "test-personal-key",
    });
    const keyController = keyHarness.createController();
    keyController.openStartForm();
    render(SoloAdventureStartForm, { controller: keyController });
    expect(
      screen.getByTestId("solo-start-ai-disclosure").textContent,
    ).toContain("Google's Gemini API using your personal API key");
    await keyController.destroy();
  });

  it("aborts start during the starting phase and cleans up the uncommitted session", async () => {
    const h = makeHarness();
    const controller = h.createController();
    controller.openStartForm();
    render(SoloAdventureStartForm, { controller });

    const saveGate = deferred<void>();
    const origSave = h.repository.save.bind(h.repository);
    vi.spyOn(h.repository, "save").mockImplementationOnce(async (...args) => {
      await saveGate.promise;
      return origSave(...args);
    });

    await fireEvent.input(screen.getByTestId("solo-start-character-name"), {
      target: { value: "Bran Locke" },
    });
    await fireEvent.input(screen.getByTestId("solo-start-premise"), {
      target: { value: "Cross the flooded causeway before midnight." },
    });
    await fireEvent.click(
      screen.getByTestId("solo-start-ai-disclosure-checkbox"),
    );
    await fireEvent.click(screen.getByTestId("solo-start-submit"));

    await waitFor(() => expect(controller.manager.phase).toBe("starting"));
    await fireEvent.click(screen.getByTestId("solo-start-cancel"));
    saveGate.resolve();

    await waitFor(() => expect(controller.starting).toBe(false));
    await waitFor(() => expect(controller.manager.session).toBeNull());
    expect(h.generation.generate).not.toHaveBeenCalled();
    expect(controller.status).not.toBe("playing");
    expect(h.createdVaults).toHaveLength(1);
    const listed = await h.repository.list(h.createdVaults[0]!);
    expect(listed.entries).toHaveLength(0);
    await controller.destroy();
  });

  it("does not reuse a pending opening when premise past offset 64 or character notes change", async () => {
    const h = makeHarness();
    const controller = h.createController();
    controller.openStartForm();
    render(SoloAdventureStartForm, { controller });

    const sharedPrefix =
      "A lantern flickers above the salt-stained harbor gate while fog rolls";
    const updatedPremise = `${sharedPrefix} out past the sunken iron beacon.`;
    const updatedNotes = "Carries a forged harbor pass and a brass spyglass.";

    const seenRequests: Array<{
      session: { premise: string; playerCharacter: { description: string } };
    }> = [];
    h.generation.generate
      .mockImplementationOnce(async (req: (typeof seenRequests)[number]) => {
        seenRequests.push(req);
        throw new Error("500 upstream");
      })
      .mockImplementationOnce(async (req: (typeof seenRequests)[number]) => {
        seenRequests.push(req);
        return openingProposal("Iron waves slap against the sunken beacon.");
      });

    await fireEvent.input(screen.getByTestId("solo-start-character-name"), {
      target: { value: "Bran Locke" },
    });
    await fireEvent.input(screen.getByTestId("solo-start-premise"), {
      target: { value: `${sharedPrefix} in from the eastern reefs.` },
    });
    await fireEvent.click(
      screen.getByTestId("solo-start-ai-disclosure-checkbox"),
    );
    await fireEvent.click(screen.getByTestId("solo-start-submit"));

    await waitFor(() =>
      expect(screen.getByTestId("solo-recovery-retry")).toBeTruthy(),
    );

    controller.startDraft.premise = updatedPremise;
    controller.startDraft.characterNotes = updatedNotes;
    await fireEvent.click(screen.getByTestId("solo-start-submit"));

    await waitFor(() => expect(controller.status).toBe("playing"));
    expect(seenRequests).toHaveLength(2);
    expect(seenRequests[1]!.session.premise).toBe(updatedPremise);
    expect(seenRequests[1]!.session.playerCharacter.description).toContain(
      updatedNotes,
    );
    const listed = await h.repository.list(h.createdVaults[0]!);
    expect(listed.entries).toHaveLength(1);
    await controller.destroy();
  });

  it("reconciles a cancelled opening when saveOpening commits in flight without duplicating saves", async () => {
    const h = makeHarness();
    const controller = h.createController();
    controller.openStartForm();
    render(SoloAdventureStartForm, { controller });

    const openingSaveEntered = deferred<void>();
    const openingSaveGate = deferred<void>();
    const origSave = h.repository.save.bind(h.repository);
    let saveCalls = 0;
    vi.spyOn(h.repository, "save").mockImplementation(async (...args) => {
      saveCalls += 1;
      if (saveCalls === 2) {
        openingSaveEntered.resolve();
        await openingSaveGate.promise;
      }
      return origSave(...args);
    });

    await fireEvent.input(screen.getByTestId("solo-start-character-name"), {
      target: { value: "Bran Locke" },
    });
    await fireEvent.input(screen.getByTestId("solo-start-premise"), {
      target: { value: "Hold the foghorn tower until the cutter arrives." },
    });
    await fireEvent.change(screen.getByTestId("solo-start-rules"), {
      target: { value: "classic-d20" },
    });
    await fireEvent.click(
      screen.getByTestId("solo-start-ai-disclosure-checkbox"),
    );
    await fireEvent.click(screen.getByTestId("solo-start-submit"));

    await openingSaveEntered.promise;
    await fireEvent.click(screen.getByTestId("solo-start-cancel"));

    await waitFor(() => expect(controller.cancellingStart).toBe(true));
    expect(screen.getByTestId("solo-start-cancelling")).toBeTruthy();
    expect(
      (screen.getByTestId("solo-start-submit") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("solo-start-surprise") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(await controller.startCustomAdventure()).toBe(false);
    expect(controller.effectiveRecovery).toBeNull();

    openingSaveGate.resolve();

    await waitFor(() => expect(controller.status).toBe("playing"));
    expect(controller.cancellingStart).toBe(false);
    expect(controller.startViewOpen).toBe(false);
    expect(controller.startError).toBeNull();
    expect(controller.session?.turns).toHaveLength(1);
    expect(controller.session?.dicePresets).toEqual(
      expect.arrayContaining([expect.objectContaining({ expression: "1d20" })]),
    );
    expect(h.createdVaults).toHaveLength(1);
    const listed = await h.repository.list(h.createdVaults[0]!);
    expect(listed.entries).toHaveLength(1);
    await controller.destroy();

    const reloaded = h.createController();
    await reloaded.boot();
    expect(reloaded.capabilities.continueAdventure?.available).toBe(true);
    await reloaded.destroy();
  });

  it("blocks rapid restart until a cancelled start finishes unwinding and succeeds immediately after", async () => {
    const h = makeHarness();
    const controller = h.createController();
    controller.openStartForm();
    render(SoloAdventureStartForm, { controller });

    const saveGate = deferred<void>();
    const origSave = h.repository.save.bind(h.repository);
    vi.spyOn(h.repository, "save").mockImplementationOnce(async (...args) => {
      await saveGate.promise;
      return origSave(...args);
    });

    await fireEvent.input(screen.getByTestId("solo-start-character-name"), {
      target: { value: "Bran Locke" },
    });
    await fireEvent.input(screen.getByTestId("solo-start-premise"), {
      target: { value: "Search the drowned quay for the brass signal key." },
    });
    await fireEvent.click(
      screen.getByTestId("solo-start-ai-disclosure-checkbox"),
    );
    await fireEvent.click(screen.getByTestId("solo-start-submit"));

    await waitFor(() => expect(controller.manager.phase).toBe("starting"));
    await fireEvent.click(screen.getByTestId("solo-start-cancel"));

    await waitFor(() => expect(controller.cancellingStart).toBe(true));
    expect(
      (screen.getByTestId("solo-start-submit") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("solo-start-surprise") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(await controller.startCustomAdventure()).toBe(false);
    expect(controller.effectiveRecovery).toBeNull();

    saveGate.resolve();

    await waitFor(() => expect(controller.cancellingStart).toBe(false));
    await waitFor(() =>
      expect(screen.getByTestId("solo-start-error")).toBeTruthy(),
    );
    expect(
      (screen.getByTestId("solo-start-submit") as HTMLButtonElement).disabled,
    ).toBe(false);

    await fireEvent.click(screen.getByTestId("solo-start-submit"));
    await waitFor(() => expect(controller.status).toBe("playing"));
    expect(h.createdVaults).toHaveLength(1);
    const listed = await h.repository.list(h.createdVaults[0]!);
    expect(listed.entries).toHaveLength(1);
    await controller.destroy();
  });

  it("reconciles cancellation during post-commit applySeedDicePresets without duplicating presets (#6153)", async () => {
    const h = makeHarness();
    const controller = h.createController();
    controller.openStartForm();
    render(SoloAdventureStartForm, { controller });

    const surpriseBtn = screen.getByTestId(
      "solo-start-surprise",
    ) as HTMLButtonElement;
    expect(surpriseBtn.className).not.toContain("disabled:border-theme-border");
    expect(surpriseBtn.className).toContain("border-theme-text/75");

    const presetGate = deferred<void>();
    let presetStarted!: () => void;
    const presetReady = new Promise<void>((resolve) => {
      presetStarted = resolve;
    });
    const origAddPreset = controller.manager.addDicePreset.bind(
      controller.manager,
    );
    let addCalls = 0;
    vi.spyOn(controller.manager, "addDicePreset").mockImplementation(
      async (label, expression) => {
        addCalls += 1;
        if (addCalls === 1) {
          presetStarted();
          await presetGate.promise;
        }
        return origAddPreset(label, expression);
      },
    );

    await fireEvent.input(screen.getByTestId("solo-start-character-name"), {
      target: { value: "Tamsin Reed" },
    });
    await fireEvent.input(screen.getByTestId("solo-start-premise"), {
      target: { value: "Investigate the flooded bell tower before dusk." },
    });
    await fireEvent.click(
      screen.getByTestId("solo-start-ai-disclosure-checkbox"),
    );
    // Select d20 preset system so seed.dicePresets is non-empty
    await fireEvent.change(screen.getByTestId("solo-start-rules"), {
      target: { value: "classic-d20" },
    });

    await fireEvent.click(screen.getByTestId("solo-start-submit"));
    await presetReady;

    // User cancels while applySeedDicePresets is awaiting on an already-committed opening
    await fireEvent.click(screen.getByTestId("solo-start-cancel"));
    presetGate.resolve();

    // Committed opening resumes cleanly without duplicating the already-applied preset
    await waitFor(() => expect(controller.status).toBe("playing"));
    const presets = controller.session?.dicePresets ?? [];
    const uniqueKeys = new Set(
      presets.map(
        (p) =>
          `${p.label.trim().toLowerCase()}::${p.expression.trim().toLowerCase()}`,
      ),
    );
    expect(presets.length).toBe(uniqueKeys.size);
    await controller.destroy();
  });
});
