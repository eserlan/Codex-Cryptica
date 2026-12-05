/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppHeader from "./AppHeader.svelte";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/config/index.js", () => ({
  IS_STAGING: false,
}));

vi.mock("#lib/stores/search.svelte.js", () => ({
  searchStore: {
    open: vi.fn(),
    query: "",
    setQuery: vi.fn(),
  },
}));

vi.mock("../VaultControls.svelte", () => ({
  default: function VaultControlsMock() {
    return {};
  },
}));

vi.mock("./app-header-actions", () => ({
  openFrontPage: vi.fn(),
}));

describe("AppHeader", () => {
  beforeEach(() => {
    sessionModeStore.isStaging = false;
    sessionModeStore.isDemoMode = false;
    sessionModeStore.isGuestMode = false;
    guidedModeStore.setGuidedMode(true);
    modalUIStore.showSettings = false;
    modalUIStore.activeSettingsTab = "vault";
  });

  it("renders a staging banner when the staging flag is enabled", () => {
    sessionModeStore.isStaging = true;

    render(AppHeader);

    const banner = screen.getByTestId("staging-banner");
    expect(banner.textContent).toContain("Staging preview");
    expect(banner.className).not.toContain("text-meta");
    expect(banner.textContent).toContain(
      "Changes here do not affect production.",
    );
    expect(
      screen.getByText("Changes here do not affect production.").className,
    ).toContain("text-chrome-text");
  });

  it("hides the staging banner in production", () => {
    render(AppHeader);

    expect(screen.queryByTestId("staging-banner")).toBeNull();
  });

  it("includes the visible brand in the front-page button's accessible name", () => {
    render(AppHeader);

    expect(
      screen.getByRole("button", {
        name: "Codex Cryptica (CC), go to front page",
      }),
    ).toBeTruthy();
  });

  it.each([
    ["a GM", false, null, true, "Explore public worlds"],
    ["a published visitor", true, null, true, "Explore Worlds"],
    ["a live player", true, "Rin", false, null],
  ])(
    "decides the ways off the view for %s (#5513)",
    (_who, guestMode, username, brandNavigates, worldsLink) => {
      guidedModeStore.setGuidedMode(false);
      sessionModeStore.isGuestMode = guestMode;
      sessionModeStore.guestUsername = username;
      render(AppHeader);

      // The brand is always there; only for a live player is it plain text.
      const title = screen.getByTestId("header-title");
      expect(title.textContent).toContain("Codex Cryptica");
      expect(title.querySelector("button, a") !== null).toBe(brandNavigates);
      expect(
        screen.queryByRole("button", { name: /go to front page/ }) !== null,
      ).toBe(brandNavigates);
      expect(
        screen
          .queryAllByRole("link", { name: /explore.*worlds/i })
          .map((link) => link.getAttribute("href")),
      ).toEqual(worldsLink ? ["/worlds"] : []);
      if (worldsLink) {
        expect(screen.getByRole("link", { name: worldsLink })).toBeTruthy();
      }
      sessionModeStore.guestUsername = null;
    },
  );

  it("shows search controls outside guest mode", () => {
    render(AppHeader);

    expect(screen.getByTestId("search-input")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Search" })).toBeTruthy();
  });

  it("keeps the search hint short enough for a narrow field (#5523)", () => {
    render(AppHeader);

    const input = screen.getByTestId("search-input");
    expect(input.getAttribute("placeholder")).toBe("Search...");
    expect(input.getAttribute("title")).toBe(
      "Open search with Ctrl+K or Cmd+K",
    );
  });

  it("leaves the search field room below very wide screens (#5523)", () => {
    render(AppHeader);

    const wrapper =
      screen.getByTestId("search-input").parentElement!.parentElement!;
    expect(wrapper.className.split(/\s+/)).toContain("2xl:px-4");
    expect(wrapper.className.split(/\s+/)).not.toContain("lg:px-4");
  });

  it("keeps search controls visible in guest mode", () => {
    sessionModeStore.isGuestMode = true;

    const { container } = render(AppHeader);

    expect(screen.getByTestId("search-input")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Search" })).toBeTruthy();
    expect(container.textContent).toContain("Read-only guest");
    expect(
      container
        .querySelector(".bg-chrome-accent\\/15")
        ?.classList.contains("text-chrome-text"),
    ).toBe(true);
  });

  it("opens Help and legal information from the guest header", async () => {
    sessionModeStore.isGuestMode = true;

    render(AppHeader);

    await fireEvent.click(
      screen.getByRole("button", {
        name: "Open Help and legal information",
      }),
    );

    expect(modalUIStore.showSettings).toBe(true);
    expect(modalUIStore.activeSettingsTab).toBe("help");
  });

  it("keeps Help open when the guest entry is used again", async () => {
    sessionModeStore.isGuestMode = true;
    modalUIStore.openSettings("help");

    render(AppHeader);

    await fireEvent.click(
      screen.getByRole("button", {
        name: "Open Help and legal information",
      }),
    );

    expect(modalUIStore.showSettings).toBe(true);
    expect(modalUIStore.activeSettingsTab).toBe("help");
  });

  it.each([
    ["a GM", false, null, false, false],
    ["a published visitor", true, null, false, true],
    ["a live player", true, "Rin", true, false],
  ])(
    "decides the way out for %s (#5461)",
    (_who, guestMode, username, leave, exit) => {
      sessionModeStore.isGuestMode = guestMode;
      sessionModeStore.guestUsername = username;
      render(AppHeader);

      const button = screen.queryByRole("button", { name: "Leave session" });
      expect(button !== null).toBe(leave);
      // Not inside the cluster that is hidden on phones.
      expect(button?.closest(".hidden") ?? null).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Exit Guest Mode" }) !== null,
      ).toBe(exit);
      sessionModeStore.guestUsername = null;
    },
  );

  it("hides advanced toolbar utilities in Guided Mode", () => {
    render(AppHeader);

    expect(screen.queryByTestId("dice-roller-button")).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Explore public worlds" }),
    ).toBeNull();
  });

  it("restores advanced toolbar utilities in Full Toolbox mode", () => {
    guidedModeStore.setGuidedMode(false);

    render(AppHeader);

    expect(
      screen.getByRole("link", { name: "Explore public worlds" }),
    ).toBeTruthy();
  });

  // GMs roll from Play at every width (#5458). Guests keep the header button,
  // and a live player keeps it in Guided Mode too.
  it.each([
    ["a GM", false, null, false, false],
    ["a GM in Guided Mode", false, null, true, false],
    ["a published visitor", true, null, false, true],
    ["a published visitor in Guided Mode", true, null, true, false],
    ["a live player", true, "Rin", false, true],
    ["a live player in Guided Mode", true, "Rin", true, true],
  ])(
    "decides the dice button for %s (#5458)",
    (_who, guestMode, username, guided, shown) => {
      guidedModeStore.setGuidedMode(guided);
      sessionModeStore.isGuestMode = guestMode;
      sessionModeStore.guestUsername = username;
      render(AppHeader);

      const button = screen.queryByTestId("dice-roller-button");
      expect(button !== null).toBe(shown);
      expect(button?.classList.contains("md:hidden") ?? false).toBe(false);
      sessionModeStore.guestUsername = null;
    },
  );

  it.each([true, false])(
    "marks Create and Search for guided-setup highlights (Guided Mode %s)",
    (guided) => {
      guidedModeStore.setGuidedMode(guided);
      render(AppHeader);
      expect(
        screen.getByTestId("header-create-button").dataset.helpTarget,
      ).toBe("create-entry");
      expect(screen.getByTestId("search-input").dataset.helpTarget).toBe(
        "open-search",
      );
      expect(
        screen.getByTestId("mobile-search-button").dataset.helpTarget,
      ).toBe("open-search");
    },
  );

  it("keeps Create visible at every width, not only on large screens", () => {
    render(AppHeader);
    const create = screen.getByTestId("header-create-button");
    expect(create.classList.contains("hidden")).toBe(false);
    // Not inside the cluster that is hidden on phones.
    expect(create.closest(".hidden")).toBeNull();
  });

  it("keeps the Create label contrast when hovered", () => {
    render(AppHeader);
    expect(
      screen
        .getByTestId("header-create-button")
        .classList.contains("hover:brightness-110"),
    ).toBe(false);
  });

  it("opens the create menu from the header Create button", async () => {
    const open = vi
      .spyOn(modalUIStore, "openIntentCreateMenu")
      .mockImplementation(() => {});
    render(AppHeader);
    await fireEvent.click(screen.getByTestId("header-create-button"));
    expect(open).toHaveBeenCalledOnce();
    open.mockRestore();
  });

  it("offers no Create in a shared guest vault", () => {
    const isGuest = vi.spyOn(vault, "isGuest", "get").mockReturnValue(true);
    render(AppHeader);
    expect(screen.queryByTestId("header-create-button")).toBeNull();
    isGuest.mockRestore();
  });

  it("does not mark a Create button for guests", () => {
    sessionModeStore.isGuestMode = true;
    const { container } = render(AppHeader);
    expect(
      container.querySelector('[data-help-target="create-entry"]'),
    ).toBeNull();
  });

  it("defers the wide right cluster to lg while keeping Toggle menu and Settings reachable at md (#5469)", () => {
    guidedModeStore.setGuidedMode(false);
    render(AppHeader);

    const toggleMenu = screen.getByRole("button", { name: "Toggle menu" });
    expect(toggleMenu.className.split(/\s+/)).toContain("lg:hidden");
    expect(toggleMenu.className.split(/\s+/)).not.toContain("md:hidden");

    const exploreLink = screen.getByRole("link", {
      name: "Explore public worlds",
    });
    const wideCluster = exploreLink.parentElement!;
    expect(wideCluster.className.split(/\s+/)).toContain("hidden");
    expect(wideCluster.className.split(/\s+/)).toContain("lg:flex");
    expect(wideCluster.className.split(/\s+/)).not.toContain("md:flex");

    const settingsBtn = screen.getByTestId("settings-button");
    const settingsWrapper = settingsBtn.parentElement!;
    expect(settingsWrapper.className.split(/\s+/)).toContain("hidden");
    expect(settingsWrapper.className.split(/\s+/)).toContain("md:flex");
  });

  it("styles Create with the appearance-owned primary accent (#5526)", () => {
    for (const guided of [true, false]) {
      guidedModeStore.setGuidedMode(guided);
      const { container, unmount } = render(AppHeader);
      const primaryFilled = container.querySelectorAll(".bg-chrome-accent");
      expect(primaryFilled).toHaveLength(1);
      expect(primaryFilled[0].getAttribute("data-testid")).toBe(
        "header-create-button",
      );
      expect(primaryFilled[0].className).toContain("text-chrome-bg");
      unmount();
    }
  });

  it("keeps high-contrast chrome text on hover for the staging banner link (#5526)", () => {
    sessionModeStore.isStaging = true;
    try {
      render(AppHeader);
      const link = screen.getByRole("link", { name: "Open production" });
      const classes = link.className.split(/\s+/);
      expect(classes).toContain("hover:text-chrome-text");
      expect(classes).not.toContain("hover:text-chrome-accent");
    } finally {
      sessionModeStore.isStaging = false;
    }
  });
});
