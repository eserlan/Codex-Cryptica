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

  it("is the desktop rail only: phones have their own bar (#5458)", () => {
    render(ActivityBar);

    const bar = screen.getByTestId("activity-bar");
    expect(bar.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(bar.className).toContain("md:flex");
    expect(screen.queryByTestId("activity-bar-utilities")).toBeNull();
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
      expect(bottom.className).toContain("mt-auto");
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
});
