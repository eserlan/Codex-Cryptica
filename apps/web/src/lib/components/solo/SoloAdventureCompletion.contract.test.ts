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
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import SoloAdventureSessionView from "./SoloAdventureSessionView.svelte";
import {
  SOLO_SAVE_INDEX_KEY,
  SoloAdventureSaveStore,
} from "./solo-adventure-saves.js";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";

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
  withFacts: boolean,
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: { text: "Dawn clears the bay.", source: "provisional" },
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: {
        add: withFacts
          ? [
              {
                text: "Ferryman Orin",
                source: "provisional",
                personId: "person-orin",
              },
            ]
          : [],
        update: [],
        removeIds: [],
      },
      knownFacts: {
        add: withFacts
          ? [{ text: "Stone Quay dock is safe again.", source: "provisional" }]
          : [],
        update: [],
        removeIds: [],
      },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: withFacts
          ? [
              {
                text: "Orin secretly reports to the Black Spire cabal.",
                status: "hidden",
              },
            ]
          : [],
        update: [],
        removeIds: [],
      },
      gmThreads: {
        add: withFacts
          ? [
              {
                text: "Black Spire sends an envoy at noon.",
                status: "hidden",
              },
            ]
          : [],
        update: [],
        removeIds: [],
      },
    },
    revealSecretIds: [],
    provisionalFacts: withFacts
      ? [
          {
            kind: "person",
            name: "Ferryman Orin",
            summary: "Knows every current along the jetty.",
            visibility: "player-visible",
          },
          {
            kind: "clue",
            name: "Brass ferry seal",
            summary: "Marked with a harbor anchor.",
            visibility: "player-visible",
          },
          {
            kind: "clue",
            name: "Secret envoy note",
            summary: "Signed by Black Spire.",
            visibility: "gm-only",
          },
        ]
      : [],
    sourceRecordIds: [],
    suggestedActions: ["Inspect the bell", "Thank Orin", "Walk back inland"],
    timeAdvance: {
      minutes: 20,
      cause: "Returning the harbor bell",
      developments: [],
    },
  };
}

function buildCompletedSeed(): AdventureSession {
  const base = initialSession({
    vaultId: "vault-complete",
    title: "Bell of Stone Quay",
    premise: "Recover the missing harbor bell.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Night courier.",
    },
    now: "2026-12-20T05:00:00.000Z",
    idGenerator: () => "sess-complete",
  });
  let seq = 0;
  const committed = applyCompletedTurn(
    base,
    makeProposal("You set the harbor bell back into its timber cradle.", true),
    {
      turnId: "turn-1",
      inputId: "in-1",
      playerAction: "Raise the bell",
      now: "2026-12-20T05:20:00.000Z",
    },
    "2026-12-20T05:20:00.000Z",
    () => `id-${++seq}`,
  );
  if (!committed.ok) throw new Error(committed.error);
  const supportingFactId = committed.value.visibleState.knownFacts[0]?.id;
  if (!supportingFactId) throw new Error("Missing supporting known fact");
  return parseAdventureSession({
    ...committed.value,
    emergentThreads: [
      {
        id: "thread-bell",
        title: "Restore the harbor bell",
        goal: "Restore the harbor bell",
        status: "resolved",
        outcome: {
          result: "achieved",
          reason: "The harbor bell rings clearly across Stone Quay.",
          sourceTurnId: "turn-1",
          supportingFactIds: [supportingFactId],
          supportingCommitmentIds: [],
          recordedAt: "2026-12-20T05:20:00.000Z",
          sequence: 1,
          unresolvedConsequences: ["Who cut the mooring lantern rope?"],
        },
        provenance: "play",
        topicTokens: ["bell"],
        linkedPersonIds: [],
        linkedPlaceIds: [],
        linkedFactIds: [],
        linkedCommitmentIds: [],
        openQuestions: [],
        knownConsequences: ["Stone Quay is open to night ferries."],
        gmOnlyDevelopments: ["Black Spire monitors the cove."],
        createdAtTurnId: "turn-1",
        updatedAtTurnId: "turn-1",
        turnCount: 1,
      },
    ],
  });
}

function createHarness(shared: {
  root: FileSystemDirectoryHandle;
  db: ReturnType<typeof createMemoryDb>;
  storage: ReturnType<typeof createMemoryStorage>;
  clockMs: number;
  seq: number;
}) {
  const clock = { now: () => (shared.clockMs += 10) };
  const ids = { uuid: () => `c-${++shared.seq}` };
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
    createVault: async () => "vault-complete",
    hasVault: async (id) => id === "vault-complete",
    isGuest: () => false,
  });
  shared.storage.setItem(
    SOLO_SAVE_INDEX_KEY,
    JSON.stringify({ version: 1, vaultIds: ["vault-complete"] }),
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
    idGenerator: () => `c-${++shared.seq}`,
    now: () => "2026-12-20T05:25:00.000Z",
    isGuest: () => false,
    isStorageAiEnabled: () => true,
    isOnline: () => true,
    bootstrapStorage: async () => {},
    clearGenerationInteraction: async () => {},
    confirmGenerationInteraction: async () => {},
  });
  return { controller, repository };
}

