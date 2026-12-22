/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyCompletedTurn,
  parseAdventureSession,
  type AdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import type { AdventureGenerationService } from "#lib/stores/oracle/adventure-generation.svelte.js";
import SoloAdventureSessionView from "./SoloAdventureSessionView.svelte";
import {
  SOLO_SAVE_INDEX_KEY,
  SoloAdventureSaveStore,
} from "./solo-adventure-saves.js";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";
import {
  executeReturnToSolo,
  parseFullAiGmTarget,
} from "./solo-full-gm-handoff.js";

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

function makeProposal(
  narration: string,
  clueName: string,
  clueSummary: string,
  secretText: string,
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: { text: "Lantern light sways.", source: "provisional" },
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: [{ text: secretText, status: "hidden" }],
        update: [],
        removeIds: [],
      },
      gmThreads: {
        add: [{ text: "GM thread: watch the bell tower.", status: "hidden" }],
        update: [],
        removeIds: [],
      },
    },
    revealSecretIds: [],
    provisionalFacts: [
      {
        kind: "clue",
        name: clueName,
        summary: clueSummary,
        visibility: "player-visible",
      },
    ],
    sourceRecordIds: [],
    suggestedActions: ["Wait quietly", "Inspect the crate", "Speak to Orin"],
  };
}

function buildSeedSession(): AdventureSession {
  const base = initialSession({
    vaultId: "vault-switch",
    title: "Lantern Crossing",
    premise: "Trace the missing courier.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Night watch scout.",
    },
    now: "2026-12-20T05:00:00.000Z",
    idGenerator: () => "sess-switch",
  });
  let seq = 0;
  const committed = applyCompletedTurn(
    base,
    makeProposal(
      "Fog rolls past Stone Quay.",
      "Salt mark",
      "Fresh salt rings mark the mooring post.",
      "Turn 1 hidden: Vane forged the manifest.",
    ),
    {
      turnId: "turn-1",
      inputId: "in-1",
      playerAction: "Inspect the pier",
      now: "2026-12-20T05:05:00.000Z",
    },
    "2026-12-20T05:05:00.000Z",
    () => `id-${++seq}`,
  );
  if (!committed.ok) throw new Error(committed.error);
  return parseAdventureSession(committed.value);
}

function createHarness(
  shared: {
    root: FileSystemDirectoryHandle;
    db: ReturnType<typeof createMemoryDb>;
    storage: ReturnType<typeof createMemoryStorage>;
    clockMs: number;
    seq: number;
  },
  generationOverride?: AdventureGenerationService,
) {
  const clock = { now: () => (shared.clockMs += 10) };
  const ids = { uuid: () => `s-${++shared.seq}` };
  const repository = new AdventureSessionRepository(async () => shared.root, {
    clock,
    idGenerator: ids,
  });
  const authority = new AdventureControlAuthority(
    shared.db as never,
    clock,
    ids,
  );
  const saveStore = new SoloAdventureSaveStore({
    storage: shared.storage,
    durableIndex: null,
    repository,
    createVault: async () => "vault-switch",
    hasVault: async (id) => id === "vault-switch",
    isGuest: () => false,
  });
  shared.storage.setItem(
    SOLO_SAVE_INDEX_KEY,
    JSON.stringify({ version: 1, vaultIds: ["vault-switch"] }),
  );
  const settings: SoloAiSettingsPort = {
    apiKey: null,
    effectiveApiKey: null,
    modelName: "gemini-3.5-flash-lite",
    connectionMode: "system-proxy",
    setKey: vi.fn(async () => {}),
    clearKey: vi.fn(async () => {}),
  };
  const controller = new SoloAdventureSessionController({
    repository,
    authority,
    coordinator: new AdventureControlCoordinator(authority, () => null),
    saveStore,
    policy: { aiDisabled: false, toggleAiDisabled() {} },
    settings,
    idGenerator: () => `s-${++shared.seq}`,
    now: () => "2026-12-20T05:10:00.000Z",
    isGuest: () => false,
    isStorageAiEnabled: () => true,
    isOnline: () => true,
    bootstrapStorage: async () => {},
    clearGenerationInteraction: async () => {},
    confirmGenerationInteraction: async () => {},
    ...(generationOverride ? { generation: generationOverride } : {}),
  });
  return { controller, repository, authority, saveStore, clock, ids };
}

