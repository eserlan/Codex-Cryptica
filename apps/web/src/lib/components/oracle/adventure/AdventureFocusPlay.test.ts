/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { flushSync, type ComponentProps } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdventureFocusPlay from "./AdventureFocusPlay.svelte";
import { recapToken } from "./adventure-journal-state.svelte.js";

const artworkMocks = vi.hoisted(() => ({
  summarize: vi.fn(),
}));
vi.mock("#lib/services/adventure/artwork/artwork-cue-summary.js", () => ({
  summarizeArtworkCues: artworkMocks.summarize,
}));
vi.mock("#lib/services/adventure/artwork/default-artwork-catalogue.js", () => ({
  defaultArtworkCatalogue: {
    get: vi.fn().mockResolvedValue([]),
    peek: vi.fn().mockReturnValue([]),
  },
}));
vi.mock("#lib/services/adventure/artwork/create-display-service.js", () => ({
  createDisplayService: () => ({
    display: { load: vi.fn() },
    destroy: vi.fn(),
  }),
}));

vi.mock("#lib/actions/focusTrap.js", () => ({
  focusTrap: () => ({ destroy() {} }),
}));

beforeEach(() => {
  if (!Element.prototype.animate) {
    Element.prototype.animate = vi.fn(
      () =>
        ({
          finished: Promise.resolve(),
          cancel: vi.fn(),
          play: vi.fn(),
        }) as unknown as Animation,
    );
  }
});

function manager() {
  return {
    session: {
      id: "adventure-1",
      title: "The Drowned March",
      visibleState: {
        location: undefined,
        situation: undefined,
        objectives: [],
        activeCharacters: [],
        knownFacts: [],
        relationships: [],
      },
      turns: [],
      pendingRoll: null,
      provisionalFacts: [],
      resourceCounters: [],
      dicePresets: [],
    },
    phase: "ready",
    draft: "Cross the flooded causeway",
    readOnly: false,
    lastRollResult: null,
    transcript: null,
    suggestedActions: [],
    errorMessage: null,
    recap: {
      location: { id: "loc-1", text: "The lantern road" },
      situation: { id: "sit-1", text: "The ward is failing" },
      objectives: [],
      activeCharacters: [],
      knownFacts: [],
      recentTurnSummaries: [],
    },
    rollHistory: [],
    submitAction: vi.fn(),
    submitCorrection: vi.fn(),
    addDicePreset: vi.fn(),
    removeDicePreset: vi.fn(),
    addResourceCounter: vi.fn(),
    adjustResourceCounter: vi.fn(),
    removeResourceCounter: vi.fn(),
    end: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
    cancel: vi.fn(),
  } as any;
}

const repository = {
  list: vi.fn().mockResolvedValue({ entries: [] }),
} as any;
const originalFullscreenElement = Object.getOwnPropertyDescriptor(
  document,
  "fullscreenElement",
);

function props(
  overrides: Partial<ComponentProps<typeof AdventureFocusPlay>> = {},
) {
  return {
    manager: manager(),
    existingTitles: [],
    onAddProvisionalFact: vi.fn(),
    onAddAllProvisionalFacts: vi.fn(),
    repository,
    vaultId: "vault-1",
    onResume: vi.fn(),
    onResumeArchived: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  if (originalFullscreenElement) {
    Object.defineProperty(
      document,
      "fullscreenElement",
      originalFullscreenElement,
    );
  } else {
    Reflect.deleteProperty(document, "fullscreenElement");
  }
});

const seedRecapSeen = (m: any) =>
  window.localStorage.setItem(
    "codex-adventure-journal:adventure-1",
    JSON.stringify({
      tab: "discoveries",
      seen: { discoveries: [], situation: [], recap: [recapToken(m.recap)] },
    }),
  );

