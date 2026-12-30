/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import {
  applyCompletedTurn,
  compileAdventureJsonV1Sync,
  parseAdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import SoloAdventureLibraryPanel from "./SoloAdventureLibraryPanel.svelte";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";
import SoloAdventureShell from "./SoloAdventureShell.svelte";
import SoloAdventureSessionView from "./SoloAdventureSessionView.svelte";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";
import { createRawSnippet } from "svelte";
import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";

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

function proposal(narration: string): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: { text: "Quiet harbor", source: "provisional" },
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

async function setup() {
  const root = createMemoryDirectory();
  const db = createMemoryDb();
  let seq = 0;
  const clock = { now: () => 2000 };
  const ids = { uuid: () => `id-${++seq}` };
  const repository = new AdventureSessionRepository(async () => root, {
    clock,
    idGenerator: ids,
  });
  const authority = new AdventureControlAuthority(db as never, clock, ids);
  const policy = {
    aiDisabled: false,
    toggleAiDisabled(enabled: boolean) {
      policy.aiDisabled = enabled;
    },
  };
  let apiKey: string | null = null;
  let connectionMode: "system-proxy" | "custom-key" = "system-proxy";
  const settings: SoloAiSettingsPort = {
    get apiKey() {
      return apiKey;
    },
    get effectiveApiKey() {
      return apiKey;
    },
    get modelName() {
      return "gemini-3.5-flash-lite";
    },
    get connectionMode() {
      return connectionMode;
    },
    setKey: vi.fn(async (key: string) => {
      apiKey = key;
      connectionMode = "custom-key";
    }),
    clearKey: vi.fn(async () => {
      apiKey = null;
      connectionMode = "system-proxy";
    }),
  };
  const generation = {
    generate: vi.fn(async () => proposal("The bell tolls twice in the fog.")),
  };
  const ooc = {
    ask: vi.fn(async () => ({
      answer: "Saltmere sits at the mouth of the Greys.",
      classification: "established" as const,
      decisions: [],
    })),
  };
  const base = initialSession({
    vaultId: "vault-1",
    title: "Harbor Watch",
    premise: "Guard the quay.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Scout",
    },
    now: "2026-12-20T04:00:00.000Z",
    idGenerator: () => "session-1",
  });
  const withOpening = applyCompletedTurn(
    { ...base, worldTime: { version: 1, elapsedMinutes: 45, events: [] } },
    proposal("Salt wind rolls across the quay."),
    {
      turnId: "t1",
      inputId: "i1",
      playerAction: "",
      now: "2026-12-20T04:05:00.000Z",
    },
  );
  if (!withOpening.ok)
    throw new Error(withOpening.error.map((e) => e.message).join("; "));
  await repository.save(null, parseAdventureSession(withOpening.value));

  const storageMap = new Map<string, string>();
  const saveStore = new SoloAdventureSaveStore({
    storage: {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, value);
      },
      removeItem: (key: string) => {
        storageMap.delete(key);
      },
    },
    durableIndex: null,
    repository,
    isGuest: () => false,
  });
  saveStore.registerSoloVault("vault-1");

  function makeController(
    overrides: Partial<
      ConstructorParameters<typeof SoloAdventureSessionController>[0]
    > = {},
  ) {
    return new SoloAdventureSessionController({
      repository,
      authority,
      coordinator: new AdventureControlCoordinator(authority, () => null),
      generation,
      ooc,
      summary: {
        summarize: vi.fn(async (req: { throughSequence: number }) => ({
          text: "Notes",
          throughSequence: req.throughSequence,
        })),
      },
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      now: () => "2026-12-20T05:00:00.000Z",
      idGenerator: () => `id-${++seq}`,
      policy,
      settings,
      saveStore,
      isStorageAiEnabled: () => true,
      isOnline: () => true,
      bootstrapStorage: async () => {},
      getDefaultVaultId: () => "vault-1",
      ...overrides,
    });
  }

  return { makeController, policy, generation, ooc, repository };
}

