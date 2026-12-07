/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ActivityBar from "./ActivityBar.svelte";
import { page } from "$app/state";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";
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
    guidedModeStore.setGuidedMode(false);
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

    it("renders the help button last in the Utilities group at the foot of the rail", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "true");
      render(ActivityBar);

      const utilities = screen.getByTestId("rail-group-utility");
      expect(utilities.parentElement!.className).toContain("mt-auto");
      expect(utilities.lastElementChild).toBe(
        screen.getByTestId("help-assistant-button"),
      );
    });

    it("toggles the help assistant when clicked", async () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "true");
      render(ActivityBar);

      const button = screen.getByTestId("help-assistant-button");
      expect(helpAssistant.isOpen).toBe(false);

      await fireEvent.click(button);
      await vi.dynamicImportSettled();
      expect(helpAssistant.isOpen).toBe(true);

      await fireEvent.click(button);
      await vi.dynamicImportSettled();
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

    it("keeps Cif's place when AI is disabled, and opens the list that says why", async () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "true");
      discoveryPolicyStore.aiDisabled = true;
      render(ActivityBar);

      const button = screen.getByRole("button", {
        name: "Cif (off because AI is disabled)",
      });
      await fireEvent.click(button);

      expect(modalUIStore.showUtilities).toBe(true);
      expect(helpAssistant.isOpen).toBe(false);
      modalUIStore.closeUtilities();
    });

    it("does not render when feature flag is off (negative)", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "");
      render(ActivityBar);

      expect(screen.queryByTestId("help-assistant-button")).toBeNull();
    });

    it("has no Cif button with the flag off and AI disabled (negative)", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "");
      discoveryPolicyStore.aiDisabled = true;
      render(ActivityBar);

      expect(screen.queryByTestId("help-assistant-button")).toBeNull();
    });
  });

  describe("grouped by activity (#5460)", () => {
    afterEach(() => vi.unstubAllEnvs());

    const rail = () =>
      screen.queryAllByRole("group").map((group) => ({
        name: group.getAttribute("aria-label"),
        ids: [...group.querySelectorAll("[data-testid^='activity-bar-']")].map(
          (el) => el.getAttribute("data-testid")!.replace("activity-bar-", ""),
        ),
      }));

    it("shows a GM the four groups in order", () => {
      render(ActivityBar);

      expect(rail()).toEqual([
        {
          name: "World",
          ids: [
            "graph",
            "map",
            "canvas",
            "timeline",
            "table",
            "explorer",
            "oracle",
          ],
        },
        { name: "Prepare", ids: ["random", "generators"] },
        { name: "Play", ids: ["adventure", "session-journal"] },
        {
          name: "Utilities",
          ids: ["explore", "shelf", "quicknote", "guest-chat", "patreon"],
        },
      ]);
    });

    it("gives guests only what they have, with no empty group", () => {
      vi.stubEnv("VITE_HELP_ASSISTANT", "");
      sessionModeStore.isGuestMode = true;
      discoveryPolicyStore.aiDisabled = true;
      render(ActivityBar);

      expect(rail().slice(1)).toEqual([
        { name: "Prepare", ids: ["random"] },
        { name: "Play", ids: ["adventure"] },
        { name: "Utilities", ids: ["explore", "guest-chat", "patreon"] },
      ]);
    });

    it("names every item for tooltips and assistive technology", () => {
      render(ActivityBar);

      const controls = screen
        .getByTestId("activity-bar")
        .querySelectorAll("a, button");
      for (const control of controls) {
        expect(control.getAttribute("aria-label")).toBeTruthy();
        expect(control.getAttribute("title")).toBeTruthy();
        expect(control.textContent?.trim()).toBe("");
      }
    });

    it("marks the current view, and says whether a panel is open", () => {
      (page.url as any).pathname = "/map";
      layoutUIStore.activeSidebarTool = "oracle";
      render(ActivityBar);

      const get = (id: string) => screen.getByTestId(`activity-bar-${id}`);
      expect(get("map").getAttribute("aria-current")).toBe("page");
      expect(get("graph").hasAttribute("aria-current")).toBe(false);
      expect(get("oracle").getAttribute("aria-pressed")).toBe("true");
      expect(get("explorer").getAttribute("aria-pressed")).toBe("false");
    });
  });

  describe("Guided Mode core rail (#5622)", () => {
    beforeEach(() => {
      guidedModeStore.setGuidedMode(true);
    });

    it("renders the 5 icon-only core tools in order plus More button with accessible labels and tooltips", () => {
      render(ActivityBar);

      const bar = screen.getByTestId("activity-bar");
      expect(bar.getAttribute("data-guided")).toBe("true");
      expect(bar.className).toContain("w-14");

      const coreGroup = screen.getByTestId("rail-group-guided-core");
      const items = [
        ...coreGroup.querySelectorAll("[data-testid^='activity-bar-']"),
      ];
      expect(
        items.map((el) => ({
          id: el.getAttribute("data-testid")!.replace("activity-bar-", ""),
          ariaLabel: el.getAttribute("aria-label"),
          hasTitle: Boolean(el.getAttribute("title")),
          text: el.textContent?.trim(),
        })),
      ).toEqual([
        { id: "graph", ariaLabel: "Graph", hasTitle: true, text: "" },
        { id: "table", ariaLabel: "Table", hasTitle: true, text: "" },
        { id: "map", ariaLabel: "Map", hasTitle: true, text: "" },
        { id: "adventure", ariaLabel: "Play", hasTitle: true, text: "" },
        { id: "oracle", ariaLabel: "Oracle", hasTitle: true, text: "" },
      ]);

      const more = screen.getByTestId("activity-bar-more");
      expect(more.textContent?.trim()).toBe("");
      expect(more.getAttribute("aria-label")).toContain("Full Toolbox");
      expect(more.getAttribute("title")).toContain("Full Toolbox");
    });

    it("hides non-core items while in Guided Mode (negative)", () => {
      render(ActivityBar);

      expect(screen.queryByTestId("activity-bar-canvas")).toBeNull();
      expect(screen.queryByTestId("activity-bar-timeline")).toBeNull();
      expect(screen.queryByTestId("activity-bar-explorer")).toBeNull();
      expect(screen.queryByTestId("activity-bar-random")).toBeNull();
      expect(screen.queryByTestId("activity-bar-generators")).toBeNull();
      expect(screen.queryByTestId("activity-bar-shelf")).toBeNull();
      expect(screen.queryByTestId("activity-bar-quicknote")).toBeNull();
      expect(screen.queryByTestId("rail-group-world")).toBeNull();
    });

    it("opens the Oracle sidebar when Oracle is clicked in Guided Mode", async () => {
      render(ActivityBar);

      await fireEvent.click(screen.getByTestId("activity-bar-oracle"));

      expect(layoutUIStore.toggleSidebarTool).toHaveBeenCalledWith("oracle");
    });

    it("exits Guided Mode and reveals the full rail when More is clicked", async () => {
      render(ActivityBar);

      await fireEvent.click(screen.getByTestId("activity-bar-more"));

      expect(guidedModeStore.isGuidedMode).toBe(false);
      expect(screen.queryByTestId("rail-group-guided-core")).toBeNull();
      expect(screen.queryByTestId("activity-bar-more")).toBeNull();
      expect(screen.getByTestId("rail-group-world")).toBeDefined();
      expect(screen.getByTestId("activity-bar-canvas")).toBeDefined();
      expect(screen.getByTestId("activity-bar-generators")).toBeDefined();
    });

    it("renders a one-click Patreon support link in both Guided Mode and Full Toolbox", async () => {
      render(ActivityBar);

      const guidedPatreon = screen.getByTestId("activity-bar-patreon");
      expect(guidedPatreon.getAttribute("href")).toMatch(/patreon\.com/i);
      expect(guidedPatreon.getAttribute("target")).toBe("_blank");
      expect(guidedPatreon.getAttribute("rel")).toBe("noopener noreferrer");
      expect(guidedPatreon.getAttribute("aria-label")).toBe(
        "Support Codex Cryptica on Patreon",
      );

      await fireEvent.click(screen.getByTestId("activity-bar-more"));

      const fullPatreon = screen.getByTestId("activity-bar-patreon");
      expect(fullPatreon.getAttribute("href")).toMatch(/patreon\.com/i);
      expect(fullPatreon.getAttribute("target")).toBe("_blank");
    });
  });
});
