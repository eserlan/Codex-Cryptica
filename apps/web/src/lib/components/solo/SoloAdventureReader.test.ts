/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyCompletedTurn,
  parseAdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import SoloAdventureSessionView from "./SoloAdventureSessionView.svelte";
import { tick } from "svelte";
import SoloAdventureSuggestions from "./SoloAdventureSuggestions.svelte";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import {
  SOLO_SAVE_INDEX_KEY,
  SoloAdventureSaveStore,
} from "./solo-adventure-saves.js";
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

function makeProposal(
  narration: string,
  location?: string,
  suggestions = [
    "Examine the brass lamp",
    "Hail the night watchman",
    "Slip down the alley",
  ],
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      ...(location
        ? { location: { text: location, source: "provisional" } }
        : {}),
      situation: { text: "Mist drifts off the bay.", source: "provisional" },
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
    suggestedActions: suggestions,
  };
}

async function setupReader() {
  const root = createMemoryDirectory();
  const db = createMemoryDb();
  let seq = 0;
  let tick = 5_000;
  const clock = { now: () => (tick += 10) };
  const ids = { uuid: () => `r-${++seq}` };
  const repository = new AdventureSessionRepository(async () => root, {
    clock,
    idGenerator: ids,
  });
  const authority = new AdventureControlAuthority(db as never, clock, ids);
  const policy = { aiDisabled: false, toggleAiDisabled() {} };
  const settings: SoloAiSettingsPort = {
    apiKey: null,
    effectiveApiKey: null,
    modelName: "gemini-3.5-flash-lite",
    connectionMode: "system-proxy",
    setKey: vi.fn(async () => {}),
    clearKey: vi.fn(async () => {}),
  };

  const base = initialSession({
    vaultId: "vault-reader",
    title: "Harbor Echoes",
    premise: "Follow the watch bell.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Harbor scout",
    },
    now: "2026-12-20T05:00:00.000Z",
    idGenerator: () => "sess-reader",
  });
  const t0 = applyCompletedTurn(
    { ...base, worldTime: { version: 1, elapsedMinutes: 30, events: [] } },
    makeProposal(
      'Rain drums on Stone Quay.\n\nWatchman: "Gate closes at midnight."',
      "Stone Quay",
    ),
    {
      turnId: "turn-0",
      inputId: "in-0",
      playerAction: "",
      now: "2026-12-20T05:05:00.000Z",
    },
    "2026-12-20T05:05:00.000Z",
    () => `id-${++seq}`,
  );
  if (!t0.ok) throw new Error("turn 0 failed");
  const t1 = applyCompletedTurn(
    t0.value,
    makeProposal("The old arch opens onto Lantern Lane.", "Lantern Lane"),
    {
      turnId: "turn-1",
      inputId: "in-1",
      playerAction: "Walk north along the pier",
      now: "2026-12-20T05:10:00.000Z",
    },
    "2026-12-20T05:10:00.000Z",
    () => `id-${++seq}`,
  );
  if (!t1.ok) throw new Error("turn 1 failed");
  await repository.save(null, parseAdventureSession(t1.value));

  const generation = {
    generate: vi.fn(async () =>
      makeProposal(
        "A brass key glints beneath the wet cobbles.",
        "Lantern Lane",
      ),
    ),
  };
  const ooc = {
    ask: vi.fn(async () => ({
      answer: "The lantern oil burns clear and blue.",
      classification: "established" as const,
      decisions: [],
    })),
  };
  const storageMap = new Map<string, string>([
    [
      SOLO_SAVE_INDEX_KEY,
      JSON.stringify({
        version: 1,
        vaultIds: ["vault-reader"],
        lastPlayed: null,
        pendingVault: null,
      }),
    ],
  ]);
  const saveStore = new SoloAdventureSaveStore({
    storage: {
      getItem: (key) => storageMap.get(key) ?? null,
      setItem: (key, value) => {
        storageMap.set(key, value);
      },
      removeItem: (key) => {
        storageMap.delete(key);
      },
    },
    durableIndex: null,
    repository,
    isGuest: () => false,
    hasVault: async (vaultId) => vaultId === "vault-reader",
  });
  const controller = new SoloAdventureSessionController({
    repository,
    authority,
    saveStore,
    coordinator: new AdventureControlCoordinator(authority, () => null),
    generation,
    ooc,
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
    isStorageAiEnabled: () => true,
    isOnline: () => true,
    requireApiKey: () => false,
    bootstrapStorage: async () => {},
    isGuest: () => false,
    now: () => new Date(clock.now()).toISOString(),
    idGenerator: () => ids.uuid(),
  });
  expect(await controller.openSession("vault-reader", "sess-reader")).toBe(
    true,
  );
  return { controller, generation, ooc };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SoloAdventure reader (#6108)", () => {
  it("reuses narrative formatting, scene transitions, suggestion chips, and omits management/debug controls while missing art never delays play", async () => {
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue(null);
    vi.spyOn(defaultArtworkCatalogue, "get").mockRejectedValue(
      new Error("catalogue unavailable"),
    );

    const { controller, generation, ooc } = await setupReader();
    const { container } = render(SoloAdventureSessionView, { controller });

    expect(
      screen.getByTestId("solo-session-location").textContent?.trim(),
    ).toBe("Lantern Lane");
    expect(screen.getByTestId("solo-elapsed-time").textContent).toContain(
      "30m",
    );
    expect(screen.getByTestId("solo-scene-transition").textContent).toContain(
      "Lantern Lane",
    );
    expect(container.querySelector('[data-segment="dialogue"]')).toBeTruthy();

    for (const forbidden of [
      "adventure-management-menu",
      "adventure-tools",
      "adventure-scenario-controls",
      "promote-to-vault",
      "graph-canvas",
    ]) {
      expect(screen.queryByTestId(forbidden)).toBeNull();
    }

    // Overflow-safe classes for narrow / enlarged text viewports.
    expect(screen.getByTestId("solo-session-view").className).toContain(
      "overflow-x-hidden",
    );
    expect(screen.getByTestId("solo-session-transcript").className).toContain(
      "overflow-x-hidden",
    );

    // Suggestion chip triggers Play once.
    const chips = screen.getAllByTestId("solo-suggestion-chip");
    expect(chips).toHaveLength(3);
    await fireEvent.click(chips[0]!);
    await waitFor(() => expect(generation.generate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(controller.session?.turns).toHaveLength(3));

    // Ctrl+Enter submits Ask GM cleanly without advancing turns or time.
    await fireEvent.click(screen.getByTestId("solo-mode-ooc"));
    expect(screen.getByTestId("solo-ooc-hint").textContent).toContain(
      "No game time elapsed",
    );
    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;
    await fireEvent.input(input, {
      target: { value: "What color is the lantern flame?" },
    });
    await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(ooc.ask).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId("solo-ooc-exchange")).toBeTruthy(),
    );
    expect(controller.session?.turns).toHaveLength(3);
    expect(controller.session?.worldTime?.elapsedMinutes).toBe(30);
    await controller.destroy();
  });

  it("preserves draft and reading scroll position during streaming and handles 360px keyboard-open phone sheet", async () => {
    const origMatchMedia = window.matchMedia;
    const origVisualViewport = Object.getOwnPropertyDescriptor(
      window,
      "visualViewport",
    );
    const origInnerHeight = window.innerHeight;
    let resizeListener: (() => void) | undefined;
    const mockViewport = {
      height: 720,
      offsetTop: 0,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === "resize") resizeListener = cb;
      }),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 720,
    });
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: mockViewport,
    });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width: 639px"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    try {
      const { controller } = await setupReader();
      render(SoloAdventureSessionView, { controller });

      const viewport = screen.getByTestId("solo-session-transcript");
      Object.defineProperty(viewport, "scrollHeight", {
        configurable: true,
        value: 1000,
      });
      Object.defineProperty(viewport, "clientHeight", {
        configurable: true,
        value: 300,
      });
      viewport.scrollTop = 120;
      const scrollToSpy = vi.fn();
      viewport.scrollTo = scrollToSpy;
      await fireEvent.scroll(viewport);

      // Draft survives opening/closing phone suggestions sheet via Escape.
      const input = screen.getByTestId(
        "solo-composer-input",
      ) as HTMLTextAreaElement;
      await fireEvent.input(input, { target: { value: "Check the hinge" } });
      await fireEvent.blur(input);

      const trigger = screen.getByTestId("solo-suggestions-sheet-trigger");
      await fireEvent.click(trigger);
      await waitFor(() =>
        expect(screen.getByTestId("solo-suggestions-sheet")).toBeTruthy(),
      );
      await fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() =>
        expect(screen.queryByTestId("solo-suggestions-sheet")).toBeNull(),
      );
      await waitFor(() => expect(document.activeElement).toBe(trigger));
      expect(input.value).toBe("Check the hinge");

      // Streamed narration does not yank the reader back to bottom.
      controller.manager.phase = "generating";
      controller.manager.streamedNarration = "Footsteps echo down the alley…";
      await waitFor(() =>
        expect(screen.getByTestId("solo-stream-preview")).toBeTruthy(),
      );
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(viewport.scrollTop).toBe(120);

      // Simulate 360px keyboard opening with visualViewport offsetTop shift.
      mockViewport.height = 380;
      mockViewport.offsetTop = 24;
      resizeListener?.();
      await waitFor(() => {
        const style =
          screen.getByTestId("solo-session-view").getAttribute("style") ?? "";
        expect(style).toContain("position: fixed");
        expect(style).toContain("top: 24px");
        expect(style).toContain("380px");
      });
      expect(screen.queryByTestId("solo-suggestions-sheet-trigger")).toBeNull();
      await controller.destroy();
    } finally {
      window.matchMedia = origMatchMedia;
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: origInnerHeight,
      });
      if (origVisualViewport) {
        Object.defineProperty(window, "visualViewport", origVisualViewport);
      } else {
        Reflect.deleteProperty(window, "visualViewport");
      }
    }
  });

  it("moves focus to the Cancel button when a suggestion starts generation on desktop and phone", async () => {
    const createDeferred = () => {
      let resolve!: (value: AdventureTurnProposal) => void;
      const promise = new Promise<AdventureTurnProposal>((res) => {
        resolve = res;
      });
      return { promise, resolve };
    };

    // Desktop path: chip unmounts on generating -> focus moves to Cancel, then input.
    const desktop = await setupReader();
    const firstTurn = createDeferred();
    desktop.generation.generate.mockReturnValueOnce(firstTurn.promise);
    const desktopView = render(SoloAdventureSessionView, {
      controller: desktop.controller,
    });

    const chip = screen.getAllByTestId("solo-suggestion-chip")[0]!;
    chip.focus();
    await fireEvent.click(chip);
    await waitFor(() =>
      expect(screen.getByTestId("solo-composer-cancel")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByTestId("solo-composer-cancel"),
      ),
    );
    firstTurn.resolve(
      makeProposal("The bell tower answers once.", "Bell Pier"),
    );
    await waitFor(() =>
      expect(desktop.controller.session?.turns).toHaveLength(3),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByTestId("solo-composer-input"),
      ),
    );
    desktopView.unmount();
    await desktop.controller.destroy();

    // Phone path: sheet closes on pick and trigger unmounts -> focus moves to Cancel.
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width: 639px"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    try {
      const phone = await setupReader();
      const phoneTurn = createDeferred();
      phone.generation.generate.mockReturnValueOnce(phoneTurn.promise);
      render(SoloAdventureSessionView, { controller: phone.controller });

      await fireEvent.click(
        screen.getByTestId("solo-suggestions-sheet-trigger"),
      );
      await waitFor(() =>
        expect(screen.getByTestId("solo-suggestions-sheet")).toBeTruthy(),
      );
      const sheetItem = screen.getAllByTestId("solo-suggestion-chip")[0]!;
      await fireEvent.click(sheetItem);
      await waitFor(() =>
        expect(screen.queryByTestId("solo-suggestions-sheet")).toBeNull(),
      );
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByTestId("solo-composer-cancel"),
        ),
      );
      phoneTurn.resolve(makeProposal("Mist parts at the gate.", "Gatehouse"));
      await waitFor(() =>
        expect(phone.controller.session?.turns).toHaveLength(3),
      );

      // The field is not refocused, so no keyboard opens over the new story
      // text and the next suggestions are on screen.
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("group", { name: "Your next action" }),
        ),
      );
      expect(screen.getByTestId("solo-suggestions-sheet-trigger")).toBeTruthy();

      // Focus alone keeps them; a draft being typed hides them.
      const input = screen.getByTestId("solo-composer-input");
      input.focus();
      await tick();
      expect(screen.getByTestId("solo-suggestions-sheet-trigger")).toBeTruthy();
      await fireEvent.input(input, { target: { value: "Open the gate" } });
      await waitFor(() =>
        expect(
          screen.queryByTestId("solo-suggestions-sheet-trigger"),
        ).toBeNull(),
      );
      await phone.controller.destroy();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it("synchronizes artwork catalogue when adventureArtwork flag flips false to true while mounted", async () => {
    const getSpy = vi
      .spyOn(defaultArtworkCatalogue, "get")
      .mockResolvedValue([]);
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue(null);
    featureFlags.setOverride("adventureArtwork", false);
    try {
      const { controller } = await setupReader();
      render(SoloAdventureSessionView, { controller });
      expect(getSpy).not.toHaveBeenCalled();

      featureFlags.setOverride("adventureArtwork", true);
      await waitFor(() => expect(getSpy).toHaveBeenCalledTimes(1));
      await controller.destroy();
    } finally {
      featureFlags.setOverride("adventureArtwork", false);
    }
  });

  it("renders duplicate suggestion strings without duplicate Svelte keys", () => {
    render(SoloAdventureSuggestions, {
      suggestions: ["Check the lock", "Check the lock", "Hail the watch"],
      disabled: false,
      visible: true,
      phone: false,
      onSelect: vi.fn(),
    });
    expect(screen.getAllByTestId("solo-suggestion-chip")).toHaveLength(3);
  });
});