describe("SoloAdventureSessionView", () => {
  it("supports Play, Ask GM without advancing time/turns, and exits cleanly to Continue", async () => {
    const { makeController } = await setup();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");

    render(SoloAdventureShell, {
      get status() {
        return controller.status;
      },
      get activeTitle() {
        return controller.activeTitle;
      },
      get capabilities() {
        return controller.capabilities;
      },
      onExitSession: () => controller.closeSession(),
      activeView: createRawSnippet(() => ({
        render: () => "<div data-testid='slot'></div>",
      })),
    });
    // Render the session view directly to verify interactive controls cleanly.
    const view = render(SoloAdventureSessionView, { controller });

    expect(
      screen.getByTestId("solo-session-location").textContent?.trim(),
    ).toBe("Stone Quay");
    expect(screen.getByTestId("solo-turn-count").textContent).toContain("1");
    expect(screen.getByTestId("solo-elapsed-time").textContent).toContain(
      "45m elapsed",
    );
    expect(screen.queryByTestId("oracle-sidebar-panel")).toBeNull();
    expect(screen.queryByTestId("adventure-workspace")).toBeNull();

    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;
    await fireEvent.input(input, { target: { value: "Approach the bell" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));

    await waitFor(() =>
      expect(screen.getAllByTestId("solo-turn")).toHaveLength(2),
    );
    expect(screen.getByTestId("solo-turn-count").textContent).toContain("2");

    await fireEvent.click(screen.getByTestId("solo-mode-ooc"));
    expect(screen.getByTestId("solo-ooc-hint")).toBeTruthy();
    await fireEvent.input(input, { target: { value: "Where is Saltmere?" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));

    await waitFor(() =>
      expect(screen.getByTestId("solo-ooc-exchange")).toBeTruthy(),
    );
    expect(screen.getByTestId("solo-turn-count").textContent).toContain("2");
    expect(screen.getByTestId("solo-elapsed-time").textContent).toContain(
      "45m elapsed",
    );

    await controller.closeSession();
    await waitFor(() =>
      expect(screen.getByTestId("solo-action-continue")).toBeTruthy(),
    );
    view.unmount();
    await controller.destroy();
  });

  it("renders inline recovery for AI disabled, credentials, rate limits, and concurrent lease takeover without dropping drafts", async () => {
    const { makeController, policy, generation } = await setup();
    const owner = makeController();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");
    render(SoloAdventureSessionView, { controller });

    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;

    // AI disabled recovery
    policy.aiDisabled = true;
    await fireEvent.input(input, { target: { value: "Raise the lantern" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("solo-recovery-enable-ai")).toBeTruthy(),
    );
    expect(generation.generate).not.toHaveBeenCalled();
    expect(input.value).toBe("Raise the lantern");
    await fireEvent.click(screen.getByTestId("solo-recovery-enable-ai"));
    expect(policy.aiDisabled).toBe(false);
    expect(input.value).toBe("Raise the lantern");

    // Rate limit (429) recovery
    generation.generate.mockRejectedValueOnce(new Error("429 rate limit"));
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));
    await waitFor(() =>
      expect(
        screen.getByTestId("solo-adventure-recovery").textContent,
      ).toContain("Rate limit reached"),
    );
    expect(input.value).toBe("Raise the lantern");
    await fireEvent.click(screen.getByTestId("solo-recovery-retry"));
    await waitFor(() =>
      expect(screen.getAllByTestId("solo-turn")).toHaveLength(2),
    );

    // Credentials recovery
    generation.generate.mockRejectedValueOnce(new Error("401 unauthorized"));
    await fireEvent.input(input, { target: { value: "Search the skiff" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("solo-recovery-api-key-input")).toBeTruthy(),
    );
    expect(input.value).toBe("Search the skiff");
    await fireEvent.input(screen.getByTestId("solo-recovery-api-key-input"), {
      target: { value: "sk-new-key" },
    });
    await fireEvent.click(screen.getByTestId("solo-recovery-save-key"));
    await waitFor(() =>
      expect(screen.queryByTestId("solo-adventure-recovery")).toBeNull(),
    );
    expect(input.value).toBe("Search the skiff");

    // Concurrent session takeover banner
    await controller.closeSession();
    await owner.openSession("vault-1", "session-1");
    await controller.openSession("vault-1", "session-1");
    await waitFor(() =>
      expect(screen.getByTestId("solo-concurrent-control")).toBeTruthy(),
    );
    expect(input.disabled).toBe(true);
    await owner.closeSession();
    await fireEvent.click(screen.getByTestId("solo-take-control"));
    await waitFor(() => expect(input.disabled).toBe(false));

    await owner.destroy();
    await controller.destroy();
  });

  it("renders AdventureRollPrompt and blocks Play while a roll is pending, allowing Ask GM", async () => {
    const { repository, makeController } = await setup();
    let session = initialSession({
      vaultId: "vault-1",
      title: "Bridge Crossing",
      premise: "Cross the flooded span.",
      playerCharacter: {
        kind: "provisional",
        name: "Kestrel",
        description: "Harbor scout",
      },
      idGenerator: () => "session-roll",
      now: "2026-12-20T05:00:00.000Z",
    });
    const opened = applyCompletedTurn(
      session,
      proposal("Rain hammers the stone bridge."),
      {
        turnId: "turn-0",
        inputId: "input-0",
        playerAction: "",
        now: "2026-12-20T05:00:00.000Z",
      },
    );
    if (!opened.ok) throw new Error("Failed to seed opening turn");
    session = parseAdventureSession({
      ...opened.value,
      pendingRoll: {
        id: "roll-1",
        inputId: "input-roll-1",
        playerAction: "Cross on the slick rope",
        uncertainty: "Will the slick rope hold?",
        stakes: "Slipping drops your lantern into the river.",
        sourceRecordIds: [],
        resolutionStatus: "awaiting-outcome",
        createdAt: "2026-12-20T05:00:00.000Z",
        dice: {
          expression: "1d20",
          bands: [
            { id: "band-1", minimum: 10, maximum: 20, label: "Hold fast" },
          ],
        },
      },
    });
    await repository.save(null, session);

    const controller = makeController();
    await controller.openSession("vault-1", "session-roll");
    render(SoloAdventureSessionView, { controller });

    expect(screen.getByText("A roll matters")).toBeTruthy();
    expect(screen.getByText("Will the slick rope hold?")).toBeTruthy();
    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;
    expect(input.disabled).toBe(true);

    await fireEvent.click(screen.getByTestId("solo-mode-ooc"));
    await waitFor(() => expect(input.disabled).toBe(false));

    await controller.destroy();
  });

  it("disables composer input during controller.reloading and paginates long transcripts with indexed OOC exchanges", async () => {
    const { repository, makeController } = await setup();
    let session = initialSession({
      vaultId: "vault-1",
      title: "Long Chronicle",
      premise: "Survive sixty-five nights.",
      playerCharacter: {
        kind: "provisional",
        name: "Kestrel",
        description: "Harbor scout",
      },
      idGenerator: () => "session-long",
      now: "2026-12-20T05:00:00.000Z",
    });
    for (let i = 1; i <= 65; i++) {
      const next = applyCompletedTurn(session, proposal(`Scene beat ${i}`), {
        turnId: `turn-${i}`,
        inputId: `input-${i}`,
        playerAction: `Action ${i}`,
        now: "2026-12-20T05:00:00.000Z",
      });
      if (!next.ok) throw new Error(`Failed to seed turn ${i}`);
      session = next.value;
    }
    session = parseAdventureSession({
      ...session,
      oocExchanges: [
        {
          id: "ooc-early",
          kind: "ooc",
          afterTurnCount: 5,
          question: "Early question?",
          answer: "Early answer.",
          classification: "established",
          status: "answered",
          createdAt: "2026-12-20T05:00:00.000Z",
          updatedAt: "2026-12-20T05:00:00.000Z",
        },
        {
          id: "ooc-late",
          kind: "ooc",
          afterTurnCount: 65,
          question: "Late question?",
          answer: "Late answer.",
          classification: "established",
          status: "answered",
          createdAt: "2026-12-20T05:01:00.000Z",
          updatedAt: "2026-12-20T05:01:00.000Z",
        },
      ],
    });
    await repository.save(null, session);

    const controller = makeController();
    await controller.openSession("vault-1", "session-long");
    render(SoloAdventureSessionView, { controller });

    expect(screen.getAllByTestId("solo-turn")).toHaveLength(40);
    expect(screen.getByText("Late question?")).toBeTruthy();
    expect(screen.queryByText("Early question?")).toBeNull();
    const showEarlier = screen.getByTestId("solo-show-earlier-turns");
    expect(showEarlier.textContent).toContain("25 hidden");

    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;
    controller.reloading = true;
    await waitFor(() => expect(input.disabled).toBe(true));
    controller.reloading = false;
    await waitFor(() => expect(input.disabled).toBe(false));

    await fireEvent.click(showEarlier);
    await waitFor(() =>
      expect(screen.getAllByTestId("solo-turn")).toHaveLength(65),
    );
    expect(screen.getByText("Early question?")).toBeTruthy();

    await controller.destroy();
  });

  it("requires explicit resume to resolve a persisted recorded roll on open", async () => {
    const { repository, makeController, generation } = await setup();
    let session = initialSession({
      vaultId: "vault-1",
      title: "Sea Wall Climb",
      premise: "Scale the cliff.",
      playerCharacter: {
        kind: "provisional",
        name: "Kestrel",
        description: "Harbor scout",
      },
      idGenerator: () => "session-recorded-roll",
      now: "2026-12-20T05:00:00.000Z",
    });
    const opened = applyCompletedTurn(
      session,
      proposal("Surf crashes below the wet ledge."),
      {
        turnId: "turn-0",
        inputId: "input-0",
        playerAction: "",
        now: "2026-12-20T05:00:00.000Z",
      },
    );
    if (!opened.ok) throw new Error("Failed to seed opening turn");
    session = parseAdventureSession({
      ...opened.value,
      pendingRoll: {
        id: "roll-resume-1",
        inputId: "input-roll-resume-1",
        playerAction: "Climb the wet ledge",
        uncertainty: "Will your grip hold?",
        stakes: "A bruised fall into the cove.",
        sourceRecordIds: [],
        resolutionStatus: "ready-to-resolve",
        createdAt: "2026-12-20T05:00:00.000Z",
        suppliedOutcome: { kind: "numeric", value: 14 },
      },
    });
    await repository.save(null, session);

    const controller = makeController();
    await controller.openSession("vault-1", "session-recorded-roll");
    render(SoloAdventureSessionView, { controller });

    expect(generation.generate).not.toHaveBeenCalled();
    const resumeButton = screen.getByTestId("adventure-roll-resume-resolution");
    expect(resumeButton.textContent?.trim()).toBe("Resume resolution");

    await fireEvent.click(resumeButton);
    await waitFor(() =>
      expect(screen.getAllByTestId("solo-turn")).toHaveLength(2),
    );
    expect(generation.generate).toHaveBeenCalledOnce();
    expect(controller.session?.pendingRoll).toBeNull();

    await controller.destroy();
  });

  it("auto-resolves a live 1-click digital roll without flashing Resume resolution", async () => {
    const { repository, makeController, generation } = await setup();
    let session = initialSession({
      vaultId: "vault-1",
      title: "Live Roll",
      premise: "Cross the ridge.",
      playerCharacter: {
        kind: "provisional",
        name: "Kestrel",
        description: "Harbor scout",
      },
      idGenerator: () => "session-live-roll",
      now: "2026-12-20T05:00:00.000Z",
    });
    const opened = applyCompletedTurn(
      session,
      proposal("Wind sweeps the ridge."),
      {
        turnId: "turn-0",
        inputId: "input-0",
        playerAction: "",
        now: "2026-12-20T05:00:00.000Z",
      },
    );
    if (!opened.ok) throw new Error("Failed to seed opening turn");
    session = parseAdventureSession({
      ...opened.value,
      pendingRoll: {
        id: "roll-live-1",
        inputId: "input-roll-live-1",
        playerAction: "Leap the chasm",
        uncertainty: "Do you clear the gap?",
        stakes: "A hard fall onto the rocks.",
        sourceRecordIds: [],
        resolutionStatus: "awaiting-outcome",
        createdAt: "2026-12-20T05:00:00.000Z",
        dice: {
          expression: "1d20",
          bands: [
            { id: "b-fail", maximum: 9, label: "Slip" },
            { id: "b-ok", minimum: 10, label: "Clear it" },
          ],
        },
      },
    });
    await repository.save(null, session);

    let releaseResolve!: (value: AdventureTurnProposal) => void;
    let resolveStarted!: () => void;
    const resolveCalled = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });
    generation.generate.mockImplementationOnce(
      () =>
        new Promise<AdventureTurnProposal>((resolve) => {
          resolveStarted();
          releaseResolve = resolve;
        }),
    );

    const controller = makeController();
    await controller.openSession("vault-1", "session-live-roll");
    render(SoloAdventureSessionView, { controller });

    const rollButton = screen.getByRole("button", { name: "Roll 1d20" });
    expect(rollButton.className).toContain("bg-theme-primary");
    await fireEvent.click(rollButton);
    await resolveCalled;

    // During live resolution, manual "Resume resolution" must never flash.
    expect(screen.queryByTestId("adventure-roll-resume-resolution")).toBeNull();
    expect(
      screen.getByText("Result recorded. Oracle is resolving it."),
    ).toBeTruthy();

    releaseResolve(proposal("You land cleanly on the far ledge."));
    await waitFor(() =>
      expect(screen.getAllByTestId("solo-turn")).toHaveLength(2),
    );
    expect(controller.session?.pendingRoll).toBeNull();

    await controller.destroy();
  });

  it("disables OOC retry while a roll mutation is pending and shows closeError notice after cleanup failure on exit", async () => {
    const { repository, makeController } = await setup();
    let session = initialSession({
      vaultId: "vault-1",
      title: "Harbor Gate",
      premise: "Pass the harbor gate.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Scout",
      },
      idGenerator: () => "session-ooc-retry",
      now: "2026-12-20T05:00:00.000Z",
    });
    const opened = applyCompletedTurn(
      session,
      proposal("Rain hits the pier."),
      {
        turnId: "turn-ooc-0",
        inputId: "input-ooc-0",
        playerAction: "",
        now: "2026-12-20T05:00:00.000Z",
      },
    );
    if (!opened.ok) throw new Error("Failed to seed opening turn");
    session = parseAdventureSession({
      ...opened.value,
      oocExchanges: [
        {
          id: "ooc-retry-1",
          kind: "ooc",
          afterTurnCount: 1,
          question: "Is the tide rising?",
          status: "failed",
          errorMessage: "temporary error",
          createdAt: "2026-12-20T05:01:00.000Z",
          updatedAt: "2026-12-20T05:01:00.000Z",
        },
      ],
    });
    await repository.save(null, session);

    const controller = makeController();
    await controller.openSession("vault-1", "session-ooc-retry");
    const view = render(SoloAdventureSessionView, { controller });

    const retryBtn = screen.getByTestId("solo-ooc-retry") as HTMLButtonElement;
    expect(retryBtn.disabled).toBe(false);
    controller.manager.rollMutationPending = true;
    await waitFor(() => expect(retryBtn.disabled).toBe(true));
    controller.manager.rollMutationPending = false;
    await waitFor(() => expect(retryBtn.disabled).toBe(false));
    view.unmount();

    const shell = render(SoloAdventureShell, {
      get status() {
        return controller.status;
      },
      get noticeMessage() {
        return controller.closeError;
      },
      get capabilities() {
        return controller.capabilities;
      },
      onExitSession: () => controller.closeSession(),
      activeView: createRawSnippet(() => ({
        render: () => "<div data-testid='active-stub'></div>",
      })),
    });
    vi.spyOn(controller.manager, "close").mockImplementationOnce(async () => {
      throw new Error("lease release failed");
    });
    await fireEvent.click(screen.getByTestId("solo-exit-to-library"));
    await waitFor(() =>
      expect(screen.getByTestId("solo-library-notice").textContent).toContain(
        "progress is saved",
      ),
    );
    expect(controller.status).toBe("ready");
    shell.unmount();

    await controller.destroy();
  });

  it("displays an unsaved-progress indicator on storage write failure and renders library metadata/backup controls (#6104)", async () => {
    const { makeController, repository } = await setup();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");
    render(SoloAdventureSessionView, { controller });

    const origSave = repository.save.bind(repository);
    const saveSpy = vi.spyOn(repository, "save").mockResolvedValueOnce({
      ok: false,
      error: new DOMException("Storage full", "QuotaExceededError"),
    });
    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;
    await fireEvent.input(input, { target: { value: "Check the quay gate" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));

    await waitFor(() =>
      expect(screen.getByTestId("solo-unsaved-indicator")).toBeTruthy(),
    );
    expect(input.value).toBe("Check the quay gate");
    saveSpy.mockImplementation(origSave);
    await fireEvent.click(screen.getByTestId("solo-recovery-retry"));
    await waitFor(() =>
      expect(screen.queryByTestId("solo-unsaved-indicator")).toBeNull(),
    );
    await controller.destroy();

    const onResume = vi.fn();
    const onExportBackup = vi.fn().mockResolvedValue(undefined);
    const onDismissMissingSave = vi.fn();
    const onRetryLibrary = vi.fn();
    render(SoloAdventureLibraryPanel, {
      items: [
        {
          vaultId: "vault-1",
          isLastPlayed: true,
          entry: {
            id: "session-1",
            title: "Harbor Watch",
            status: "active",
            updatedAt: new Date().toISOString(),
            loadCondition: "normal",
            lastLocation: "Stone Quay",
          },
        },
      ],
      missingSave: { vaultId: "vault-old", sessionId: "gone" },
      onResume,
      onExportBackup,
      onDismissMissingSave,
      onRetryLibrary,
    });

    expect(screen.getByTestId("solo-device-storage-notice")).toBeTruthy();
    expect(screen.getByTestId("solo-missing-save-notice")).toBeTruthy();
    expect(
      screen.getByTestId("solo-saved-adventures-list").textContent,
    ).toContain("Stone Quay");
    await fireEvent.click(screen.getByTestId("solo-backup-session-1"));
    expect(onExportBackup).toHaveBeenCalledWith("vault-1", "session-1");
    await fireEvent.click(screen.getByTestId("solo-resume-session-1"));
    expect(onResume).toHaveBeenCalledWith("vault-1", "session-1");
  });

  it("omits the duplicate Resume button on the last-played save when Continue is shown", () => {
    render(SoloAdventureLibraryPanel, {
      hasContinueCard: true,
      items: [
        {
          vaultId: "vault-1",
          isLastPlayed: true,
          entry: {
            id: "session-current",
            title: "The Last Grind",
            status: "active",
            updatedAt: new Date().toISOString(),
            loadCondition: "normal",
            lastLocation: "The Ferry Landing",
          },
        },
        {
          vaultId: "vault-2",
          isLastPlayed: false,
          entry: {
            id: "session-other",
            title: "Older Run",
            status: "active",
            updatedAt: new Date().toISOString(),
            loadCondition: "normal",
          },
        },
      ],
      onResume: vi.fn(),
      onExportBackup: vi.fn().mockResolvedValue(undefined),
      onDismissMissingSave: vi.fn(),
      onRetryLibrary: vi.fn(),
    });

    expect(screen.queryByTestId("solo-resume-session-current")).toBeNull();
    expect(screen.getByTestId("solo-backup-session-current")).toBeTruthy();
    expect(
      screen.getByTestId("solo-saved-adventures-list").textContent,
    ).toContain("Current");
    expect(screen.getByTestId("solo-resume-session-other")).toBeTruthy();
  });

  it("does not label an unreadable last-played save Current when Continue falls back", () => {
    render(SoloAdventureLibraryPanel, {
      hasContinueCard: true,
      items: [
        {
          vaultId: "vault-1",
          isLastPlayed: true,
          entry: {
            id: "session-unreadable",
            title: "Unreadable Run",
            status: "active",
            updatedAt: new Date().toISOString(),
            loadCondition: "unreadable",
          },
        },
        {
          vaultId: "vault-2",
          isLastPlayed: false,
          entry: {
            id: "session-fallback",
            title: "Readable Run",
            status: "active",
            updatedAt: new Date().toISOString(),
            loadCondition: "normal",
          },
        },
      ],
      onResume: vi.fn(),
      onExportBackup: vi.fn().mockResolvedValue(undefined),
      onDismissMissingSave: vi.fn(),
      onRetryLibrary: vi.fn(),
    });

    const list = screen.getByTestId("solo-saved-adventures-list");
    expect(list.textContent).not.toContain("Current");
    expect(list.textContent).toContain("This save could not be read");
    expect(screen.getByTestId("solo-resume-session-fallback")).toBeTruthy();
  });

  it("paginates rendered saved adventure rows and invokes onLoadMore after revealing local items", async () => {
    const items = Array.from({ length: 45 }, (_, idx) => ({
      vaultId: `solo-${idx + 1}`,
      isLastPlayed: idx === 0,
      entry: {
        id: `sess-${idx + 1}`,
        title: `Run ${idx + 1}`,
        status: "active" as const,
        updatedAt: new Date().toISOString(),
        loadCondition: "normal" as const,
      },
    }));
    const onLoadMore = vi.fn();
    render(SoloAdventureLibraryPanel, {
      items,
      hasMore: true,
      onResume: vi.fn(),
      onExportBackup: vi.fn().mockResolvedValue(undefined),
      onDismissMissingSave: vi.fn(),
      onRetryLibrary: vi.fn(),
      onLoadMore,
    });

    const list = screen.getByTestId("solo-saved-adventures-list");
    expect(list.querySelectorAll("li")).toHaveLength(20);
    const loadMore = screen.getByTestId("solo-load-more-adventures");
    await fireEvent.click(loadMore);
    await waitFor(() => expect(list.querySelectorAll("li")).toHaveLength(40));
    expect(onLoadMore).not.toHaveBeenCalled();

    await fireEvent.click(loadMore);
    await waitFor(() => expect(list.querySelectorAll("li")).toHaveLength(45));
    expect(onLoadMore).not.toHaveBeenCalled();

    await fireEvent.click(loadMore);
    expect(onLoadMore).toHaveBeenCalledOnce();
  });

  it("prompts for confirmation before discarding an unsaved turn on exit and renders loadMoreError retry UI", async () => {
    const { makeController, repository } = await setup();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");
    const view = render(SoloAdventureSessionView, { controller });

    vi.spyOn(repository, "save").mockResolvedValueOnce({
      ok: false,
      error: new DOMException("Storage full", "QuotaExceededError"),
    });
    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;
    await fireEvent.input(input, { target: { value: "Lift the grate" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("solo-unsaved-indicator")).toBeTruthy(),
    );

    await controller.closeSession();
    await waitFor(() =>
      expect(screen.getByTestId("solo-unsaved-exit-confirm")).toBeTruthy(),
    );
    await fireEvent.click(screen.getByTestId("solo-unsaved-exit-cancel"));
    await waitFor(() =>
      expect(screen.queryByTestId("solo-unsaved-exit-confirm")).toBeNull(),
    );
    expect(controller.session).not.toBeNull();

    await controller.closeSession();
    await waitFor(() =>
      expect(screen.getByTestId("solo-unsaved-exit-confirm")).toBeTruthy(),
    );
    await fireEvent.click(screen.getByTestId("solo-unsaved-exit-discard"));
    await waitFor(() => expect(controller.session).toBeNull());
    view.unmount();
    await controller.destroy();

    const onLoadMore = vi.fn();
    render(SoloAdventureLibraryPanel, {
      items: [
        {
          vaultId: "vault-1",
          isLastPlayed: true,
          entry: {
            id: "session-1",
            title: "Harbor Watch",
            status: "active",
            updatedAt: new Date().toISOString(),
            loadCondition: "normal",
          },
        },
      ],
      hasMore: true,
      loadMoreError: "Unable to load more saved adventures right now.",
      onResume: vi.fn(),
      onExportBackup: vi.fn().mockResolvedValue(undefined),
      onDismissMissingSave: vi.fn(),
      onRetryLibrary: vi.fn(),
      onLoadMore,
    });

    expect(screen.getByTestId("solo-load-more-error").textContent).toContain(
      "Unable to load more",
    );
    const retryBtn = screen.getByTestId("solo-load-more-adventures");
    expect(retryBtn.textContent?.trim()).toBe("Try again");
    await fireEvent.click(retryBtn);
    expect(onLoadMore).toHaveBeenCalledOnce();
  });

  it("keeps hidden aliases, motives, future places, diagnostics, and raw errors out of DOM and metadata (#6105)", async () => {
    const { makeController, repository } = await setup();
    const loaded = await repository.load("vault-1", "session-1");
    if (loaded.condition !== "normal") throw new Error("missing seed");
    const seeded = parseAdventureSession({
      ...loaded.session,
      hiddenState: {
        ...loaded.session.hiddenState,
        secrets: [
          {
            id: "sec-1",
            text: "Secret villain alias: Red Ledger",
            status: "hidden",
          },
          {
            id: "sec-2",
            text: "Hidden motive: poison the harbor master",
            status: "hidden",
          },
        ],
        gmThreads: [
          {
            id: "gm-1",
            text: "Future site: Clockwork Sanctum",
            status: "hidden",
          },
        ],
      },
      people: [
        {
          id: "person-1",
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
      worldTime: {
        version: 1,
        elapsedMinutes: 45,
        events: [
          {
            id: "evt-1",
            turnId: loaded.session.turns[0]!.id,
            atMinute: 45,
            threadId: "gm-1",
            text: "Private timeline event at Clockwork Sanctum.",
          },
        ],
      },
      turns: [
        ...loaded.session.turns.map((turn) => ({
          ...turn,
          dropped: ["diag-dropped-token"],
        })),
        {
          ...loaded.session.turns[0]!,
          id: "turn-leaked-narration",
          sequence: 2,
          playerAction: "Check the ledger",
          narration: "Hidden motive: poison the harbor master",
        },
      ],
      oocExchanges: [
        {
          id: "ooc-err",
          kind: "ooc",
          question: "Who is behind it?",
          status: "failed",
          errorMessage: "RAW_OOC_ERROR_TOKEN",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:10:00.000Z",
          updatedAt: "2026-12-20T05:10:00.000Z",
          retrievalFailure: {
            purpose: "ooc",
            search: "failed",
            failure: "lookup",
            candidates: [],
            selected: ["RETRIEVAL_FAIL_TOKEN"],
            selectedSources: [],
            candidateCount: 0,
          },
        },
      ],
    });
    const saved = await repository.save(loaded.session.revision, seeded);
    expect(saved.ok).toBe(true);

    const controller = makeController();
    expect(await controller.openSession("vault-1", "session-1")).toBe(true);
    const { container } = render(SoloAdventureSessionView, { controller });

    const attrValues = [...container.querySelectorAll("*")]
      .flatMap((el) =>
        ["alt", "title", "aria-label", "href"]
          .map((attr) => el.getAttribute(attr))
          .filter(Boolean),
      )
      .join(" ");
    const combined = `${container.innerHTML}\n${container.textContent ?? ""}\n${attrValues}\n${controller.playerView?.pageTitle ?? ""}`;

    for (const forbidden of [
      "Red Ledger",
      "poison the harbor master",
      "Clockwork Sanctum",
      "Private timeline event",
      "diag-dropped-token",
      "RAW_OOC_ERROR_TOKEN",
      "DIAG_TOKEN",
      "RETRIEVAL_FAIL_TOKEN",
    ]) {
      expect(combined).not.toContain(forbidden);
    }
    expect(container.textContent).toContain("45m elapsed");
    expect(container.textContent).toContain(
      "Couldn't answer that question right now.",
    );
    expect(container.textContent).toContain(
      "Some details from this scene are hidden.",
    );
    await controller.destroy();
  });

  it("keeps the submitted player action bubble visible during streaming preview and omits it when blank", async () => {
    const { makeController } = await setup();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");
    render(SoloAdventureSessionView, { controller });

    controller.manager.draft = "Climb the lighthouse steps";
    controller.manager.phase = "generating";
    controller.manager.streamedNarration =
      "Salt spray clings to the iron rail.";
    await waitFor(() =>
      expect(screen.getByTestId("solo-stream-preview")).toBeTruthy(),
    );
    let preview = screen.getByTestId("solo-stream-preview");
    expect(preview.textContent).toContain("You");
    expect(preview.textContent).toContain("Climb the lighthouse steps");
    expect(preview.textContent).toContain(
      "Salt spray clings to the iron rail.",
    );

    controller.manager.session = parseAdventureSession({
      ...controller.manager.session!,
      pendingRoll: {
        id: "roll-stream-1",
        inputId: "in-roll-stream-1",
        playerAction: "Leap the broken span",
        uncertainty: "Will you clear the gap?",
        stakes: "Plunge into the surf.",
        sourceRecordIds: [],
        resolutionStatus: "ready-to-resolve",
        createdAt: "2026-12-20T05:00:00.000Z",
        suppliedOutcome: { kind: "numeric", value: 15 },
      },
    });
    await waitFor(() =>
      expect(screen.getByTestId("solo-stream-preview").textContent).toContain(
        "Leap the broken span",
      ),
    );

    controller.manager.session = parseAdventureSession({
      ...controller.manager.session!,
      pendingRoll: null,
    });
    controller.manager.draft = "   ";
    await waitFor(() => {
      preview = screen.getByTestId("solo-stream-preview");
      expect(preview.textContent).not.toContain("You");
    });

    await controller.destroy();
  });

  it("renders latestTurnActions only on the latest turn, preserves scroll anchor on Show earlier turns, and gates unvisited places", async () => {
    const { makeController, repository } = await setup();
    let session = initialSession({
      vaultId: "vault-1",
      title: "Harbor Chronicle",
      premise: "Survive sixty-five nights.",
      playerCharacter: {
        kind: "provisional",
        name: "Kestrel",
        description: "Harbor scout",
      },
      idGenerator: () => "session-anchor",
      now: "2026-12-20T05:00:00.000Z",
    });
    for (let i = 1; i <= 65; i++) {
      const next = applyCompletedTurn(
        session,
        {
          ...proposal(`Scene beat ${i}`),
          visiblePatch: {
            ...proposal("").visiblePatch,
            location:
              i === 65
                ? { text: "Secret Vault", source: "provisional" }
                : { text: "Stone Quay", source: "provisional" },
          },
        },
        {
          turnId: `turn-a-${i}`,
          inputId: `input-a-${i}`,
          playerAction: `Action ${i}`,
          now: "2026-12-20T05:00:00.000Z",
        },
      );
      if (!next.ok) throw new Error(`Failed to seed turn ${i}`);
      session = next.value;
    }
    session = parseAdventureSession({
      ...session,
      places: [
        { id: "place-quay", name: "Stone Quay" },
        { id: "place-secret", name: "Secret Vault" },
      ],
      currentPlaceId: "place-quay",
      visibleState: {
        ...session.visibleState,
        location: { id: "loc-quay", text: "Stone Quay", source: "provisional" },
      },
      oocExchanges: [
        {
          id: "ooc-slot0",
          kind: "ooc",
          afterTurnCount: 0,
          question: "Slot zero question?",
          answer: "Slot zero answer.",
          classification: "established",
          status: "answered",
          createdAt: "2026-12-20T05:00:00.000Z",
          updatedAt: "2026-12-20T05:00:00.000Z",
        },
      ],
    });
    await repository.save(null, session);

    const controller = makeController();
    await controller.openSession("vault-1", "session-anchor");
    const latestTurnActions = createRawSnippet<[any]>((turn) => ({
      render: () =>
        `<div data-testid="solo-latest-actions">Latest:${turn().sequence}</div>`,
    }));
    render(SoloAdventureSessionView, {
      controller,
      latestTurnActions,
    });

    // Latest turn action slot appears only once for the 65th turn (sequence 64).
    const actionSlots = screen.getAllByTestId("solo-latest-actions");
    expect(actionSlots).toHaveLength(1);
    expect(actionSlots[0]?.textContent).toBe("Latest:64");

    // Unvisited future place transition is blocked by allowedPlaceNames.
    expect(screen.queryByTestId("solo-scene-transition")).toBeNull();
    expect(screen.queryByText("Secret Vault")).toBeNull();

    // Slot-0 OOC exchange stays hidden until older turns are expanded.
    expect(screen.queryByText("Slot zero question?")).toBeNull();

    const viewport = screen.getByTestId("solo-session-transcript");
    let scrollTop = 120;
    Object.defineProperty(viewport, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    Object.defineProperty(viewport, "scrollHeight", {
      configurable: true,
      get: () => (screen.queryByText("Scene beat 1") ? 1600 : 900),
    });

    await fireEvent.click(screen.getByTestId("solo-show-earlier-turns"));
    await waitFor(() =>
      expect(screen.getAllByTestId("solo-turn")).toHaveLength(65),
    );
    expect(screen.getByText("Slot zero question?")).toBeTruthy();
    expect(scrollTop).toBe(820);

    await controller.destroy();
  });

  it("renders AdventureClockReadout and AdventureHorizonBadge in SoloAdventureSessionStatusBar for pinned Horizon clock packages", async () => {
    const compiled = compileAdventureJsonV1Sync({
      title: "Clockwork Pier",
      summary: "Stop the tide gate.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Cold surf crashes against the iron pier.",
        "",
        "## Primary Objective & Pressure",
        "Stop the tide gate.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Events |",
        "| Steps | 3 |",
        "| Trigger | a lock gate snaps |",
        "| Climax at | SECRET_UNDERPIER_CLIMAX |",
        "",
        "## Key Locations",
        "- **Iron Pier**: Salt-crusted pilings.",
        "- **[Horizon — Act 2] Underpier Lock**: Flooded lock.",
        "  - **Hook:** Chains rattle underwater.",
        "  - **Stakes:** Secret underpier stakes.",
      ].join("\n"),
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const { makeController, repository } = await setup();

    const base = initialSession({
      vaultId: "vault-1",
      title: "Clockwork Pier",
      premise: "Stop the tide gate.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Courier",
      },
      sourcePackage: {
        formatVersion: "adventure-json/v1",
        packageId: compiled.package.id,
        version: compiled.package.version,
        hash: "a".repeat(64),
      },
      sourcePackageDoc: compiled.package,
      now: "2026-12-20T05:00:00.000Z",
      idGenerator: () => "session-clock",
    });
    let clockId = 0;
    const turnResult = applyCompletedTurn(
      base,
      {
        kind: "complete",
        narration: "Spray stings your cheeks.",
        visiblePatch: {
          location: { text: "Iron Pier", source: "provisional" },
          situation: { text: "Tide rises.", source: "provisional" },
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
          "Check the chain",
          "Climb the piling",
          "Signal the tower",
        ],
        clockAdvance: {
          steps: 1,
          cause: "SECRET_GM_CAUSE_HIDDEN",
        },
      },
      {
        turnId: "t1",
        inputId: "in-1",
        playerAction: "Inspect the pier",
        now: "2026-12-20T05:05:00.000Z",
      },
      "2026-12-20T05:05:00.000Z",
      () => `id-clock-${++clockId}`,
    );
    if (!turnResult.ok) {
      throw new Error(JSON.stringify(turnResult));
    }
    const session = parseAdventureSession({
      ...turnResult.value,
      worldTime: { version: 1, elapsedMinutes: 30, events: [] },
    });
    await repository.save(null, session);

    const controller = makeController({
      packages: {
        verifyPin: async () => ({ status: "available" }),
        load: async () => compiled.package,
        peek: () => compiled.package,
      },
    });
    expect(await controller.openSession("vault-1", "session-clock")).toBe(true);

    const view = render(SoloAdventureSessionView, { controller });

    expect(screen.queryByTestId("solo-elapsed-time")).toBeNull();
    const meters = screen.getAllByRole("meter", { name: "Event clock" });
    expect(meters.length).toBeGreaterThanOrEqual(1);
    expect(meters[0]?.getAttribute("aria-valuenow")).toBe("1");
    expect(meters[0]?.getAttribute("aria-valuemax")).toBe("3");
    expect(
      screen.getAllByTestId("adventure-horizon-badge")[0]?.textContent,
    ).toContain("Act I prepped");
    expect(view.container.textContent).not.toContain("SECRET_GM_CAUSE_HIDDEN");
    expect(view.container.textContent).not.toContain("SECRET_UNDERPIER_CLIMAX");

    view.unmount();
    await controller.destroy();
  });

  it("lets the player edit their own counters but never lists one that names a secret", async () => {
    const { makeController, repository } = await setup();
    const loaded = await repository.load("vault-1", "session-1");
    if (loaded.condition !== "normal") throw new Error("missing session");
    const stamp = "2026-12-20T05:00:00.000Z";
    await repository.save(loaded.session.revision, {
      ...loaded.session,
      hiddenState: {
        ...loaded.session.hiddenState,
        secrets: [{ id: "s1", text: "Crimson Mask", status: "hidden" }],
      },
      resourceCounters: [
        {
          id: "ammo",
          label: "Ammo",
          value: 3,
          createdAt: stamp,
          updatedAt: stamp,
        },
        {
          id: "leak",
          label: "Crimson Mask",
          value: 1,
          createdAt: stamp,
          updatedAt: stamp,
        },
      ],
    } as never);
    const controller = makeController();
    expect(await controller.openSession("vault-1", "session-1")).toBe(true);
    render(SoloAdventureSessionView, { props: { controller } });

    await fireEvent.click(screen.getByTestId("solo-journal-trigger"));
    await fireEvent.click(screen.getByTestId("solo-journal-tab-character"));
    expect(screen.getAllByText("Ammo")).toHaveLength(1);
    expect(document.body.innerHTML).not.toContain("Crimson Mask");
    await fireEvent.click(
      screen.getByRole("button", { name: "Increase Ammo" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("counter-value-ammo").textContent).toBe("4"),
    );
  });

  it("turns illustrations on and off from the options menu", async () => {
    const { makeController } = await setup();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");
    render(SoloAdventureSessionView, { props: { controller } });
    await fireEvent.click(screen.getByTestId("solo-secondary-menu-trigger"));
    const item = screen.getByRole("menuitemcheckbox", {
      name: "Show illustrations",
    });
    expect(item.getAttribute("aria-checked")).toBe("true");
    await fireEvent.click(item);
    expect(item.getAttribute("aria-checked")).toBe("false");
    expect(artworkPreferences.enabled).toBe(false);
    await fireEvent.click(item);
    expect(artworkPreferences.enabled).toBe(true);
  });

  it("offers no illustration setting while the feature is off", async () => {
    vi.spyOn(featureFlags, "isEnabled").mockReturnValue(false);
    const { makeController } = await setup();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");
    render(SoloAdventureSessionView, { props: { controller } });
    await fireEvent.click(screen.getByTestId("solo-secondary-menu-trigger"));
    expect(screen.queryByTestId("solo-menu-illustrations")).toBeNull();
    vi.restoreAllMocks();
  });
});