describe("SoloAdventureCompletion contract (#6111)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows spoiler-safe recap, preserves ending on failed sequel launch, and persists continuation across reload", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 12_000,
      seq: 0,
    };
    const { controller, repository } = createHarness(shared);
    const seed = buildCompletedSeed();
    const saved = await repository.save(null, seed);
    expect(saved.ok).toBe(true);
    await controller.openSession(seed.vaultId, seed.id);

    const navigate = vi.fn();
    const { unmount } = render(SoloAdventureSessionView, {
      props: { controller, onNavigateToFullGm: navigate },
    });

    const panel = await screen.findByTestId("solo-completion-panel");
    expect(panel.textContent).toContain("Restore the harbor bell");
    expect(panel.textContent).toContain("Brass ferry seal");
    expect(panel.textContent).toContain("Ferryman Orin");
    expect(panel.textContent).not.toContain("Black Spire");
    expect(panel.textContent).not.toContain("Secret envoy note");
    expect(panel.querySelectorAll("a")).toHaveLength(0);
    expect(screen.getByTestId("solo-completion-stats").textContent).toContain(
      "20m",
    );

    // Explore my world opens the shared confirmation dialog; Stay keeps ending
    await fireEvent.click(screen.getByTestId("solo-completion-explore-world"));
    const dialog = await screen.findByTestId("solo-full-gm-confirm-dialog");
    expect(dialog.textContent).toContain("Explore your world in full AI GM?");
    await fireEvent.click(screen.getByTestId("solo-full-gm-stay"));
    await waitFor(() => {
      expect(screen.queryByTestId("solo-full-gm-confirm-dialog")).toBeNull();
    });
    expect(screen.getByTestId("solo-completion-panel")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();

    // Failed sequel launch preserves the ending and never opens the workspace
    const launchBtn = screen.getAllByRole("button", {
      name: /Start related adventure/i,
    })[0]!;
    vi.spyOn(repository, "save").mockResolvedValueOnce({
      ok: false,
      error: new Error("write-failed"),
    });
    await fireEvent.click(launchBtn);
    const err = await screen.findByTestId("solo-completion-error");
    expect(err.textContent).toContain("Your completed ending is still here");
    expect(screen.getByTestId("solo-completion-panel")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();

    // Retry sequel launch succeeds and persists focused continuation across cold reload
    await fireEvent.click(launchBtn);
    await waitFor(() => {
      expect(screen.queryByTestId("solo-completion-panel")).toBeNull();
    });
    expect(controller.session?.turns).toHaveLength(1);
    expect(controller.session?.scenarioCollection?.items.length).toBe(1);
    expect(controller.session?.scenarioCollection?.focusedScenarioId).toBe(
      controller.session?.scenarioCollection?.items[0]?.id,
    );
    unmount();

    const reloaded = createHarness(shared);
    await reloaded.controller.openSession(seed.vaultId, seed.id);
    expect(reloaded.controller.session?.turns).toHaveLength(1);
    expect(reloaded.controller.session?.scenarioCollection?.items.length).toBe(
      1,
    );
    expect(reloaded.controller.playerView?.completion).toBeNull();
  });

  it("supports Start a fresh adventure, Return to solo library, and Continue exploring while keeping the completed save", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 12_000,
      seq: 0,
    };
    const { controller, repository } = createHarness(shared);
    const seed = buildCompletedSeed();
    await repository.save(null, seed);
    await controller.openSession(seed.vaultId, seed.id);

    const view1 = render(SoloAdventureSessionView, {
      props: { controller },
    });
    await fireEvent.click(screen.getByTestId("solo-completion-fresh"));
    await waitFor(() => {
      expect(controller.startViewOpen).toBe(true);
      expect(controller.status).toBe("ready");
    });
    view1.unmount();

    // Completed story stays preserved in repository
    const listed = await repository.list(seed.vaultId);
    expect(listed.entries.map((e) => e.id)).toEqual([seed.id]);

    // Reopen and confirm Explore my world navigates cleanly
    const seed2 = {
      ...seed,
      id: "sess-complete-2",
      acknowledgedOutcomeIds: [],
    };
    await repository.save(null, seed2);
    await controller.openSession(seed2.vaultId, seed2.id);
    const nav = vi.fn();
    const view2 = render(SoloAdventureSessionView, {
      props: { controller, onNavigateToFullGm: nav },
    });
    await fireEvent.click(screen.getByTestId("solo-completion-explore-world"));
    await fireEvent.click(await screen.findByTestId("solo-full-gm-confirm"));
    await waitFor(() => {
      expect(nav).toHaveBeenCalledWith(
        "/adventure?vault=vault-complete&session=sess-complete-2&from=solo",
      );
    });
    view2.unmount();
  });

  it("serializes completion writes with composer/play actions, handles Escape with modal precedence, and clarifies read-only/failure copy (#6160)", async () => {
    const shared = {
      root: createMemoryDirectory(),
      db: createMemoryDb(),
      storage: createMemoryStorage(),
      clockMs: 15_000,
      seq: 0,
    };
    const { controller, repository } = createHarness(shared);
    const seed = buildCompletedSeed();
    await repository.save(null, seed);
    await controller.openSession(seed.vaultId, seed.id);

    const view = render(SoloAdventureSessionView, {
      props: { controller },
    });
    await screen.findByTestId("solo-completion-panel");
    const completionEventId = controller.playerView!.completion!.eventId;

    // 1. Escape closes modal dialog first without dismissing completion panel
    await fireEvent.click(screen.getByTestId("solo-completion-explore-world"));
    await screen.findByTestId("solo-full-gm-confirm-dialog");
    await fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("solo-full-gm-confirm-dialog")).toBeNull();
    });
    expect(screen.getByTestId("solo-completion-panel")).toBeTruthy();

    // 2. Failed acknowledgeCompletion returns "failed" and copy does not claim dismissal
    vi.spyOn(repository, "save").mockResolvedValueOnce({
      ok: false,
      error: new Error("disk-full"),
    });
    await fireEvent.click(screen.getByTestId("solo-completion-continue"));
    const ackErr = await screen.findByTestId("solo-completion-error");
    expect(ackErr.textContent).not.toContain("Dismissed for this view");
    expect(screen.getByTestId("solo-completion-panel")).toBeTruthy();

    // 3. Pending completion write disables composer and blocks concurrent submitPlayAction
    let releaseAckSave!: () => void;
    let ackSaveStarted!: () => void;
    const ackSaveReady = new Promise<void>((resolve) => {
      ackSaveStarted = resolve;
    });
    const origSave = repository.save.bind(repository);
    vi.spyOn(repository, "save").mockImplementationOnce(
      async (expected, next) => {
        ackSaveStarted();
        await new Promise<void>((resolve) => {
          releaseAckSave = resolve;
        });
        return origSave(expected, next);
      },
    );
    const submitSpy = vi.spyOn(controller.manager, "submitAction");
    // Trigger via persistent window Escape (no modal dialog open)
    await fireEvent.keyDown(window, { key: "Escape" });
    await ackSaveReady;
    expect(controller.completionMutationPending).toBe(true);
    await waitFor(() => {
      expect(
        (screen.getByTestId("solo-composer-input") as HTMLTextAreaElement)
          .disabled,
      ).toBe(true);
    });
    await controller.submitPlayAction("Should be blocked while saving ack");
    expect(submitSpy).not.toHaveBeenCalled();

    releaseAckSave();
    await waitFor(() => {
      expect(controller.completionMutationPending).toBe(false);
      expect(screen.queryByTestId("solo-completion-panel")).toBeNull();
    });

    // Re-acknowledging an already-acknowledged event returns "noop"
    expect(await controller.acknowledgeCompletion(completionEventId)).toBe(
      "noop",
    );
    view.unmount();

    // 4. Read-only active session (lease held by another tab) explains read-only state and disables sequel launch
    const readOnlySeed: AdventureSession = {
      ...buildCompletedSeed(),
      id: "sess-complete-ro",
      status: "active",
      acknowledgedOutcomeIds: [],
    };
    await repository.save(null, readOnlySeed);
    const otherTabAuthority = new AdventureControlAuthority(
      shared.db as never,
      { now: () => shared.clockMs },
      { uuid: () => "other-tab-lease" },
    );
    const heldLease = await otherTabAuthority.acquire({
      vaultId: readOnlySeed.vaultId,
      sessionId: readOnlySeed.id,
    });
    expect(heldLease.ok).toBe(true);
    await controller.openSession(readOnlySeed.vaultId, readOnlySeed.id);
    expect(controller.manager.readOnly).toBe(true);
    expect(await controller.acknowledgeCompletion(completionEventId)).toBe(
      "noop",
    );

    const roView = render(SoloAdventureSessionView, {
      props: { controller },
    });
    await screen.findByTestId("solo-completion-panel");
    expect(
      screen.getByTestId("solo-completion-readonly-notice").textContent,
    ).toContain("read-only");
    expect(screen.queryByTestId("solo-completion-related-list")).toBeNull();
    roView.unmount();
  });
});