describe("AdventureFocusPlay", () => {
  it("places the dock after the story viewport in a shared play column", () => {
    render(AdventureFocusPlay, { props: props() });

    const surface = screen.getByTestId("adventure-play-surface");
    const column = screen.getByTestId("adventure-play-column");
    const viewport = screen.getByTestId("adventure-play-viewport");
    const dock = screen.getByTestId("adventure-action-dock");
    const panel = screen.queryByTestId("adventure-artwork-panel");

    expect(surface.contains(dock)).toBe(true);
    expect(column.contains(dock)).toBe(true);
    expect(column.contains(viewport)).toBe(true);
    expect(viewport.contains(dock)).toBe(false);
    expect(panel?.contains(dock) ?? false).toBe(false);
    expect(panel ? column.contains(panel) : false).toBe(false);
    expect(
      viewport.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("themes the independent scene, transcript, and tools scroll regions", async () => {
    render(AdventureFocusPlay, { props: props() });

    const scenePanel = screen.getByTestId("adventure-artwork-panel");
    const storyViewport = screen.getByTestId("adventure-play-viewport");

    expect(scenePanel.classList.contains("adventure-scrollbar")).toBe(true);
    expect(storyViewport.classList.contains("adventure-scrollbar")).toBe(true);
    expect(scenePanel.classList.contains("@4xl:overflow-y-auto")).toBe(true);
    expect(storyViewport.classList.contains("overflow-y-auto")).toBe(true);
    expect(storyViewport.contains(scenePanel)).toBe(false);

    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure tools" }),
    );
    const tools = screen.getByRole("complementary", {
      name: "Adventure tools",
    });
    expect(tools.classList.contains("adventure-scrollbar")).toBe(true);
    expect(tools.classList.contains("overflow-y-auto")).toBe(true);
  });

  it("uses a compact mobile shell with the action dock outside the narrative scroll", () => {
    render(AdventureFocusPlay, { props: props() });

    const surface = screen.getByTestId("adventure-play-surface");
    const viewport = screen.getByTestId("adventure-play-viewport");
    const dock = screen.getByTestId("adventure-action-dock");
    const title = screen.getByRole("heading", { name: "The Drowned March" });

    expect(surface.className).toContain("h-[100dvh]");
    expect(surface.className).toContain("fixed");
    expect(title.className).toContain("truncate");
    expect(title.getAttribute("title")).toBe("The Drowned March");
    expect(viewport.contains(dock)).toBe(false);
    expect(surface.contains(dock)).toBe(true);
    expect(
      screen.getByRole("button", { name: "Adventure tools" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Submit action" })).toBeTruthy();
  });

  it("follows newly generated adventure events to the bottom", async () => {
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: scrollTo,
    });
    const initial = manager();
    const { rerender } = render(AdventureFocusPlay, {
      props: props({ manager: initial }),
    });
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    scrollTo.mockClear();

    await rerender({
      ...props({
        manager: {
          ...initial,
          phase: "generating",
          transcript: {
            sessionId: "adventure-1",
            title: "The Drowned March",
            turns: [
              {
                sequence: 0,
                playerAction: "Cross the causeway",
                narration: "The water rises.",
                committedAt: "2026-08-22T00:00:00.000Z",
              },
            ],
          },
        },
      }),
    });

    await waitFor(() =>
      expect(scrollTo).toHaveBeenLastCalledWith(
        expect.objectContaining({ behavior: "smooth" }),
      ),
    );
  });

  it("can end the adventure from the management menu", async () => {
    const m = manager();
    const repo = {
      list: vi
        .fn()
        .mockResolvedValueOnce({
          entries: [
            {
              id: "adventure-2",
              title: "Salt Marsh",
              status: "active",
              loadCondition: "normal",
            },
          ],
        })
        .mockResolvedValueOnce({
          entries: [
            {
              id: "adventure-1",
              title: "The Drowned March",
              status: "archived",
              revision: 2,
              loadCondition: "normal",
            },
          ],
        }),
    } as any;
    render(AdventureFocusPlay, {
      props: props({ manager: m, repository: repo }),
    });

    await fireEvent.click(
      screen.getByTestId("adventure-management-menu-button"),
    );
    await waitFor(() => expect(repo.list).toHaveBeenCalledOnce());
    await fireEvent.click(
      screen.getByRole("menuitem", { name: /end adventure/i }),
    );

    expect(m.end).toHaveBeenCalledOnce();
    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure tools" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Delete archived adventure The Drowned March",
      }),
    ).toBeTruthy();
    expect(repo.list).toHaveBeenCalledTimes(2);
  });

  it("shows the current situation without opening the tools panel", () => {
    render(AdventureFocusPlay, { props: props() });

    expect(screen.getAllByText("The lantern road").length).toBeGreaterThan(0);
    expect(
      within(screen.getByTestId("adventure-artwork-panel")).getByText(
        "The ward is failing",
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId("adventure-scene-strip")).getByText(
        "The ward is failing",
      ),
    ).toBeTruthy();
  });

  function sceneManager() {
    const m = manager();
    m.recap = {
      ...m.recap,
      objectives: [{ id: "obj-1", text: "Reach the bell-stone" }],
      activeCharacters: [{ id: "char-1", text: "Father Gideon" }],
    };
    return m;
  }

  it("shows a Current scene panel beside the story, outside the transcript", () => {
    render(AdventureFocusPlay, { props: props({ manager: sceneManager() }) });

    const panel = screen.getByTestId("adventure-artwork-panel");
    expect(panel.getAttribute("aria-label")).toBe("Current scene");
    expect(screen.getByRole("complementary", { name: "Current scene" })).toBe(
      panel,
    );
    expect(screen.getByTestId("adventure-play-viewport").contains(panel)).toBe(
      false,
    );
    const inside = within(panel);
    expect(inside.getByText("The lantern road")).toBeTruthy();
    expect(inside.getByText("The ward is failing")).toBeTruthy();
    expect(inside.getByText("Reach the bell-stone")).toBeTruthy();
    expect(inside.getByText("Who's here")).toBeTruthy();
    expect(inside.getByText("Father Gideon")).toBeTruthy();
  });

  it("keeps the panel text without the artwork flag", () => {
    vi.stubEnv("VITE_ADVENTURE_ARTWORK", "false");
    try {
      render(AdventureFocusPlay, { props: props({ manager: sceneManager() }) });
      const panel = screen.getByTestId("adventure-artwork-panel");
      expect(within(panel).getByText("The lantern road")).toBeTruthy();
      expect(within(panel).getByText("The ward is failing")).toBeTruthy();
      expect(panel.querySelector("img, canvas, [data-testid*='artwork']")).toBe(
        null,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("pins a collapsed Scene details strip above the transcript", () => {
    render(AdventureFocusPlay, { props: props({ manager: sceneManager() }) });

    const strip = screen.getByTestId("adventure-scene-strip");
    const viewport = screen.getByTestId("adventure-play-viewport");
    expect(viewport.contains(strip)).toBe(false);
    expect(
      strip.compareDocumentPosition(viewport) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId("adventure-scene-details")).toHaveProperty(
      "open",
      false,
    );
  });

  it("renders no scene panel or strip without a session", () => {
    const m = manager();
    m.session = null;
    m.recap = null;
    render(AdventureFocusPlay, { props: props({ manager: m }) });

    expect(screen.queryByTestId("adventure-artwork-panel")).toBeNull();
    expect(screen.queryByTestId("adventure-scene-strip")).toBeNull();
  });

  it("switches layout on the surface's own width, not the viewport", () => {
    render(AdventureFocusPlay, { props: props({ manager: sceneManager() }) });

    const surface = screen.getByTestId("adventure-play-surface");
    expect(surface.classList.contains("@container")).toBe(true);
    for (const el of [surface, ...surface.querySelectorAll("[class]")]) {
      for (const token of Array.from(el.classList)) {
        expect(token.startsWith("lg:") || token.startsWith("xl:")).toBe(false);
      }
    }
    const panel = screen.getByTestId("adventure-artwork-panel");
    expect(panel.classList.contains("hidden")).toBe(true);
    expect(panel.classList.contains("@4xl:block")).toBe(true);
    const wrap = screen.getByTestId("adventure-scene-strip").parentElement;
    expect(wrap?.classList.contains("@4xl:hidden")).toBe(true);
  });

  it("mounts the lightbox host outside the container-type surface", () => {
    render(AdventureFocusPlay, { props: props({ manager: sceneManager() }) });

    const surface = screen.getByTestId("adventure-play-surface");
    const host = [...document.body.children].find((el) =>
      el.classList.contains("contents"),
    );
    expect(host).toBeTruthy();
    expect(surface.contains(host!)).toBe(false);
    expect(host!.closest(".\\@container")).toBeNull();
  });

  it("keeps the tools panel collapsed by default and can expand it without hiding the play column", async () => {
    render(AdventureFocusPlay, { props: props() });

    expect(
      screen
        .getByRole("button", { name: "Adventure tools" })
        .getAttribute("aria-expanded"),
    ).toBe("false");

    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure tools" }),
    );

    expect(
      screen
        .getByRole("button", { name: "Adventure tools" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(screen.getByLabelText("What do you do?")).toBeTruthy();
  });

  it("keeps dice presets and resource trackers out of the DOM until the tools sheet opens", async () => {
    render(AdventureFocusPlay, { props: props() });

    // The tools sheet is a bottom sheet mounted only while open, not a
    // side-by-side panel hidden via class — see the component comment for
    // why: no viewport breakpoints for side-by-side layout; the scene panel
    // uses a container query on the surface's own width.
    expect(
      screen.queryByRole("complementary", { name: "Adventure tools" }),
    ).toBeNull();
    expect(screen.queryByText("Dice presets")).toBeNull();
    expect(screen.queryByText("Resource trackers")).toBeNull();

    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure tools" }),
    );

    expect(
      screen.getByRole("complementary", { name: "Adventure tools" }),
    ).toBeTruthy();
    expect(screen.getByText("Dice presets")).toBeTruthy();
    expect(screen.getByText("Resource trackers")).toBeTruthy();
  });

  it("closes the tools sheet via the backdrop, the close button, or Escape", async () => {
    render(AdventureFocusPlay, { props: props() });

    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure tools" }),
    );
    expect(
      screen.getByRole("complementary", { name: "Adventure tools" }),
    ).toBeTruthy();

    await fireEvent.click(screen.getAllByLabelText("Close adventure tools")[0]);
    expect(
      screen.queryByRole("complementary", { name: "Adventure tools" }),
    ).toBeNull();

    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure tools" }),
    );
    expect(
      screen.getByRole("complementary", { name: "Adventure tools" }),
    ).toBeTruthy();

    await fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("complementary", { name: "Adventure tools" }),
    ).toBeNull();
  });

  it("dismisses a completion locally and proceeds with follow-up actions even when acknowledgement fails", async () => {
    const makeCompletionManager = () => {
      const m = manager();
      m.session = {
        ...m.session,
        status: "active",
        revision: 1,
        updatedAt: "2026-01-01T00:00:00.000Z",
        acknowledgedOutcomeIds: [],
        hiddenState: { secrets: [], gmThreads: [] },
        provisionalFacts: [],
        visibleState: {
          ...m.session.visibleState,
          knownFacts: [{ id: "impact-1", text: "The eastern gate is open." }],
        },
        turns: [{ id: "turn-complete" }],
        emergentThreads: [
          {
            id: "thread-1",
            status: "resolved",
            goal: "Open the eastern gate",
            outcome: {
              result: "achieved",
              reason: "The gate was opened.",
              sourceTurnId: "turn-complete",
              supportingFactIds: ["impact-1"],
              supportingCommitmentIds: [],
              recordedAt: "2026-01-01T00:00:00.000Z",
              sequence: 1,
            },
          },
        ],
      };
      m.acknowledgeCompletion = vi
        .fn()
        .mockRejectedValue(new Error("revision-conflict"));
      return m;
    };

    const escapeManager = makeCompletionManager();
    const { unmount } = render(AdventureFocusPlay, {
      props: props({ manager: escapeManager }),
    });
    expect(screen.getByTestId("adventure-completion-panel")).toBeTruthy();

    await fireEvent.keyDown(screen.getByLabelText("What do you do?"), {
      key: "Escape",
    });
    await waitFor(() => {
      expect(escapeManager.acknowledgeCompletion).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("adventure-completion-panel")).toBeNull();
    });
    unmount();

    const findAnotherManager = makeCompletionManager();
    const findRender = render(AdventureFocusPlay, {
      props: props({ manager: findAnotherManager }),
    });
    await fireEvent.click(
      within(screen.getByTestId("adventure-completion-panel")).getByRole(
        "button",
        { name: "Find another adventure" },
      ),
    );
    await waitFor(() => {
      expect(findAnotherManager.acknowledgeCompletion).toHaveBeenCalledTimes(1);
      expect(findAnotherManager.close).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("adventure-completion-panel")).toBeNull();
    });
    findRender.unmount();

    const finishManager = makeCompletionManager();
    render(AdventureFocusPlay, { props: props({ manager: finishManager }) });
    await fireEvent.click(
      within(screen.getByTestId("adventure-completion-panel")).getByRole(
        "button",
        { name: "Finish for now" },
      ),
    );
    await waitFor(() => {
      expect(finishManager.acknowledgeCompletion).toHaveBeenCalledTimes(1);
      expect(finishManager.end).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("adventure-completion-panel")).toBeNull();
    });
  });

  it("guards concurrent completion dismissals while saving and still dismisses locally on failure", async () => {
    let rejectAck!: (reason?: unknown) => void;
    const activeManager = manager();
    activeManager.session = {
      ...activeManager.session,
      status: "active",
      revision: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      acknowledgedOutcomeIds: [],
      hiddenState: { secrets: [], gmThreads: [] },
      provisionalFacts: [],
      visibleState: {
        ...activeManager.session.visibleState,
        knownFacts: [{ id: "impact-1", text: "The eastern gate is open." }],
      },
      turns: [{ id: "turn-complete" }],
      emergentThreads: [
        {
          id: "thread-1",
          status: "resolved",
          goal: "Open the eastern gate",
          outcome: {
            result: "achieved",
            reason: "The gate was opened.",
            sourceTurnId: "turn-complete",
            supportingFactIds: ["impact-1"],
            supportingCommitmentIds: [],
            recordedAt: "2026-01-01T00:00:00.000Z",
            sequence: 1,
          },
        },
      ],
    };
    activeManager.acknowledgeCompletion = vi.fn().mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectAck = reject;
        }),
    );

    render(AdventureFocusPlay, { props: props({ manager: activeManager }) });

    const panel = screen.getByTestId("adventure-completion-panel");
    const continueButton = within(panel).getByRole("button", {
      name: "Continue exploring",
    }) as HTMLButtonElement;

    await fireEvent.click(continueButton);
    expect(continueButton.disabled).toBe(true);
    expect(
      (
        within(panel).getByRole("button", {
          name: "Dismiss adventure completion",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    // Rapid Escape or second click while in-flight does not trigger a duplicate request
    await fireEvent.keyDown(screen.getByLabelText("What do you do?"), {
      key: "Escape",
    });
    expect(activeManager.acknowledgeCompletion).toHaveBeenCalledTimes(1);

    rejectAck(new Error("revision-conflict"));
    await waitFor(() => {
      expect(screen.queryByTestId("adventure-completion-panel")).toBeNull();
    });
  });

  it("lets Escape close an active nested discoveries dialog before dismissing completion", async () => {
    const activeManager = manager();
    activeManager.session = {
      ...activeManager.session,
      status: "active",
      revision: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      acknowledgedOutcomeIds: [],
      hiddenState: { secrets: [], gmThreads: [] },
      provisionalFacts: [
        {
          id: "barrow-1",
          kind: "place",
          name: "Sunken Barrow",
          summary: "Flooded crypts.",
          introducedOnTurnId: "turn-complete",
          visibility: "player-visible",
        },
      ],
      visibleState: {
        ...activeManager.session.visibleState,
        knownFacts: [{ id: "impact-1", text: "The eastern gate is open." }],
      },
      turns: [{ id: "turn-complete" }],
      emergentThreads: [
        {
          id: "thread-1",
          status: "resolved",
          goal: "Open the eastern gate",
          outcome: {
            result: "achieved",
            reason: "The gate was opened.",
            sourceTurnId: "turn-complete",
            supportingFactIds: ["impact-1"],
            supportingCommitmentIds: [],
            recordedAt: "2026-01-01T00:00:00.000Z",
            sequence: 1,
          },
        },
      ],
    };
    activeManager.acknowledgeCompletion = vi.fn().mockResolvedValue(undefined);

    render(AdventureFocusPlay, { props: props({ manager: activeManager }) });

    await fireEvent.click(
      screen.getByRole("button", { name: "Review 1 adventure discovery" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();

    await fireEvent.keyDown(dialog, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(activeManager.acknowledgeCompletion).not.toHaveBeenCalled();
    expect(screen.getByTestId("adventure-completion-panel")).toBeTruthy();
  });

  it("keeps the adventure surface visible when fullscreen is denied", async () => {
    render(AdventureFocusPlay, { props: props() });
    const surface = screen.getByTestId("adventure-play-surface");
    Object.assign(surface, {
      requestFullscreen: vi.fn().mockRejectedValue(new Error("denied")),
    });

    await fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));

    await waitFor(() => {
      expect(screen.getByTestId("adventure-play-surface")).toBeTruthy();
    });
  });

  it("keeps the adventure surface visible when Escape exits browser fullscreen", async () => {
    render(AdventureFocusPlay, { props: props() });
    const surface = screen.getByTestId("adventure-play-surface");
    let fullscreenElement: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fullscreenElement,
    });
    Object.assign(surface, {
      requestFullscreen: vi.fn().mockImplementation(async () => {
        fullscreenElement = surface;
        document.dispatchEvent(new Event("fullscreenchange"));
      }),
    });

    await fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
    await waitFor(() => {
      expect(
        screen
          .getByRole("button", { name: "Fullscreen active" })
          .getAttribute("aria-pressed"),
      ).toBe("true");
    });

    fullscreenElement = null;
    document.dispatchEvent(new Event("fullscreenchange"));

    await waitFor(() => {
      expect(screen.getByTestId("adventure-play-surface")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Fullscreen" })).toBeTruthy();
    });
  });

  it("ignores repeated fullscreen requests while a transition is pending", async () => {
    render(AdventureFocusPlay, { props: props() });
    const surface = screen.getByTestId("adventure-play-surface");
    let resolveFullscreen: (() => void) | undefined;
    const requestFullscreen = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveFullscreen = resolve;
        }),
    );
    Object.assign(surface, { requestFullscreen });

    const fullscreenButton = screen.getByRole("button", {
      name: "Fullscreen",
    });
    await fireEvent.click(fullscreenButton);
    await fireEvent.click(fullscreenButton);

    expect(requestFullscreen).toHaveBeenCalledOnce();
    expect(fullscreenButton).toHaveProperty("disabled", true);

    resolveFullscreen?.();
    await waitFor(() => {
      expect(fullscreenButton).toHaveProperty("disabled", false);
    });
  });

  it("allows leaving the adventure from the header button", async () => {
    const m = manager();
    render(AdventureFocusPlay, { props: props({ manager: m }) });

    const leaveButton = screen.getByRole("button", { name: "Leave adventure" });
    await fireEvent.click(leaveButton);

    expect(m.close).toHaveBeenCalledOnce();
  });

  it("lists situation controls in Adventure tools, not the main window", async () => {
    const m = manager();
    m.session.scenarioCollection = {
      focusedScenarioId: null,
      items: [
        {
          id: "lead-1",
          knowledge: "heard",
          status: "open",
          playerVisible: { rumour: "A drowned bell", lead: "The quay" },
          events: [],
        },
      ],
    };
    render(AdventureFocusPlay, { props: props({ manager: m }) });
    expect(screen.queryByTestId("adventure-situation-settings")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Mark as concluded" }),
    ).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure tools" }),
    );
    expect(screen.getByTestId("adventure-situation-settings")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Mark as concluded" }),
    ).toBeTruthy();
  });

  it("shows suggested actions as chips above phone width", () => {
    const m = manager();
    m.suggestedActions = ["Search the wreckage"];
    render(AdventureFocusPlay, { props: props({ manager: m }) });
    const suggestions = screen.getByTestId("adventure-suggested-actions");
    expect(suggestions.tagName).toBe("DIV");
    expect(suggestions.querySelector("summary")).toBeNull();
  });

  describe("at phone width", () => {
    let viewport: EventTarget & { height: number; offsetTop: number };
    const originalMatchMedia = window.matchMedia;
    const originalViewport = Object.getOwnPropertyDescriptor(
      window,
      "visualViewport",
    );

    beforeEach(() => {
      window.localStorage.removeItem("codex-adventure-journal:adventure-1");
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("639px"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })) as any;
      viewport = Object.assign(new EventTarget(), {
        height: window.innerHeight,
        offsetTop: 0,
      });
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        value: viewport,
      });
    });

    afterEach(() => {
      window.matchMedia = originalMatchMedia;
      if (originalViewport) {
        Object.defineProperty(window, "visualViewport", originalViewport);
      } else {
        Reflect.deleteProperty(window, "visualViewport");
      }
    });

    it("opens suggested actions in an overlay portaled to the play surface and closes on select or Escape", async () => {
      const m = manager();
      m.session.turns = [
        { id: "turn-1", kind: "opening", text: "A wrecked hull." },
      ];
      m.suggestedActions = ["Search the wreckage"];
      m.submitSuggestedAction = vi.fn(async () => {});
      render(AdventureFocusPlay, { props: props({ manager: m }) });

      const surface = screen.getByTestId("adventure-play-surface");
      const dock = screen.getByTestId("adventure-action-dock");
      const toggle = screen.getByTestId("adventure-suggested-actions-toggle");
      expect(toggle.textContent).toContain("1 suggested action");
      expect(
        screen.queryByTestId("adventure-suggested-actions-overlay"),
      ).toBeNull();

      // Open and verify portal target is surface (outside dock)
      await fireEvent.click(toggle);
      const overlay = screen.getByTestId("adventure-suggested-actions-overlay");
      expect(overlay.parentElement).toBe(surface);
      expect(dock.contains(overlay)).toBe(false);

      // Escape closes the sheet cleanly
      await fireEvent.keyDown(window, { key: "Escape" });
      expect(
        screen.queryByTestId("adventure-suggested-actions-overlay"),
      ).toBeNull();

      // Reopen and select choice
      await fireEvent.click(toggle);
      await fireEvent.click(
        screen.getByRole("button", { name: "Search the wreckage" }),
      );
      expect(m.submitSuggestedAction).toHaveBeenCalledOnce();
      expect(m.submitSuggestedAction).toHaveBeenCalledWith(
        "Search the wreckage",
      );
      expect(
        screen.queryByTestId("adventure-suggested-actions-overlay"),
      ).toBeNull();
    });

    it("renders as a modal dialog outside any transformed host and takes focus", async () => {
      const outside = document.createElement("button");
      document.body.appendChild(outside);
      outside.focus();
      const { unmount } = render(AdventureFocusPlay, { props: props() });
      const surface = screen.getByTestId("adventure-play-surface");
      expect(surface.parentElement).toBe(document.body);
      expect(surface.getAttribute("role")).toBe("dialog");
      expect(surface.getAttribute("aria-modal")).toBe("true");
      await waitFor(() =>
        expect(surface.contains(document.activeElement)).toBe(true),
      );
      unmount();
      expect(document.activeElement).toBe(outside);
      outside.remove();
    });

    it("uses visualViewport height even when the change is too small for keyboard detection", async () => {
      render(AdventureFocusPlay, { props: props() });
      const surface = screen.getByTestId("adventure-play-surface");
      viewport.height = window.innerHeight - 80;
      viewport.offsetTop = 12;
      viewport.dispatchEvent(new Event("resize"));
      await waitFor(() => {
        expect(surface.style.top).toBe("12px");
        expect(surface.style.height).toBe(window.innerHeight - 80 + "px");
      });
    });

    it("leaves sizing to the browser when it resizes the page for the keyboard", async () => {
      render(AdventureFocusPlay, { props: props() });
      const surface = screen.getByTestId("adventure-play-surface");
      // interactive-widget=resizes-content: layout and visual viewports shrink
      // together, so there is no gap and no measured height to apply.
      const original = Object.getOwnPropertyDescriptor(window, "innerHeight");
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: 400,
      });
      try {
        viewport.height = 400;
        viewport.offsetTop = 0;
        viewport.dispatchEvent(new Event("resize"));
        await waitFor(() =>
          expect(surface.getAttribute("style") ?? "").toBe(""),
        );
      } finally {
        if (original) Object.defineProperty(window, "innerHeight", original);
      }
    });

    it("drops the pinned height once the keyboard gap closes", async () => {
      render(AdventureFocusPlay, { props: props() });
      const surface = screen.getByTestId("adventure-play-surface");
      viewport.height = window.innerHeight - 300;
      viewport.dispatchEvent(new Event("resize"));
      await waitFor(() =>
        expect(surface.style.height).toBe(window.innerHeight - 300 + "px"),
      );
      viewport.height = window.innerHeight;
      viewport.dispatchEvent(new Event("resize"));
      await waitFor(() => expect(surface.style.height).toBe(""));
    });

    it("pins to the visible viewport when the keyboard reduces it", async () => {
      render(AdventureFocusPlay, { props: props() });
      const surface = screen.getByTestId("adventure-play-surface");
      viewport.height = window.innerHeight - 300;
      viewport.offsetTop = 40;
      viewport.dispatchEvent(new Event("resize"));
      await waitFor(() => {
        expect(surface.style.top).toBe("40px");
        expect(surface.style.height).toBe(window.innerHeight - 300 + "px");
      });
    });

    it("renders a two-control phone header with a Journal and no idle status", () => {
      const m = manager();
      const longTitle =
        "The Endless Chronicles of the Sunken Lantern Marsh and Forgotten Causeway";
      m.session.title = longTitle;
      m.session.provisionalFacts = [
        {
          id: "barrow-1",
          kind: "place",
          name: "Sunken Barrow",
          summary: "Flooded crypts.",
          introducedOnTurnId: "t1",
          visibility: "player-visible",
        },
      ];
      m.session.scenarioCollection = {
        focusedScenarioId: null,
        items: [
          {
            id: "sit-1",
            knowledge: "heard",
            status: "open",
            playerVisible: { rumour: "Bell rings", lead: "Belfry" },
            events: [],
            anchorRefs: [],
          },
        ],
      };

      render(AdventureFocusPlay, { props: props({ manager: m }) });

      const header = screen
        .getByTestId("adventure-play-surface")
        .querySelector("header")!;
      const heading = within(header).getByRole("heading", { name: longTitle });
      expect(heading.className).toContain("truncate");
      expect(heading.getAttribute("title")).toBe(longTitle);

      const leaveBtn = within(header).getByRole("button", {
        name: "Leave adventure",
      });
      const journalBtn = within(header).getByRole("button", {
        name: "Adventure journal, new updates",
      });
      const toolsBtn = within(header).getByRole("button", {
        name: "Adventure tools",
      });
      for (const button of [leaveBtn, journalBtn, toolsBtn]) {
        expect(button.className).toContain("min-h-11");
        expect(button.className).toContain("min-w-11");
      }
      expect(leaveBtn.querySelector("span.hidden")?.textContent).toBe("Exit");

      // One dot for all unseen updates; no per-count badges and no idle status.
      expect(
        screen.getAllByTestId("adventure-journal-unseen-dot"),
      ).toHaveLength(1);
      expect(screen.queryByTestId("adventure-tools-badge")).toBeNull();
      expect(screen.queryByTestId("adventure-header-status")).toBeNull();
      expect(screen.queryByTestId("adventure-play-bar")).toBeNull();
      expect(
        within(header).queryByTestId("adventure-management-menu-button"),
      ).toBeNull();
      expect(
        within(header).queryByRole("button", { name: /fullscreen/i }),
      ).toBeNull();
    });
    it("opens the Journal in one tap, reads tabs separately and restores focus", async () => {
      const m = manager();
      m.session.provisionalFacts = [
        {
          id: "barrow-1",
          kind: "place",
          name: "Sunken Barrow",
          summary: "Flooded crypts.",
          introducedOnTurnId: "t1",
          visibility: "player-visible",
        },
        {
          ...{
            id: "barrow-1",
            kind: "place",
            name: "Sunken Barrow",
            summary: "Flooded crypts.",
            introducedOnTurnId: "t1",
            visibility: "player-visible",
          },
          id: "barrow-2",
          name: "Drowned Chapel",
        },
      ];
      m.session.scenarioCollection = {
        focusedScenarioId: "sit-1",
        items: [
          {
            id: "sit-1",
            knowledge: "heard",
            status: "open",
            playerVisible: { rumour: "Bell rings", lead: "Belfry" },
            events: [],
            anchorRefs: [],
          },
        ],
      };
      const repo = {
        list: vi.fn().mockResolvedValue({
          entries: [
            {
              id: "adventure-2",
              title: "Salt Marsh",
              status: "active",
              loadCondition: "normal",
            },
          ],
        }),
      } as any;
      window.localStorage.removeItem("codex-adventure-journal:adventure-1");

      render(AdventureFocusPlay, {
        props: props({ manager: m, repository: repo }),
      });

      const surface = screen.getByTestId("adventure-play-surface");
      const trigger = screen.getByRole("button", {
        name: "Adventure journal, new updates",
      });
      trigger.focus();
      await fireEvent.click(trigger);

      const overlay = screen.getByTestId("adventure-journal-overlay");
      expect(overlay.parentElement).toBe(surface);
      expect(screen.getByRole("dialog", { name: "Journal" })).toBeTruthy();
      const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
      expect(tabs.join("|")).toContain("Discoveries");
      expect(tabs.join("|")).toContain("Situation");
      expect(tabs.join("|")).toContain("Recap");
      expect(tabs.join("|")).toContain("Character");

      await fireEvent.click(
        screen.getByTestId("adventure-journal-tab-character"),
      );
      expect(screen.getByTestId("solo-character-panel")).toBeTruthy();
      await fireEvent.click(
        screen.getByTestId("adventure-journal-tab-discoveries"),
      );

      // Discoveries is open and read; Situation is still unseen.
      expect(
        screen.queryByTestId("adventure-journal-tab-dot-discoveries"),
      ).toBeNull();
      expect(
        screen.getByTestId("adventure-journal-tab-dot-situation"),
      ).toBeTruthy();
      expect(screen.getByText("Sunken Barrow")).toBeTruthy();

      await fireEvent.click(
        screen.getByTestId("adventure-journal-tab-situation"),
      );
      expect(
        screen.queryByTestId("adventure-journal-tab-dot-situation"),
      ).toBeNull();

      await fireEvent.click(screen.getByTestId("adventure-journal-tab-recap"));
      expect(screen.getAllByText("The lantern road").length).toBeGreaterThan(0);

      await fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull();
        expect(document.activeElement).toBe(trigger);
      });
      // Everything was read, so the dot is gone and the last tab is remembered.
      expect(screen.queryByTestId("adventure-journal-unseen-dot")).toBeNull();
      await fireEvent.click(trigger);
      expect(
        screen
          .getByTestId("adventure-journal-tab-recap")
          .getAttribute("aria-selected"),
      ).toBe("true");
      await fireEvent.keyDown(window, { key: "Escape" });

      // Fullscreen and Management remain in Adventure tools.
      await fireEvent.click(
        screen.getByRole("button", { name: "Adventure tools" }),
      );
      const sheet = screen.getByRole("complementary", {
        name: "Adventure tools",
      });
      expect(
        within(sheet).getByTestId("adventure-tools-mobile-controls"),
      ).toBeTruthy();
      expect(
        within(sheet).getByRole("button", { name: "Fullscreen" }),
      ).toBeTruthy();
      expect(
        within(sheet).getByRole("button", { name: "End adventure" }),
      ).toBeTruthy();
      expect(
        await within(sheet).findByRole("button", {
          name: "Switch to Salt Marsh",
        }),
      ).toBeTruthy();
    });
    it("keeps keyboard focus on a surviving control when the breakpoint closes the Journal", async () => {
      window.localStorage.setItem(
        "codex-adventure-journal:adventure-1",
        JSON.stringify({
          tab: "discoveries",
          seen: { discoveries: [], situation: [], recap: [] },
        }),
      );
      let phoneNow = true;
      const listeners: Array<(e: { matches: boolean }) => void> = [];
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        get matches() {
          return phoneNow && query.includes("639px");
        },
        media: query,
        addEventListener: (_: string, fn: any) => listeners.push(fn),
        removeEventListener: vi.fn(),
      })) as any;
      render(AdventureFocusPlay, { props: props({ manager: manager() }) });
      await fireEvent.click(screen.getByTestId("adventure-journal-trigger"));
      expect(screen.getByRole("dialog", { name: "Journal" })).toBeTruthy();

      phoneNow = false;
      listeners.forEach((fn) => fn({ matches: false }));
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull(),
      );
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByTestId("adventure-tools-button"),
        ),
      );
    });
    it("keeps an update that arrives while its tab is open unread", async () => {
      const m = manager();
      seedRecapSeen(m);
      const { rerender } = render(AdventureFocusPlay, {
        props: props({ manager: m }),
      });
      await fireEvent.click(screen.getByTestId("adventure-journal-trigger"));

      const updated = manager();
      updated.session.provisionalFacts = [
        {
          id: "late-1",
          kind: "place",
          name: "Late Find",
          summary: "Arrived while reading.",
          introducedOnTurnId: "t1",
          visibility: "player-visible",
        },
      ];
      await rerender(props({ manager: updated }));
      await fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() =>
        expect(screen.getByTestId("adventure-journal-unseen-dot")).toBeTruthy(),
      );
    });
    it("keeps unseen updates on unread tabs and announces only read-only state", async () => {
      const m = manager();
      seedRecapSeen(m);
      const { rerender } = render(AdventureFocusPlay, {
        props: props({ manager: m }),
      });

      const live = screen.getByTestId("adventure-phone-live-status");
      expect(live.getAttribute("aria-live")).toBe("polite");
      expect(
        screen.getByTestId("adventure-journal-live-status").textContent,
      ).toBe("");
      expect(live.textContent?.trim()).toBe("");
      expect(screen.queryByTestId("adventure-journal-unseen-dot")).toBeNull();
      expect(
        screen.getByRole("button", { name: "Adventure journal" }),
      ).toBeTruthy();

      const updated = manager();
      updated.session.provisionalFacts = [
        {
          id: "barrow-1",
          kind: "place",
          name: "Sunken Barrow",
          summary: "Flooded crypts.",
          introducedOnTurnId: "t1",
          visibility: "player-visible",
        },
      ];
      await rerender(props({ manager: updated }));
      expect(
        screen.getAllByTestId("adventure-journal-unseen-dot"),
      ).toHaveLength(1);
      expect(
        screen.getByTestId("adventure-journal-live-status").textContent,
      ).toBe("Journal has new updates");

      const ro = manager();
      ro.readOnly = true;
      await rerender(props({ manager: ro }));
      expect(live.textContent).toContain("Read-only in this tab");
      expect(
        screen.getByRole("button", {
          name: "Adventure tools (read-only recovery available)",
        }),
      ).toBeTruthy();
    });
    it("manages focus, wraps Tab inside the open sheet, and enforces Escape precedence for nested dialogs", async () => {
      const m = manager();
      m.session.provisionalFacts = [
        {
          id: "barrow-1",
          kind: "place",
          name: "Sunken Barrow",
          summary: "Flooded crypts.",
          introducedOnTurnId: "t1",
          visibility: "player-visible",
        },
      ];
      render(AdventureFocusPlay, { props: props({ manager: m }) });

      const toolsButton = screen.getByRole("button", {
        name: "Adventure tools",
      });
      toolsButton.focus();
      await fireEvent.click(toolsButton);

      const sheet = screen.getByRole("complementary", {
        name: "Adventure tools",
      });
      await waitFor(() =>
        expect(sheet.contains(document.activeElement)).toBe(true),
      );

      // Tab wraps inside the open sheet
      const closeBtn = within(sheet).getByRole("button", {
        name: "Close adventure tools",
      });
      closeBtn.focus();
      await fireEvent.keyDown(sheet, { key: "Tab", shiftKey: true });
      expect(sheet.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(closeBtn);

      // Open the Journal from the header -> first Escape closes it only
      const discoveriesTrigger = screen.getByRole("button", {
        name: "Adventure journal, new updates",
      });
      await fireEvent.click(discoveriesTrigger);
      expect(screen.getByRole("dialog", { name: "Journal" })).toBeTruthy();

      await fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull();
        expect(
          screen.getByRole("complementary", { name: "Adventure tools" }),
        ).toBeTruthy();
        expect(document.activeElement).toBe(discoveriesTrigger);
      });

      // Second Escape closes the tools sheet and restores focus to header tools button
      await fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => {
        expect(
          screen.queryByRole("complementary", { name: "Adventure tools" }),
        ).toBeNull();
        expect(document.activeElement).toBe(toolsButton);
      });
    });

    it("keeps compact header stable across phases and surfaces urgent states, 0-count Discoveries, and switch errors safely", async () => {
      const m = manager();
      seedRecapSeen(m);
      m.phase = "generating";
      const { rerender } = render(AdventureFocusPlay, {
        props: props({ manager: m }),
      });

      const status = () => screen.getByTestId("adventure-header-status");
      expect(status().textContent).toContain("Generating…");

      const pending = manager();
      pending.session.pendingRoll = { id: "r1", prompt: "Jump" } as any;
      await rerender(props({ manager: pending }));
      expect(status().textContent).toContain("Roll needed");

      const offline = manager();
      offline.phase = "offline";
      await rerender(props({ manager: offline }));
      expect(status().textContent).toContain("Waiting for connection");

      const ro = manager();
      ro.readOnly = true;
      await rerender(props({ manager: ro }));
      expect(status().textContent).toContain("Read-only in this tab");
      expect(screen.getByTestId("adventure-tools-urgent-dot")).toBeTruthy();

      const onResume = vi.fn().mockRejectedValue(new Error("boom"));
      const repo = {
        list: vi.fn().mockResolvedValue({
          entries: [
            {
              id: "adv-2",
              title: "Salt Marsh",
              status: "active",
              loadCondition: "normal",
            },
          ],
        }),
      } as any;
      await rerender(props({ manager: ro, repository: repo, onResume }));

      await fireEvent.click(
        screen.getByRole("button", {
          name: "Adventure tools (read-only recovery available)",
        }),
      );
      const sheet = screen.getByRole("complementary", {
        name: "Adventure tools",
      });
      expect(
        within(sheet).getByRole("button", {
          name: /force end stuck adventure/i,
        }),
      ).toBeTruthy();

      // 0-count Discoveries still open an empty state cleanly and restore focus
      const journalBtn = screen.getByRole("button", {
        name: "Adventure journal",
      });
      await fireEvent.click(journalBtn);
      expect(
        screen.getByText(
          "All discoveries reviewed. You can return to your adventure.",
        ),
      ).toBeTruthy();
      await fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => expect(document.activeElement).toBe(journalBtn));

      // Failed switch closes sheet without crashing
      const switchBtn = await within(sheet).findByRole("button", {
        name: "Switch to Salt Marsh",
      });
      await fireEvent.click(switchBtn);
      expect(onResume).toHaveBeenCalledWith("adv-2");
      expect(
        screen.queryByRole("complementary", { name: "Adventure tools" }),
      ).toBeNull();
    });

    it("pins the flush scene strip before the viewport and keeps transcript and dock visible when expanded", async () => {
      render(AdventureFocusPlay, { props: props({ manager: sceneManager() }) });

      const wrap = screen.getByTestId("adventure-scene-strip-wrap");
      const viewport = screen.getByTestId("adventure-play-viewport");
      const dock = screen.getByTestId("adventure-action-dock");
      const details = screen.getByTestId(
        "adventure-scene-details",
      ) as HTMLDetailsElement;

      expect(wrap.classList.contains("@4xl:hidden")).toBe(true);
      expect(wrap.classList.contains("pt-3")).toBe(false);
      expect(wrap.classList.contains("px-3")).toBe(false);
      expect(viewport.contains(wrap)).toBe(false);
      expect(
        wrap.compareDocumentPosition(viewport) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      const summary = details.querySelector("summary")!;
      await fireEvent.click(summary);
      expect(details.open).toBe(true);
      expect(screen.getByTestId("adventure-play-viewport")).toBeTruthy();
      expect(screen.getByTestId("adventure-action-dock")).toBe(dock);
      expect(screen.queryByTestId("adventure-header-status")).toBeNull();
    });

    it("bounds expanded scene details max-height when a keyboard overlay shrinks visualViewport", async () => {
      render(AdventureFocusPlay, { props: props({ manager: sceneManager() }) });
      const body = screen.getByTestId("adventure-scene-details-body");
      expect(body.style.maxHeight).toBe("");

      viewport.height = window.innerHeight - 300;
      viewport.dispatchEvent(new Event("resize"));

      await waitFor(() => {
        const px = Number.parseInt(body.style.maxHeight, 10);
        expect(Number.isFinite(px)).toBe(true);
        expect(px).toBeGreaterThanOrEqual(80);
        expect(px).toBeLessThanOrEqual(256);
      });

      viewport.height = window.innerHeight;
      viewport.dispatchEvent(new Event("resize"));

      await waitFor(() => {
        expect(body.style.maxHeight).toBe("");
      });
    });

    describe("scroll-collapsing title row", () => {
      function setupScrollMetrics({
        scrollHeight = 1000,
        clientHeight = 500,
        headerHeight = 60,
        reducedMotion = true,
      } = {}) {
        window.matchMedia = vi.fn().mockImplementation((query: string) => ({
          matches:
            query.includes("639px") ||
            (reducedMotion && query.includes("prefers-reduced-motion")),
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })) as any;

        const playViewport = screen.getByTestId("adventure-play-viewport");
        const headerRow = screen.getByTestId("adventure-header-row");
        const headerEl = headerRow.querySelector("header")!;
        let scrollTop = 0;

        Object.defineProperty(headerEl, "offsetHeight", {
          configurable: true,
          get: () => headerHeight,
        });
        headerEl.getBoundingClientRect = () =>
          ({
            height: headerHeight,
            width: 390,
            top: 0,
            left: 0,
            bottom: headerHeight,
            right: 390,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          }) as DOMRect;
        Object.defineProperty(playViewport, "scrollHeight", {
          configurable: true,
          get: () => scrollHeight,
        });
        Object.defineProperty(playViewport, "clientHeight", {
          configurable: true,
          get: () => {
            const h = Number.parseFloat(headerRow.style.height);
            return Number.isFinite(h)
              ? clientHeight + (headerHeight - h)
              : clientHeight;
          },
        });
        Object.defineProperty(playViewport, "scrollTop", {
          configurable: true,
          get: () => scrollTop,
          set: (v: number) => {
            scrollTop = v;
          },
        });
        // Sync baseline after overriding jsdom's zero-height layout getters.
        playViewport.dispatchEvent(new Event("scroll"));

        return {
          playViewport,
          headerRow,
          headerEl,
          chrome: screen.getByTestId("adventure-header-chrome"),
          strip: screen.getByTestId("adventure-scene-strip-wrap"),
          getScrollTop: () => scrollTop,
          scrollTo: (top: number) => {
            scrollTop = top;
            playViewport.dispatchEvent(new Event("scroll"));
            flushSync();
          },
          userScrollTo: (top: number) => {
            playViewport.dispatchEvent(new Event("touchstart"));
            scrollTop = top;
            playViewport.dispatchEvent(new Event("scroll"));
            flushSync();
          },
        };
      }

      it("hides only the title row on downward scroll, keeps location pinned, hands off focus, and restores on upward scroll, top, and focusin", async () => {
        const m = sceneManager();
        render(AdventureFocusPlay, { props: props({ manager: m }) });
        const s = setupScrollMetrics();

        const leaveBtn = screen.getByRole("button", {
          name: "Leave adventure",
        });
        await waitFor(() => expect(document.activeElement).toBe(leaveBtn));

        s.userScrollTo(150);
        await waitFor(() =>
          expect(s.headerRow.getAttribute("data-collapsed")).toBe("true"),
        );
        expect(s.headerRow.style.height).toBe("0px");
        expect(s.chrome.className).toContain("pt-[env(safe-area-inset-top)]");
        expect(s.strip.getAttribute("style") ?? "").toBe("");
        expect(document.activeElement).toBe(s.playViewport);
        expect(
          screen
            .getByTestId("adventure-play-surface")
            .contains(document.activeElement),
        ).toBe(true);
        expect(s.getScrollTop()).toBe(90);

        // First line reachable at top
        s.userScrollTo(0);
        await waitFor(() =>
          expect(s.headerRow.getAttribute("data-collapsed")).toBe("false"),
        );
        expect(s.getScrollTop()).toBe(0);

        // Hide again, then restore via upward scroll
        s.userScrollTo(200);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");
        expect(s.getScrollTop()).toBe(140);
        s.userScrollTo(100);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("false");
        expect(s.getScrollTop()).toBe(160);

        // Hide at bottom, verify last line stays reachable and focusin restores
        s.userScrollTo(500);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");
        expect(s.getScrollTop()).toBe(440);
        await fireEvent.focusIn(leaveBtn);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("false");
        expect(s.getScrollTop()).toBe(500);
      });

      it("keeps title row visible for short adventures", () => {
        render(AdventureFocusPlay, {
          props: props({ manager: sceneManager() }),
        });
        const short = setupScrollMetrics({
          scrollHeight: 580,
          clientHeight: 500,
        });
        short.userScrollTo(80);
        expect(short.headerRow.getAttribute("data-collapsed")).toBe("false");
      });

      it("keeps header state stable across rapid jitter", () => {
        render(AdventureFocusPlay, {
          props: props({ manager: sceneManager() }),
        });
        const s = setupScrollMetrics();
        s.userScrollTo(150);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");
        s.userScrollTo(80); // -10 from 90
        s.userScrollTo(100); // +20
        s.userScrollTo(85); // -15
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");
      });

      it("forces header visible in Journal and restores focus with reading position intact", async () => {
        const m = sceneManager();
        render(AdventureFocusPlay, { props: props({ manager: m }) });
        const s = setupScrollMetrics();

        s.userScrollTo(200);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");
        expect(s.getScrollTop()).toBe(140);

        const journalBtn = screen.getByTestId("adventure-journal-trigger");
        await fireEvent.click(journalBtn);
        await waitFor(() =>
          expect(s.headerRow.getAttribute("data-collapsed")).toBe("false"),
        );
        expect(s.getScrollTop()).toBe(200);

        // Scrolling viewport while Journal is open must not hide header
        s.userScrollTo(350);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("false");

        await fireEvent.keyDown(window, { key: "Escape" });
        await waitFor(() => expect(document.activeElement).toBe(journalBtn));
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("false");
      });

      it("ignores keyboard resize and arriving turns while reading history", async () => {
        const m = sceneManager();
        m.transcript = {
          turns: [
            { sequence: 1, playerAction: "Look", narration: "Rain falls." },
          ],
        };
        const { rerender } = render(AdventureFocusPlay, {
          props: props({ manager: m }),
        });
        const s = setupScrollMetrics();

        // Keyboard open should not hide header
        viewport.height = window.innerHeight - 300;
        viewport.dispatchEvent(new Event("resize"));
        await waitFor(() =>
          expect(viewport.height).toBe(window.innerHeight - 300),
        );
        s.scrollTo(200);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("false");

        // Close keyboard, allow scroll hide
        viewport.height = window.innerHeight;
        viewport.dispatchEvent(new Event("resize"));
        s.userScrollTo(350);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");

        // Arriving turn while hidden does not restore header
        const next = sceneManager();
        next.transcript = {
          turns: [
            { sequence: 1, playerAction: "Look", narration: "Rain falls." },
            {
              sequence: 2,
              playerAction: "Wait",
              narration: "A lantern flickers.",
            },
          ],
        };
        await rerender(props({ manager: next }));
        s.scrollTo(100);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");
      });

      it("restores hidden header immediately for errors and recovery states and pauses for open drawers", async () => {
        const m = sceneManager();
        const { rerender } = render(AdventureFocusPlay, {
          props: props({ manager: m }),
        });
        const s = setupScrollMetrics();

        for (const mutate of [
          (x: any) => {
            x.readOnly = true;
          },
          (x: any) => {
            x.phase = "error";
          },
          (x: any) => {
            x.phase = "offline";
          },
          (x: any) => {
            x.phase = "package-unavailable";
          },
          (x: any) => {
            x.errorMessage = "Something went wrong";
          },
          (x: any) => {
            x.oocErrorMessage = "Ask GM failed";
          },
        ]) {
          s.userScrollTo(0);
          await rerender(props({ manager: sceneManager() }));
          s.userScrollTo(180);
          expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");

          const urgent = sceneManager();
          mutate(urgent);
          await rerender(props({ manager: urgent }));
          await waitFor(() =>
            expect(s.headerRow.getAttribute("data-collapsed")).toBe("false"),
          );
        }

        // Open tools sheet forces header visible
        await rerender(props({ manager: sceneManager() }));
        s.userScrollTo(220);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("true");
        await fireEvent.click(screen.getByTestId("adventure-tools-button"));
        await waitFor(() =>
          expect(s.headerRow.getAttribute("data-collapsed")).toBe("false"),
        );
        await fireEvent.keyDown(window, { key: "Escape" });

        // Expanded scene details pauses hiding
        const details = screen.getByTestId(
          "adventure-scene-details",
        ) as HTMLDetailsElement;
        await fireEvent.click(details.querySelector("summary")!);
        details.dispatchEvent(new Event("toggle"));
        flushSync();
        s.userScrollTo(350);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("false");
        await fireEvent.click(details.querySelector("summary")!);
        details.dispatchEvent(new Event("toggle"));
        flushSync();

        // Suggested actions overlay pauses hiding
        const withActions = sceneManager();
        withActions.session.turns = [
          { id: "t1", kind: "opening", text: "Hi." },
        ];
        withActions.suggestedActions = ["Inspect gate"];
        await rerender(props({ manager: withActions }));
        await fireEvent.click(
          screen.getByTestId("adventure-suggested-actions-toggle"),
        );
        s.userScrollTo(450);
        expect(s.headerRow.getAttribute("data-collapsed")).toBe("false");
      });
    });
  });

  it("is not a dialog and stays in place on wider screens", () => {
    render(AdventureFocusPlay, { props: props() });
    const surface = screen.getByTestId("adventure-play-surface");
    expect(surface.getAttribute("role")).toBeNull();
    expect(surface.parentElement).not.toBe(document.body);
    const headerRow = screen.getByTestId("adventure-header-row");
    const playViewport = screen.getByTestId("adventure-play-viewport");
    Object.defineProperty(playViewport, "scrollHeight", { value: 1200 });
    Object.defineProperty(playViewport, "clientHeight", { value: 500 });
    Object.defineProperty(playViewport, "scrollTop", {
      configurable: true,
      value: 250,
    });
    playViewport.dispatchEvent(new Event("scroll"));
    expect(headerRow.getAttribute("data-collapsed")).toBe("false");
  });

  it("opens provisional discovery review directly from the adventure header", async () => {
    const m = manager();
    (m.session as any).provisionalFacts = [
      {
        id: "barrow-1",
        kind: "place",
        name: "Sunken Barrow",
        summary: "Flooded crypts.",
        introducedOnTurnId: "t1",
        visibility: "player-visible",
      },
    ];
    render(AdventureFocusPlay, { props: props({ manager: m }) });
    expect(screen.queryByText("Sunken Barrow")).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: "Review 1 adventure discovery" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Review discoveries" }),
    ).toBeTruthy();
    expect(screen.getByText("Sunken Barrow")).toBeTruthy();
    expect(screen.getByText("1 discovery awaiting review")).toBeTruthy();
  });

  it("opens situations and rumours directly from the adventure header", async () => {
    const m = manager();
    (m.session as any).scenarioCollection = {
      items: [
        {
          id: "sit-1",
          knowledge: "heard",
          status: "open",
          playerVisible: {
            rumour: "The beacon is dark.",
            lead: "The High Beacon",
          },
          events: [],
          anchorRefs: [],
        },
      ],
      focusedScenarioId: "sit-1",
    };
    render(AdventureFocusPlay, { props: props({ manager: m }) });

    const trigger = screen.getByRole("button", {
      name: "Adventure situations (1 active)",
    });
    expect(trigger).toBeTruthy();
    await fireEvent.click(trigger);

    expect(
      screen.getByRole("dialog", { name: "Situations & Rumours" }),
    ).toBeTruthy();
    expect(screen.getAllByText("The High Beacon").length).toBeGreaterThan(0);
  });

  it("opens journal and recap in one tap from the desktop header and restores focus on close", async () => {
    const m = manager();
    render(AdventureFocusPlay, { props: props({ manager: m }) });

    const recapTrigger = screen.getByRole("button", {
      name: "Adventure journal and recap",
    });
    await fireEvent.click(recapTrigger);

    const dialog = screen.getByRole("dialog", { name: "Journal & recap" });
    expect(within(dialog).getByText("The lantern road")).toBeTruthy();

    await fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Journal & recap" }),
      ).toBeNull();
      expect(document.activeElement).toBe(recapTrigger);
    });
  });

  it("shows an empty state in journal and recap when no recap is available yet", async () => {
    const m = manager();
    m.recap = null;
    render(AdventureFocusPlay, { props: props({ manager: m }) });

    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure journal and recap" }),
    );
    expect(screen.getByTestId("adventure-recap-empty")).toBeTruthy();
  });

  it("announces focused-mode entry and exit and restores keyboard focus on desktop unmount", async () => {
    const opener = document.createElement("button");
    opener.textContent = "Open adventure";
    document.body.appendChild(opener);
    opener.focus();

    const m = manager();
    const { unmount } = render(AdventureFocusPlay, {
      props: props({ manager: m }),
    });

    const live = screen.getByTestId("adventure-focus-live-status");
    expect(live.textContent).toContain("Focused adventure: The Drowned March");

    const exitButton = screen.getByTestId("adventure-exit-button");
    expect(exitButton.textContent).toContain("Exit");
    exitButton.focus();
    await fireEvent.click(exitButton);
    expect(m.close).toHaveBeenCalledTimes(1);
    expect(live.textContent).toContain("Leaving adventure. Progress saved.");

    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("announces an error in the live region if leaving the adventure fails", async () => {
    const m = manager();
    m.close = vi.fn().mockRejectedValue(new Error("save failed"));
    render(AdventureFocusPlay, { props: props({ manager: m }) });

    await fireEvent.click(screen.getByTestId("adventure-exit-button"));
    await waitFor(() => {
      expect(
        screen.getByTestId("adventure-focus-live-status").textContent,
      ).toContain("Unable to leave this adventure right now.");
    });
  });

  describe("artwork matching details", () => {
    const summary = {
      genre: "fantasy",
      place: { name: "Mill", cues: ["village"], match: "loc-1" },
      npcs: [],
    };
    const indicator = "adventure-artwork-cue-indicator";

    afterEach(() => {
      vi.unstubAllEnvs();
      artworkMocks.summarize.mockReset();
    });

    it("lives in Adventure tools after the illustrations setting", async () => {
      vi.stubEnv("VITE_ADVENTURE_ARTWORK", "true");
      artworkMocks.summarize.mockReturnValue(summary);
      render(AdventureFocusPlay, { props: props({ manager: manager() }) });

      expect(screen.queryByTestId(indicator)).toBeNull();
      await fireEvent.click(
        screen.getByRole("button", { name: "Adventure tools" }),
      );
      const drawer = screen.getByRole("complementary", {
        name: "Adventure tools",
      });
      const details = within(drawer).getByTestId(indicator);
      const checkbox = within(drawer).getByRole("checkbox", {
        name: /Show adventure illustrations/,
      });
      expect(
        checkbox.compareDocumentPosition(details) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const panel = screen.queryByTestId("adventure-artwork-panel");
      expect(panel?.querySelector(`[data-testid="${indicator}"]`) ?? null).toBe(
        null,
      );
    });

    it("shows nothing when there is no summary", async () => {
      vi.stubEnv("VITE_ADVENTURE_ARTWORK", "true");
      artworkMocks.summarize.mockReturnValue(null);
      render(AdventureFocusPlay, { props: props({ manager: manager() }) });
      await fireEvent.click(
        screen.getByRole("button", { name: "Adventure tools" }),
      );
      expect(screen.queryByTestId(indicator)).toBeNull();
    });

    it("shows nothing when the artwork flag is off", async () => {
      vi.stubEnv("VITE_ADVENTURE_ARTWORK", "false");
      artworkMocks.summarize.mockReturnValue(summary);
      render(AdventureFocusPlay, { props: props({ manager: manager() }) });
      await fireEvent.click(
        screen.getByRole("button", { name: "Adventure tools" }),
      );
      expect(screen.queryByTestId(indicator)).toBeNull();
    });
  });
});
