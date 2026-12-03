/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ActivityBar from "./ActivityBar.svelte";
import { page } from "$app/state";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { guestChatStore } from "#lib/stores/guest-chat.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { sessionJournalStore } from "#lib/stores/session-journal.svelte.js";
import { helpAssistant } from "#lib/stores/help-assistant/help-runtime.js";

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    activeTheme: { id: "default" },
  },
}));

vi.mock("$app/state", () => ({
  page: {
    url: { pathname: "/" },
  },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => `/${p.replace(/^\//, "")}`,
  resolve: (route: string) => route.replace(/\/\([^)]+\)/g, "") || "/",
}));

vi.mock("#lib/stores/guest-chat.svelte.js", () => ({
  guestChatStore: {
    showChatModal: false,
  },
}));

describe("ActivityBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    modalUIStore.closeGeneratorWorkflow();
    discoveryPolicyStore.aiDisabled = false;
    discoveryPolicyStore.connectionDiscoveryMode = "suggest";
    layoutUIStore.activeSidebarTool = "none";
    layoutUIStore.leftSidebarOpen = false;
    layoutUIStore.mainViewMode = "visualization";
    layoutUIStore.toggleSidebarTool = vi.fn();
    guestChatStore.showChatModal = false;
    sessionModeStore.isGuestMode = false;
    vault.isInitialized = true;
    vaultRegistry.activeVaultId = "vault-1";
    vault.status = "idle";
    (page.url as any).pathname = "/";
  });

  /** The accent bar only renders on the active item. */
  const isActive = (id: string) =>
    screen.getByTestId(`activity-bar-${id}`).querySelector("div") !== null;

  describe("active view", () => {
    it("keeps tables and decks in a single slot", () => {
      render(ActivityBar);

      expect(screen.getByTestId("activity-bar-random")).toBeDefined();
      expect(screen.queryByTestId("activity-bar-tables")).toBeNull();
      expect(screen.queryByTestId("activity-bar-decks")).toBeNull();
    });

    it("lights the random slot on both of the routes behind it", () => {
      (page.url as any).pathname = "/tables";
      const tables = render(ActivityBar);
      expect(isActive("random")).toBe(true);
      tables.unmount();

      (page.url as any).pathname = "/decks";
      render(ActivityBar);
      expect(isActive("random")).toBe(true);
    });

    // /tables starts with /table, and a bare prefix test lit up both (#2247).
    it("does not light the entity table on the random tables route", () => {
      (page.url as any).pathname = "/tables";

      render(ActivityBar);

      expect(isActive("table")).toBe(false);
      expect(isActive("random")).toBe(true);
    });

    it("still lights the entity table on its own route", () => {
      (page.url as any).pathname = "/table";

      render(ActivityBar);

      expect(isActive("table")).toBe(true);
      expect(isActive("random")).toBe(false);
    });

    it("ignores a trailing slash when matching", () => {
      (page.url as any).pathname = "/decks/";

      render(ActivityBar);

      expect(isActive("random")).toBe(true);
      expect(isActive("table")).toBe(false);
    });
  });

  describe("phone overflow", () => {
    const classOf = (id: string) =>
      screen.getByTestId(`activity-bar-${id}`).className;

    // The row does not wrap and every item costs viewport width, so the
    // demoted ones are hidden below `md` and reached from the menu drawer.
    it.each([
      "adventure",
      "random",
      "generators",
      "shelf",
      "quicknote",
      "session-journal",
      "guest-chat",
    ])("hides %s from the bar on a phone", (id) => {
      render(ActivityBar);

      expect(classOf(id)).toContain("hidden md:flex");
    });

    it.each(["graph", "map", "canvas", "timeline", "table", "explorer"])(
      "keeps %s in the bar on a phone",
      (id) => {
        render(ActivityBar);

        expect(classOf(id)).not.toContain("hidden");
      },
    );

    it("leaves room by keeping the phone bar under eight items", () => {
      render(ActivityBar);

      const onPhone = screen
        .getByTestId("activity-bar")
        .querySelectorAll("[data-testid^='activity-bar-']:not(.hidden)");

      expect(onPhone.length).toBeLessThanOrEqual(8);
    });

    // Belt and braces: even demoted, a narrow enough phone could still
    // overflow, and clipping with no way to scroll is what started this.
    it("lets the bar scroll rather than clip when it overflows", () => {
      render(ActivityBar);

      const bar = screen.getByTestId("activity-bar");
      expect(bar.className).toContain("overflow-x-auto");
      expect(bar.className).toContain("justify-center-safe");
    });

    // The 44px button is mostly padding around a 20px icon, so removing the
    // gap costs no visual separation between glyphs but buys 42px of width —
    // the difference between fitting a 320px phone and scrolling on one.
    it("packs the phone row edge to edge, without gaps between buttons", () => {
      render(ActivityBar);

      const bar = screen.getByTestId("activity-bar");
      expect(bar.className).toContain("gap-0 md:gap-4");
    });

    // Without this the row squashes below the 44px minimum tap target long
    // before it overflows, so the scroll above never engages.
    it("holds every item at its full size rather than letting it squash", () => {
      render(ActivityBar);

      for (const id of ["graph", "table", "explorer", "oracle"]) {
        expect(classOf(id)).toContain("shrink-0");
      }
    });
  });

  it("does not render the AI Assessment shortcut", () => {
    render(ActivityBar);
    expect(screen.queryByTestId("activity-bar-ai-assessment")).toBeNull();
  });

  it("still renders the core sidebar shortcuts", () => {
    render(ActivityBar);
    expect(screen.getByTestId("activity-bar-adventure")).toBeDefined();
    expect(screen.getByTestId("activity-bar-oracle")).toBeDefined();
    expect(screen.getByTestId("activity-bar-explorer")).toBeDefined();
    expect(screen.getByTestId("activity-bar-quicknote")).toBeDefined();
    expect(screen.getByTestId("activity-bar-generators")).toBeDefined();
  });

  it("opens the generator workflow when the Generators shortcut is clicked", async () => {
    render(ActivityBar);

    await fireEvent.click(screen.getByTestId("activity-bar-generators"));

    expect(modalUIStore.generatorWorkflow.open).toBe(true);
  });

  it("lights the Generators shortcut when the generator workflow is open", () => {
    modalUIStore.openGeneratorWorkflow();

    render(ActivityBar);

    expect(isActive("generators")).toBe(true);
  });

  it("absorbs the mobile bottom safe area into the activity bar", () => {
    render(ActivityBar);

    const activityBar = screen.getByRole("navigation", {
      name: "Activity Bar",
    });
    expect(activityBar.className).toContain(
      "pb-[env(safe-area-inset-bottom,0px)]",
    );
    expect(activityBar.className).toContain("pt-1");
    expect(activityBar.className).not.toContain("py-1");
  });

  // 4px + 44px + 4px. The padding is what gives, not the buttons: the row is
  // the last thing between a phone's content and the bottom of the screen, but
  // a tap target under 44px is a different kind of cost.
  it("stays 52px tall without shrinking its tap targets", () => {
    render(ActivityBar);

    const activityBar = screen.getByTestId("activity-bar");
    expect(activityBar.className).toContain("min-h-13");
    // min-h must not exceed the padding + button height, or it pads the bar
    // back out to whatever it says.
    expect(activityBar.className).not.toContain("min-h-14");
    expect(screen.getByTestId("activity-bar-graph").className).toContain(
      "h-11",
    );
  });

  it("opens the Oracle sidebar when the Oracle shortcut is clicked", async () => {
    render(ActivityBar);

    await fireEvent.click(screen.getByTestId("activity-bar-oracle"));

    expect(layoutUIStore.toggleSidebarTool).toHaveBeenCalledWith("oracle");
  });

  it("hides the QuickNote shortcut in guest mode", () => {
    sessionModeStore.isGuestMode = true;

    render(ActivityBar);

    expect(screen.queryByTestId("activity-bar-quicknote")).toBeNull();
    expect(screen.getByTestId("activity-bar-oracle")).toBeTruthy();
  });

  it("hides the Generators shortcut when no vault is initialized", () => {
    vault.isInitialized = false;

    render(ActivityBar);

    expect(screen.queryByTestId("activity-bar-generators")).toBeNull();
  });

  it("hides the Generators shortcut while the active vault is loading", () => {
    vault.status = "loading";

    render(ActivityBar);

    expect(screen.queryByTestId("activity-bar-generators")).toBeNull();
  });

  it("hides the Generators shortcut when there is no active vault", () => {
    vaultRegistry.activeVaultId = null;

    render(ActivityBar);

    expect(screen.queryByTestId("activity-bar-generators")).toBeNull();
  });

  it("opens the guest chat modal for guests", async () => {
    sessionModeStore.isGuestMode = true;
    layoutUIStore.leftSidebarOpen = true;

    render(ActivityBar);

    await fireEvent.click(screen.getByTestId("activity-bar-guest-chat"));

    expect(guestChatStore.showChatModal).toBe(true);
    expect(layoutUIStore.leftSidebarOpen).toBe(false);
    expect(layoutUIStore.mainViewMode).toBe("visualization");
  });

  describe("session journal indicator", () => {
    afterEach(() => vi.restoreAllMocks());

    const setState = (state: "start" | "open" | "resume") =>
      vi
        .spyOn(sessionJournalStore, "controlState", "get")
        .mockReturnValue(state);

    it.each(["open", "resume"] as const)(
      "shows an indicator while a journal is %s",
      (state) => {
        setState(state);
        render(ActivityBar);
        expect(screen.getByTestId("session-journal-indicator")).toBeTruthy();
      },
    );

    it("shows no indicator when there is no active journal (negative)", () => {
      setState("start");
      render(ActivityBar);
      expect(screen.getByTestId("activity-bar-session-journal")).toBeTruthy();
      expect(screen.queryByTestId("session-journal-indicator")).toBeNull();
    });

    it("shows neither the control nor an indicator in guest mode (negative)", () => {
      setState("open");
      sessionModeStore.isGuestMode = true;
      render(ActivityBar);
      expect(screen.queryByTestId("activity-bar-session-journal")).toBeNull();
      expect(screen.queryByTestId("session-journal-indicator")).toBeNull();
    });
  });

  describe("help assistant button at bottom of ActivityBar", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      discoveryPolicyStore.aiDisabled = false;
      helpAssistant.reset();
      helpAssistant.close();
    });

    it("renders the help button at the bottom of the rail when help assistant is available", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "true");
      render(ActivityBar);

      const bottom = screen.getByTestId("activity-bar-bottom");
      expect(bottom.className).toContain("md:mt-auto");
      const button = screen.getByTestId("help-assistant-button");
      expect(button).toBeDefined();
    });

    it("toggles the help assistant when clicked", async () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "true");
      render(ActivityBar);

      const button = screen.getByTestId("help-assistant-button");
      expect(helpAssistant.isOpen).toBe(false);

      await fireEvent.click(button);
      expect(helpAssistant.isOpen).toBe(true);

      await fireEvent.click(button);
      expect(helpAssistant.isOpen).toBe(false);
    });

    it("shows active indicator bar when help assistant is open", async () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "true");
      const { rerender } = render(ActivityBar);

      const button = screen.getByTestId("help-assistant-button");
      expect(button.querySelector(".bg-chrome-accent")).toBeNull();

      helpAssistant.open();
      await rerender({});
      expect(button.querySelector(".bg-chrome-accent")).not.toBeNull();
    });

    it("does not render when AI is disabled (negative)", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "true");
      discoveryPolicyStore.aiDisabled = true;
      render(ActivityBar);

      expect(screen.queryByTestId("help-assistant-button")).toBeNull();
      expect(screen.queryByTestId("activity-bar-bottom")).toBeNull();
    });

    it("does not render when feature flag is off (negative)", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "");
      render(ActivityBar);

      expect(screen.queryByTestId("help-assistant-button")).toBeNull();
      expect(screen.queryByTestId("activity-bar-bottom")).toBeNull();
    });
  });

  describe("Utilities button (#5459)", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      modalUIStore.closeUtilities();
    });

    it("opens the Utilities list and says so", async () => {
      render(ActivityBar);
      const button = screen.getByTestId("activity-bar-utilities");
      expect(button.getAttribute("aria-expanded")).toBe("false");

      await fireEvent.click(button);

      expect(modalUIStore.showUtilities).toBe(true);
      expect(button.getAttribute("aria-expanded")).toBe("true");
    });

    it("is a phone control, with or without Cif", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "");
      render(ActivityBar);

      expect(screen.getByTestId("activity-bar-utilities").className).toContain(
        "md:hidden",
      );
    });

    it("takes Cif's place on a phone, leaving the rail's Cif button to desktop", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "true");
      render(ActivityBar);

      const bottom = screen.getByTestId("activity-bar-bottom");
      expect(bottom.className).toMatch(/(^|\s)hidden(\s|$)/);
      expect(bottom.className).toContain("md:flex");
    });
  });
});