function createFullGmManager(
  shared: {
    root: FileSystemDirectoryHandle;
    db: ReturnType<typeof createMemoryDb>;
    clockMs: number;
    seq: number;
  },
  generation: AdventureGenerationService,
) {
  const clock = { now: () => (shared.clockMs += 10) };
  const ids = { uuid: () => `gm-${++shared.seq}` };
  const repository = new AdventureSessionRepository(async () => shared.root, {
    clock,
    idGenerator: ids,
  });
  const authority = new AdventureControlAuthority(
    shared.db as never,
    clock,
    ids,
  );
  return new AdventureManager({
    repository,
    coordinator: new AdventureControlCoordinator(authority, () => null),
    authority,
    generation,
    idGenerator: () => `gm-${++shared.seq}`,
    now: () => "2026-12-20T05:12:00.000Z",
    clearGenerationInteraction: async () => {},
    confirmGenerationInteraction: async () => {},
  });
}

describe("Solo -> full AI GM explicit switch contract (#6110)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Stay in solo play preserves draft, scroll position, focus, and lease without navigating", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 10_000,
      seq: 0,
    };
    const harness = createHarness(shared);
    const seed = buildSeedSession();
    const saved = await harness.repository.save(null, seed);
    expect(saved.ok).toBe(true);
    const opened = await harness.controller.openSession(seed.vaultId, seed.id);
    expect(opened).toBe(true);
    harness.controller.manager.draft = "Check under the jetty planks";

    const navigate = vi.fn();
    const { unmount } = render(SoloAdventureSessionView, {
      props: { controller: harness.controller, onNavigateToFullGm: navigate },
    });

    const viewport = screen.getByTestId("solo-session-transcript");
    viewport.scrollTop = 185;

    await fireEvent.click(screen.getByTestId("solo-secondary-menu-trigger"));
    await fireEvent.click(screen.getByTestId("solo-menu-open-full-gm"));

    const dialog = await screen.findByTestId("solo-full-gm-confirm-dialog");
    const normalizedText = dialog.textContent?.replace(/\s+/g, " ") ?? "";
    expect(normalizedText).toContain("world history");
    expect(normalizedText).toContain("hidden secrets");
    expect(normalizedText).toContain("no import, promotion, or copying");

    await fireEvent.click(screen.getByTestId("solo-full-gm-stay"));
    await waitFor(() => {
      expect(screen.queryByTestId("solo-full-gm-confirm-dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(viewport.scrollTop).toBe(185);
      expect(document.activeElement?.getAttribute("data-testid")).toBe(
        "solo-secondary-menu-trigger",
      );
    });

    expect(navigate).not.toHaveBeenCalled();
    expect(harness.controller.manager.draft).toBe(
      "Check under the jetty planks",
    );
    expect(harness.controller.session?.id).toBe(seed.id);
    expect(harness.controller.manager.readOnly).toBe(false);
    unmount();
  });

  it("waits for or cancels an in-flight turn safely and recovers on navigation failure", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 10_000,
      seq: 0,
    };
    let resolveTurn!: (proposal: AdventureTurnProposal) => void;
    const generation: AdventureGenerationService = {
      generate: vi.fn(
        (
          request: { signal?: AbortSignal },
          options?: { signal?: AbortSignal },
        ) =>
          new Promise<AdventureTurnProposal>((resolve, reject) => {
            resolveTurn = resolve;
            const signal = options?.signal ?? request?.signal;
            signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      ),
    };
    const harness = createHarness(shared, generation);
    const seed = buildSeedSession();
    await harness.repository.save(null, seed);
    await harness.controller.openSession(seed.vaultId, seed.id);

    // 1. Wait mode commits turn 2 before navigating
    const playPromise = harness.controller.submitPlayAction("Open the crate");
    await waitFor(() => expect(generation.generate).toHaveBeenCalledOnce());

    const waitNav = vi.fn();
    const waitSwitch = harness.controller.switchToFullAiGm(waitNav, {
      mode: "wait",
    });
    expect(waitNav).not.toHaveBeenCalled();
    resolveTurn(
      makeProposal(
        "Inside the crate sits a dry oilskin packet.",
        "Oilskin packet",
        "Contains blank shipping labels.",
        "Turn 2 hidden: packet belongs to Red Ledger.",
      ),
    );
    await playPromise;
    const waited = await waitSwitch;
    expect(waited.ok).toBe(true);
    expect(waitNav).toHaveBeenCalledOnce();

    // 2. Cancel mode aborts in-flight generation without duplicating turns
    await harness.controller.openSession(seed.vaultId, seed.id);
    const turnsBeforeCancel = harness.controller.session?.turns.length ?? 0;
    const cancelPlay = harness.controller.submitPlayAction("Search the boat");
    await waitFor(() => expect(generation.generate).toHaveBeenCalledTimes(2));

    const cancelNav = vi.fn();
    const cancelled = await harness.controller.switchToFullAiGm(cancelNav, {
      mode: "cancel",
    });
    await cancelPlay.catch(() => {});
    expect(cancelled.ok).toBe(true);
    expect(cancelNav).toHaveBeenCalledOnce();

    // 3. Failed navigation recovers session at same revision with draft intact
    await harness.controller.openSession(seed.vaultId, seed.id);
    const revisionBeforeFail = harness.controller.session?.revision;
    harness.controller.manager.draft = "Keep this draft";
    const failResult = await harness.controller.switchToFullAiGm(async () => {
      throw new Error("navigation-blocked");
    });
    expect(failResult.ok).toBe(false);
    expect(harness.controller.session?.revision).toBe(revisionBeforeFail);
    expect(harness.controller.session?.turns.length).toBe(turnsBeforeCancel);
    expect(harness.controller.manager.draft).toBe("Keep this draft");
    expect(harness.controller.manager.readOnly).toBe(false);
  });

  it("round-trips solo -> full AI GM turn -> return to solo without copies, spoilers, or replay", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 10_000,
      seq: 0,
    };
    const solo = createHarness(shared);
    const seed = buildSeedSession();
    const saved = await solo.repository.save(null, seed);
    expect(saved.ok).toBe(true);
    await solo.controller.openSession(seed.vaultId, seed.id);
    const revAtSwitch = solo.controller.session?.revision;

    let capturedFullGmUrl = "";
    const switched = await solo.controller.switchToFullAiGm((url) => {
      capturedFullGmUrl = url;
    });
    expect(switched.ok).toBe(true);

    const target = parseFullAiGmTarget(
      new URL(capturedFullGmUrl, "https://codex.local").searchParams,
    );
    expect(target).toEqual({
      identity: { vaultId: seed.vaultId, sessionId: seed.id },
      fromSolo: true,
      skipAutoResumeRoll: false,
    });

    // Open exact same vault, session, and revision inside full AI GM manager
    const fullGmGen: AdventureGenerationService = {
      generate: vi.fn(async () =>
        makeProposal(
          "A soaked manifest drifts beside the rudder.",
          "Soaked manifest",
          "Stamped with the harbor clerk's blue seal.",
          "Turn 2 GM secret: the clerk works for Black Spire.",
        ),
      ),
    };
    const fullGm = createFullGmManager(shared, fullGmGen);
    await fullGm.switchTo(target!.identity.vaultId, target!.identity.sessionId);
    expect(fullGm.session?.id).toBe(seed.id);
    expect(fullGm.session?.vaultId).toBe(seed.vaultId);
    expect(fullGm.session?.revision).toBe(revAtSwitch);
    expect(
      fullGm.session?.hiddenState.secrets.some((s) =>
        s.text.includes("Vane forged the manifest"),
      ),
    ).toBe(true);
    expect(fullGm.session?.hiddenState.gmThreads.length).toBeGreaterThan(0);

    // Advance one turn in full AI GM
    expect(fullGm.readOnly).toBe(false);
    await fullGm.submitAction("Check the rudder", true);
    expect(fullGm.errorMessage).toBeNull();
    expect(fullGm.session?.turns).toHaveLength(2);
    const revAfterFullGm = fullGm.session?.revision;

    // Return to solo play at the same turn
    let capturedSoloUrl = "";
    const returned = await executeReturnToSolo({
      manager: fullGm,
      base: "",
      navigate: (url) => {
        capturedSoloUrl = url;
      },
    });
    expect(returned.ok).toBe(true);

    // Cold-reload solo controller at returned URL
    const reloaded = createHarness(shared);
    const params = new URL(capturedSoloUrl, "https://codex.local").searchParams;
    const ok = await reloaded.controller.openSession(
      params.get("vault")!,
      params.get("session")!,
    );
    expect(ok).toBe(true);
    expect(reloaded.controller.session?.turns).toHaveLength(2);
    expect(reloaded.controller.session?.revision).toBe(revAfterFullGm);

    const view = reloaded.controller.playerView;
    expect(view?.provisionalFacts.map((f) => f.name)).toContain(
      "Soaked manifest",
    );
    expect(JSON.stringify(view)).not.toContain("Vane forged the manifest");
    expect(JSON.stringify(view)).not.toContain("Black Spire");
    expect(JSON.stringify(view)).not.toContain("GM thread:");

    const { unmount } = render(SoloAdventureSessionView, {
      props: { controller: reloaded.controller },
    });
    expect(
      screen
        .getByTestId("solo-turn-count")
        .textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toBe("2 turns");
    expect(screen.getByTestId("solo-session-view").textContent).not.toContain(
      "Black Spire",
    );
    expect(screen.getByTestId("solo-session-view").textContent).not.toContain(
      "Vane forged the manifest",
    );
    unmount();

    // Only one session exists in the vault — no import, copy, or promotion
    const listed = await reloaded.repository.list(seed.vaultId);
    expect(listed.entries.map((e) => e.id)).toEqual([seed.id]);
  });

  it("waits for rollMutationPending and cancels navigation when Stay fires during close()", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 20_000,
      seq: 0,
    };
    const harness = createHarness(shared);
    const seed = buildSeedSession();
    await harness.repository.save(null, seed);
    await harness.controller.openSession(seed.vaultId, seed.id);
    harness.controller.manager.draft = "Keep this draft";

    // 1. Wait mode blocks close until rollMutationPending clears
    harness.controller.manager.rollMutationPending = true;
    const waitNav = vi.fn();
    let closedEarly = false;
    const origClose = harness.controller.manager.close.bind(
      harness.controller.manager,
    );
    vi.spyOn(harness.controller.manager, "close").mockImplementation(
      async () => {
        if (harness.controller.manager.rollMutationPending) closedEarly = true;
        return origClose();
      },
    );

    const waitSwitch = harness.controller.switchToFullAiGm(waitNav, {
      mode: "wait",
    });
    await Promise.resolve();
    expect(waitNav).not.toHaveBeenCalled();
    harness.controller.manager.rollMutationPending = false;
    const waitResult = await waitSwitch;
    expect(closedEarly).toBe(false);
    expect(waitResult.ok).toBe(true);
    expect(waitNav).toHaveBeenCalledOnce();

    // Reopen for cancel-during-close check
    await harness.controller.openSession(seed.vaultId, seed.id);
    harness.controller.manager.draft = "Still here after stay";

    let resolveClose!: () => void;
    const closePromise = new Promise<void>((resolve) => {
      resolveClose = resolve;
    });
    vi.spyOn(harness.controller.manager, "close").mockImplementation(
      async () => {
        await closePromise;
        return origClose();
      },
    );

    const stayNav = vi.fn();
    const cancelSwitch = harness.controller.switchToFullAiGm(stayNav, {
      mode: "wait",
    });
    await Promise.resolve();
    harness.controller.cancelPendingSwitch();
    resolveClose();
    const cancelResult = await cancelSwitch;
    expect(cancelResult).toEqual({ ok: false, cancelled: true });
    expect(stayNav).not.toHaveBeenCalled();
    expect(harness.controller.session?.id).toBe(seed.id);
    expect(harness.controller.manager.draft).toBe("Still here after stay");
  });

  it("cancels roll-resolution generation when switch cancels during outcome save", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 30_000,
      seq: 0,
    };
    const generation = {
      generate: vi.fn(async () =>
        makeProposal("Should not run", "None", "None", "Secret"),
      ),
    } as unknown as AdventureGenerationService;
    const harness = createHarness(shared, generation);
    const seed: AdventureSession = {
      ...buildSeedSession(),
      pendingRoll: {
        id: "roll-1",
        inputId: "in-roll-1",
        playerAction: "Leap the gap",
        uncertainty: "Wet stones may slip",
        stakes: "Fall into the harbor",
        resolutionStatus: "awaiting-outcome",
        dice: {
          expression: "1d20",
          bands: [
            { id: "fail", label: "Failure", minimum: 1, maximum: 10 },
            { id: "pass", label: "Success", minimum: 11, maximum: 20 },
          ],
        },
        createdAt: "2026-12-20T05:10:00.000Z",
      },
    };
    const saved = await harness.repository.save(null, seed);
    expect(saved.ok).toBe(true);
    const opened = await harness.controller.openSession(seed.vaultId, seed.id);
    expect(opened).toBe(true);
    expect(harness.controller.manager.session?.pendingRoll?.inputId).toBe(
      "in-roll-1",
    );
    expect(harness.controller.manager.readOnly).toBe(false);

    let releaseSave!: () => void;
    let markSaveStarted!: () => void;
    const saveStarted = new Promise<void>((resolve) => {
      markSaveStarted = resolve;
    });
    const saveGate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    const origSave = harness.repository.save.bind(harness.repository);
    vi.spyOn(harness.repository, "save").mockImplementationOnce(
      async (expected, next) => {
        markSaveStarted();
        await saveGate;
        return origSave(expected, next);
      },
    );

    const recordPromise = harness.controller.manager.recordRollOutcome({
      kind: "numeric",
      value: 14,
      label: "1d20 = 14",
    });
    await Promise.race([saveStarted, recordPromise]);
    expect(harness.controller.manager.errorMessage).toBeNull();
    expect(harness.controller.manager.rollMutationPending).toBe(true);

    const nav = vi.fn();
    const switchPromise = harness.controller.switchToFullAiGm(nav, {
      mode: "cancel",
    });
    releaseSave();
    await recordPromise;
    const result = await switchPromise;
    expect(result.ok).toBe(true);
    expect(nav).toHaveBeenCalledOnce();
    const targetUrl = nav.mock.calls[0]![0] as string;
    expect(targetUrl).toContain("resumeRoll=0");
    expect(generation.generate).not.toHaveBeenCalled();

    const persisted = await harness.repository.load(seed.vaultId, seed.id);
    expect(persisted.session?.pendingRoll?.suppliedOutcome?.kind).toBe(
      "numeric",
    );

    // Full AI GM target open respects skipAutoResumeRoll and does not restart AI generation
    const parsedTarget = parseFullAiGmTarget(
      new URL(targetUrl, "https://codex.local").searchParams,
    );
    expect(parsedTarget?.skipAutoResumeRoll).toBe(true);
    const fullGmManager = createFullGmManager(shared, generation);
    await fullGmManager.switchTo(seed.vaultId, seed.id, {
      autoResumeRecordedRoll: !parsedTarget!.skipAutoResumeRoll,
    });
    expect(fullGmManager.session?.id).toBe(seed.id);
    expect(fullGmManager.phase).toBe("ready-to-resolve");
    expect(generation.generate).not.toHaveBeenCalled();
    await fullGmManager.destroy();
  });

  it("awaits active reloadPreservingDraft() during Wait switch and disables Stay once navigation starts (#6159)", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 40_000,
      seq: 0,
    };
    const harness = createHarness(shared);
    const seed = buildSeedSession();
    await harness.repository.save(null, seed);
    await harness.controller.openSession(seed.vaultId, seed.id);

    // 1. Wait mode awaits active reloadPreservingDraft() before closing for switch
    let releaseReloadOpen!: () => void;
    let reloadOpenStarted!: () => void;
    const reloadOpenReady = new Promise<void>((resolve) => {
      reloadOpenStarted = resolve;
    });
    const origOpen = harness.controller.manager.open.bind(
      harness.controller.manager,
    );
    vi.spyOn(harness.controller.manager, "open").mockImplementationOnce(
      async (v, s, isCurrent) => {
        reloadOpenStarted();
        await new Promise<void>((resolve) => {
          releaseReloadOpen = resolve;
        });
        return origOpen(v, s, isCurrent);
      },
    );

    const reloadPromise = harness.controller.reloadPreservingDraft();
    await reloadOpenReady;
    expect(harness.controller.reloading).toBe(true);

    const waitNav = vi.fn();
    let closedDuringReload = false;
    const origClose = harness.controller.manager.close.bind(
      harness.controller.manager,
    );
    vi.spyOn(harness.controller.manager, "close").mockImplementation(
      async () => {
        if (harness.controller.reloading) closedDuringReload = true;
        return origClose();
      },
    );
    const switchPromise = harness.controller.switchToFullAiGm(waitNav, {
      mode: "wait",
    });
    await Promise.resolve();
    expect(waitNav).not.toHaveBeenCalled();
    releaseReloadOpen();
    await reloadPromise;
    const switchResult = await switchPromise;
    expect(closedDuringReload).toBe(false);
    expect(switchResult.ok).toBe(true);
    expect(waitNav).toHaveBeenCalledOnce();

    // 2. Stay button is disabled once navigate() starts & backdrop uses dark blur
    await harness.controller.openSession(seed.vaultId, seed.id);
    let releaseNav!: () => void;
    let navStarted!: () => void;
    const navReady = new Promise<void>((resolve) => {
      navStarted = resolve;
    });
    const slowNav = vi.fn(async () => {
      navStarted();
      await new Promise<void>((resolve) => {
        releaseNav = resolve;
      });
    });

    const { unmount } = render(SoloAdventureSessionView, {
      props: { controller: harness.controller, onNavigateToFullGm: slowNav },
    });
    await fireEvent.click(screen.getByTestId("solo-secondary-menu-trigger"));
    await fireEvent.click(screen.getByTestId("solo-menu-open-full-gm"));
    const dialog = await screen.findByTestId("solo-full-gm-confirm-dialog");
    const backdrop = dialog.parentElement?.querySelector(
      'button[aria-label="Stay in solo play"]',
    );
    expect(backdrop?.className).toContain("bg-black/85");
    expect(backdrop?.className).toContain("backdrop-blur-md");

    await fireEvent.click(screen.getByTestId("solo-full-gm-confirm"));
    await navReady;
    await waitFor(() => {
      expect(
        (screen.getByTestId("solo-full-gm-stay") as HTMLButtonElement).disabled,
      ).toBe(true);
    });
    releaseNav();
    await waitFor(() => expect(slowNav).toHaveBeenCalledOnce());
    unmount();
  });

  it("preserves skipAutoResumeRoll when Cancel handoff interrupts reloadPreservingDraft() on a recorded roll", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 50_000,
      seq: 0,
    };
    const generation = {
      generate: vi.fn(async () =>
        makeProposal("Should not auto-resume", "None", "None", "Secret"),
      ),
    } as unknown as AdventureGenerationService;
    const harness = createHarness(shared, generation);
    const seed: AdventureSession = {
      ...buildSeedSession(),
      pendingRoll: {
        id: "roll-reload-cancel",
        inputId: "in-roll-reload-cancel",
        playerAction: "Cross the slick gangplank",
        uncertainty: "Wet timber",
        stakes: "Drop the lantern",
        resolutionStatus: "awaiting-outcome",
        dice: {
          expression: "1d20",
          bands: [
            { id: "fail", label: "Failure", minimum: 1, maximum: 10 },
            { id: "pass", label: "Success", minimum: 11, maximum: 20 },
          ],
        },
        suppliedOutcome: {
          kind: "numeric",
          value: 16,
          label: "1d20 = 16",
          recordedAt: "2026-12-20T05:11:00.000Z",
        },
        createdAt: "2026-12-20T05:10:00.000Z",
      },
    };
    expect((await harness.repository.save(null, seed)).ok).toBe(true);
    expect(await harness.controller.openSession(seed.vaultId, seed.id)).toBe(
      true,
    );

    let releaseReloadOpen!: () => void;
    let reloadOpenStarted!: () => void;
    const reloadOpenReady = new Promise<void>((resolve) => {
      reloadOpenStarted = resolve;
    });
    const origOpen = harness.controller.manager.open.bind(
      harness.controller.manager,
    );
    vi.spyOn(harness.controller.manager, "open").mockImplementationOnce(
      async (v, s, isCurrent) => {
        reloadOpenStarted();
        await new Promise<void>((resolve) => {
          releaseReloadOpen = resolve;
        });
        return origOpen(v, s, isCurrent);
      },
    );

    const reloadPromise = harness.controller.reloadPreservingDraft();
    await reloadOpenReady;
    expect(harness.controller.manager.session).toBeNull();

    const nav = vi.fn();
    const switchPromise = harness.controller.switchToFullAiGm(nav, {
      mode: "cancel",
    });
    releaseReloadOpen();
    await reloadPromise;
    const result = await switchPromise;
    expect(result.ok).toBe(true);
    expect(nav).toHaveBeenCalledOnce();
    const targetUrl = nav.mock.calls[0]![0] as string;
    expect(targetUrl).toContain("resumeRoll=0");

    const parsedTarget = parseFullAiGmTarget(
      new URL(targetUrl, "https://codex.local").searchParams,
    );
    expect(parsedTarget?.skipAutoResumeRoll).toBe(true);
    const fullGmManager = createFullGmManager(shared, generation);
    await fullGmManager.switchTo(seed.vaultId, seed.id, {
      autoResumeRecordedRoll: !parsedTarget!.skipAutoResumeRoll,
    });
    expect(fullGmManager.phase).toBe("ready-to-resolve");
    expect(generation.generate).not.toHaveBeenCalled();
    await fullGmManager.destroy();
  });
});
