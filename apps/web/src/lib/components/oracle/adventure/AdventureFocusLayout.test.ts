import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { createRawSnippet, type ComponentProps } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import AdventureFocusControls from "./AdventureFocusControls.svelte";
import AdventureFocusFullscreenButton from "./AdventureFocusFullscreenButton.svelte";
import AdventureFocusHeader from "./AdventureFocusHeader.svelte";
import AdventureFocusTools from "./AdventureFocusTools.svelte";
import AdventureFocusScene from "./AdventureFocusScene.svelte";
import AdventureFocusStory from "./AdventureFocusStory.svelte";
import { AdventureFocusCompletion } from "./adventure-focus-completion.svelte.js";

afterEach(() => vi.unstubAllGlobals());

function manager(overrides: Partial<AdventureManager> = {}): AdventureManager {
  return {
    session: null,
    phase: "ready",
    readOnly: false,
    recap: null,
    rollHistory: [],
    draft: "Wait by the gate",
    suggestedActions: [],
    transcript: null,
    errorMessage: null,
    lastRollResult: null,
    submitAction: vi.fn(),
    cancel: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
    dismissDiscoveries: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as AdventureManager;
}

function placement(name: string) {
  return createRawSnippet<[boolean]>((inToolsSheet) => ({
    render: () => `<span data-testid="${name}">${inToolsSheet()}</span>`,
  }));
}

function snippets() {
  return {
    controls: placement("controls"),
    fullscreenControl: placement("fullscreen"),
    management: placement("management"),
  };
}

describe("AdventureFocusHeader", () => {
  function props(phone: boolean): ComponentProps<typeof AdventureFocusHeader> {
    return {
      manager: manager(),
      existingTitles: [],
      onAddProvisionalFact: vi.fn(),
      phone,
      adventureTitle: "The Drowned March",
      toolsOpen: false,
      onToggleTools: vi.fn(),
      ...snippets(),
    };
  }

  it("renders desktop controls and forwards the leave and tools actions", async () => {
    const options = props(false);
    render(AdventureFocusHeader, options);
    expect(screen.getByTestId("controls").textContent).toBe("false");
    expect(screen.getByTestId("fullscreen").textContent).toBe("false");
    expect(screen.getByTestId("management").textContent).toBe("false");
    await fireEvent.click(
      screen.getByRole("button", { name: "Leave adventure" }),
    );
    expect(options.manager.close).toHaveBeenCalledOnce();
    await fireEvent.click(
      screen.getByRole("button", { name: "Adventure tools" }),
    );
    expect(options.onToggleTools).toHaveBeenCalledOnce();
  });

  it("keeps desktop commands out of the phone header and announces a read-only state", () => {
    const options = props(true);
    options.manager.readOnly = true;
    render(AdventureFocusHeader, options);
    expect(screen.queryByTestId("controls")).toBeNull();
    expect(screen.queryByTestId("fullscreen")).toBeNull();
    expect(screen.queryByTestId("management")).toBeNull();
    expect(screen.getByTestId("adventure-header-status").textContent).toContain(
      "Read-only",
    );
    expect(
      screen
        .getByTestId("adventure-phone-live-status")
        .getAttribute("aria-live"),
    ).toBe("polite");
  });

  it("keeps safe-area chrome outside the collapsible phone row and reports focusin", async () => {
    const onHeaderFocusIn = vi.fn();
    const { rerender } = render(AdventureFocusHeader, {
      ...props(true),
      collapsed: true,
      collapseHeightStyle: "0px",
      onHeaderFocusIn,
    });
    const chrome = screen.getByTestId("adventure-header-chrome");
    const row = screen.getByTestId("adventure-header-row");
    expect(chrome.className).toContain("pt-[env(safe-area-inset-top)]");
    expect(chrome.className).toContain("sm:pt-0");
    expect(row.getAttribute("data-collapsed")).toBe("true");
    expect(row.style.height).toBe("0px");
    expect(row.className).toContain("overflow-hidden");
    expect(row.className).toContain("pointer-events-none");

    await fireEvent.focusIn(
      screen.getByRole("button", { name: "Leave adventure" }),
    );
    expect(onHeaderFocusIn).toHaveBeenCalledOnce();

    // Desktop never collapses or reports phone header focusin
    onHeaderFocusIn.mockClear();
    await rerender({
      ...props(false),
      collapsed: true,
      collapseHeightStyle: "0px",
      onHeaderFocusIn,
    });
    expect(row.getAttribute("data-collapsed")).toBe("false");
    expect(row.style.height).toBe("");
    await fireEvent.focusIn(
      screen.getByRole("button", { name: "Leave adventure" }),
    );
    expect(onHeaderFocusIn).not.toHaveBeenCalled();
  });

  it("shows Return to solo only when provided and disables it while generating", async () => {
    const without = props(false);
    const first = render(AdventureFocusHeader, without);
    expect(screen.queryByTestId("adventure-return-to-solo")).toBeNull();
    first.unmount();

    const onReturnToSolo = vi.fn();
    const withReturn = { ...props(false), onReturnToSolo };
    const second = render(AdventureFocusHeader, withReturn);
    const btn = screen.getByTestId("adventure-return-to-solo");
    await fireEvent.click(btn);
    expect(onReturnToSolo).toHaveBeenCalledOnce();
    second.unmount();

    const busy = { ...props(false), onReturnToSolo };
    busy.manager.phase = "generating";
    render(AdventureFocusHeader, busy);
    expect(
      (screen.getByTestId("adventure-return-to-solo") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("AdventureFocusScene", () => {
  function props(): ComponentProps<typeof AdventureFocusScene> {
    const activeManager = manager({
      session: {} as NonNullable<AdventureManager["session"]>,
      recap: {
        location: { id: "road", text: "The lantern road" },
        situation: { id: "ward", text: "The ward is failing" },
        objectives: [],
        activeCharacters: [],
        knownFacts: [],
        recentTurnSummaries: [],
      } as unknown as NonNullable<AdventureManager["recap"]>,
    });
    return {
      manager: activeManager,
      artwork: { flagEnabled: false, portrait: null } as ComponentProps<
        typeof AdventureFocusScene
      >["artwork"],
    };
  }

  it.each(["strip", "panel"] as const)(
    "shows the scene in the %s slot without artwork",
    (variant) => {
      render(AdventureFocusScene, { ...props(), variant });
      expect(
        screen.getByTestId("adventure-scene-location").textContent,
      ).toContain("The lantern road");
      expect(screen.queryByRole("img")).toBeNull();
      expect(
        screen.getByTestId(
          variant === "strip"
            ? "adventure-scene-strip-wrap"
            : "adventure-artwork-panel",
        ),
      ).toBeTruthy();
    },
  );

  it.each(["session", "recap"] as const)(
    "does not mount a scene when %s is missing",
    (missing) => {
      const options = props();
      options.manager = manager({
        session: options.manager.session,
        recap: options.manager.recap,
        [missing]: null,
      });
      render(AdventureFocusScene, options);
      expect(screen.queryByTestId("adventure-scene-strip-wrap")).toBeNull();
      expect(screen.queryByTestId("adventure-artwork-panel")).toBeNull();
    },
  );
});

describe("AdventureFocusStory", () => {
  function props(
    activeManager: AdventureManager,
  ): ComponentProps<typeof AdventureFocusStory> {
    return {
      manager: activeManager,
      completion: new AdventureFocusCompletion(() => activeManager, vi.fn()),
      phone: false,
      keyboardOpen: false,
    };
  }

  it("follows generation while keeping the composer mounted outside the transcript", async () => {
    const options = props(manager());
    const { rerender } = render(AdventureFocusStory, options);
    const viewport = screen.getByTestId("adventure-play-viewport");
    const composer = screen.getByLabelText("What do you do?");
    const scrollTo = vi.fn();
    Object.defineProperty(viewport, "scrollTo", { value: scrollTo });
    Object.defineProperty(viewport, "scrollHeight", { value: 750 });
    expect(viewport.contains(composer)).toBe(false);
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    scrollTo.mockClear();
    await rerender({
      ...options,
      manager: manager({
        phase: "generating",
        streamedNarration: "Water rises at the gate.",
      }),
    });
    await waitFor(() =>
      expect(scrollTo).toHaveBeenCalledWith({ top: 750, behavior: "smooth" }),
    );
    expect(screen.getByLabelText("What do you do?")).toBe(composer);
  });

  it("avoids smooth scrolling when reduced motion is requested", async () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    render(AdventureFocusStory, props(manager()));
    const viewport = screen.getByTestId("adventure-play-viewport");
    const scrollTo = vi.fn();
    Object.defineProperty(viewport, "scrollTo", { value: scrollTo });
    await waitFor(() =>
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" }),
    );
  });

  it("preserves scroll position when reading older turns and resumes follow at the bottom", async () => {
    const options = props(manager());
    const { rerender } = render(AdventureFocusStory, options);
    const viewport = screen.getByTestId("adventure-play-viewport");
    const scrollTo = vi.fn();
    let scrollTop = 100;
    Object.defineProperty(viewport, "scrollTo", { value: scrollTo });
    Object.defineProperty(viewport, "scrollHeight", {
      configurable: true,
      value: 1200,
    });
    Object.defineProperty(viewport, "clientHeight", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(viewport, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    scrollTo.mockClear();

    // User scrolls up to read earlier narration.
    scrollTop = 100;
    await fireEvent.wheel(viewport);
    await fireEvent.scroll(viewport);
    await rerender({
      ...options,
      manager: manager({
        phase: "generating",
        streamedNarration: "New line arriving below.",
      }),
    });
    expect(scrollTo).not.toHaveBeenCalled();

    // Scrolling back near the bottom re-enables auto-follow.
    scrollTop = 790;
    await fireEvent.scroll(viewport);
    await rerender({
      ...options,
      manager: manager({
        phase: "generating",
        streamedNarration: "New line arriving below. Another sentence.",
      }),
    });
    await waitFor(() =>
      expect(scrollTo).toHaveBeenCalledWith({ top: 1200, behavior: "smooth" }),
    );
  });

  it("keeps following through intermediate smooth-scroll events", async () => {
    const options = props(manager());
    const { rerender } = render(AdventureFocusStory, options);
    const viewport = screen.getByTestId("adventure-play-viewport");
    let scrollTop = 700;
    const scrollTo = vi.fn(() => {
      // A browser emits scroll events before a smooth scroll reaches its target.
      scrollTop = 740;
      void fireEvent.scroll(viewport);
    });
    Object.defineProperty(viewport, "scrollTo", { value: scrollTo });
    Object.defineProperty(viewport, "scrollHeight", {
      configurable: true,
      value: 1200,
    });
    Object.defineProperty(viewport, "clientHeight", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(viewport, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    scrollTo.mockClear();

    await rerender({
      ...options,
      manager: manager({
        phase: "generating",
        streamedNarration: "Another streamed update.",
      }),
    });
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
  });

  it("pauses follow when a scrollbar pointer drag moves away during smooth scrolling", async () => {
    const options = props(manager());
    const { rerender } = render(AdventureFocusStory, options);
    const viewport = screen.getByTestId("adventure-play-viewport");
    let scrollTop = 700;
    const scrollTo = vi.fn();
    Object.defineProperty(viewport, "scrollTo", { value: scrollTo });
    Object.defineProperty(viewport, "scrollHeight", { value: 1200 });
    Object.defineProperty(viewport, "clientHeight", { value: 400 });
    Object.defineProperty(viewport, "clientWidth", { value: 992 });
    Object.defineProperty(viewport, "offsetWidth", { value: 1000 });
    Object.defineProperty(viewport, "getBoundingClientRect", {
      value: () => ({ left: 0, right: 1000 }),
    });
    Object.defineProperty(viewport, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    scrollTo.mockClear();

    // A native scrollbar drag is pointer input; the following scroll event is
    // more than 64px from the bottom while smooth auto-follow is in flight.
    await fireEvent.pointerDown(viewport, { clientX: 996 });
    scrollTop = 700;
    await fireEvent.scroll(viewport);
    await rerender({
      ...options,
      manager: manager({
        phase: "generating",
        streamedNarration: "Another streamed update.",
      }),
    });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("reports viewport element lifecycle and programmatic scrolls", async () => {
    const onViewportElement = vi.fn();
    const onProgrammaticScroll = vi.fn();
    const { unmount } = render(AdventureFocusStory, {
      ...props(manager()),
      onViewportElement,
      onProgrammaticScroll,
    });
    const viewport = screen.getByTestId("adventure-play-viewport");
    const scrollTo = vi.fn();
    Object.defineProperty(viewport, "scrollTo", { value: scrollTo });
    Object.defineProperty(viewport, "scrollHeight", { value: 640 });
    expect(viewport.getAttribute("tabindex")).toBe("-1");
    expect(onViewportElement).toHaveBeenCalledWith(viewport);
    await waitFor(() =>
      expect(onProgrammaticScroll).toHaveBeenCalledWith(640, "smooth"),
    );
    unmount();
    expect(onViewportElement).toHaveBeenLastCalledWith(undefined);
  });
});

describe("AdventureFocusFullscreenButton", () => {
  it.each([false, true])(
    "forwards fullscreen requests in sheet placement %s",
    async (inToolsSheet) => {
      const onToggle = vi.fn().mockResolvedValue(undefined);
      render(AdventureFocusFullscreenButton, {
        inToolsSheet,
        active: false,
        busy: false,
        onToggle,
      });
      const button = screen.getByRole("button", { name: "Fullscreen" });
      expect(button.getAttribute("aria-pressed")).toBe("false");
      await fireEvent.click(button);
      expect(onToggle).toHaveBeenCalledOnce();
    },
  );

  it("disables additional requests during a fullscreen transition", async () => {
    const onToggle = vi.fn();
    render(AdventureFocusFullscreenButton, {
      active: true,
      busy: true,
      onToggle,
    });
    const button = screen.getByRole("button", {
      name: "Fullscreen active",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    button.click();
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe("AdventureFocusControls", () => {
  function props(
    readOnly: boolean,
  ): ComponentProps<typeof AdventureFocusControls> {
    const activeManager = manager();
    activeManager.readOnly = readOnly;
    activeManager.session = {
      provisionalFacts: [
        {
          id: "barrow-1",
          kind: "place",
          name: "Sunken Barrow",
          summary: "Flooded crypts.",
          introducedOnTurnId: "t1",
          visibility: "player-visible",
        },
      ],
      dismissedProvisionalFactIds: [],
    } as unknown as NonNullable<AdventureManager["session"]>;
    return {
      manager: activeManager,
      existingTitles: [],
      onAddProvisionalFact: vi.fn(),
    };
  }

  it("forwards an approved discovery to the parent save callback", async () => {
    const options = props(false);
    render(AdventureFocusControls, options);
    await fireEvent.click(
      screen.getByRole("button", { name: "Review 1 adventure discovery" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Add Sunken Barrow to Codex" }),
    );
    expect(options.onAddProvisionalFact).toHaveBeenCalledWith(
      options.manager.session?.provisionalFacts[0],
    );
  });

  it("disables discovery dismissal for a read-only adventure", async () => {
    const options = props(true);
    render(AdventureFocusControls, options);
    await fireEvent.click(
      screen.getByRole("button", { name: "Review 1 adventure discovery" }),
    );
    const dismiss = screen.getByRole("button", {
      name: "Discard Sunken Barrow suggestion",
    }) as HTMLButtonElement;
    expect(dismiss.disabled).toBe(true);
    dismiss.click();
    expect(options.manager.dismissDiscoveries).not.toHaveBeenCalled();
  });

  it("opens the desktop Character sheet dialog with structured stats when provided", async () => {
    const options = props(false);
    options.structuredCharacter = {
      abilities: [{ id: "wit", label: "Wit", value: 4 }],
      resources: [{ id: "hp", label: "HP", value: 8, detail: "of 10" }],
      inventory: [{ id: "inv-1", name: "Lantern", source: "sheet" }],
    };
    render(AdventureFocusControls, options);
    await fireEvent.click(screen.getByTestId("adventure-character-trigger"));
    const dialog = screen.getByTestId("adventure-character-dialog");
    expect(dialog.textContent).toContain("Wit");
    expect(dialog.textContent).toContain("of 10");
    expect(dialog.textContent).toContain("Lantern");
    await fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("adventure-character-dialog")).toBeNull();
    });
  });
});

describe("AdventureFocusTools", () => {
  function props(phone: boolean): ComponentProps<typeof AdventureFocusTools> {
    return {
      manager: manager(),
      repository: {} as ComponentProps<
        typeof AdventureFocusTools
      >["repository"],
      vaultId: "vault-1",
      onResume: vi.fn(),
      onResumeArchived: vi.fn(),
      listAdventureSessions: vi.fn().mockResolvedValue({ entries: [] }),
      phone,
      adventureTitle: "The Drowned March",
      artwork: { flagEnabled: false, cueSummary: null } as ComponentProps<
        typeof AdventureFocusTools
      >["artwork"],
      onClose: vi.fn(),
      ...snippets(),
    };
  }

  it("includes phone commands in the sheet and closes from either control", async () => {
    const options = props(true);
    render(AdventureFocusTools, options);
    const sheet = screen.getByRole("complementary", {
      name: "Adventure tools",
    });
    expect(within(sheet).getByText("The Drowned March")).toBeTruthy();
    expect(screen.getByTestId("controls").textContent).toBe("true");
    expect(screen.getByTestId("fullscreen").textContent).toBe("true");
    expect(screen.getByTestId("management").textContent).toBe("true");
    for (const button of screen.getAllByRole("button", {
      name: "Close adventure tools",
    })) {
      await fireEvent.click(button);
    }
    expect(options.onClose).toHaveBeenCalledTimes(2);
  });

  it("omits phone-only commands and artwork settings when disabled", () => {
    render(AdventureFocusTools, props(false));
    expect(screen.queryByTestId("adventure-tools-mobile-controls")).toBeNull();
    expect(screen.queryByTestId("controls")).toBeNull();
    expect(screen.queryByLabelText("Illustrations")).toBeNull();
  });
});
