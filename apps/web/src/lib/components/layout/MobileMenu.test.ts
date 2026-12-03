/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MobileMenu from "./MobileMenu.svelte";
import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { goToFrontPage } from "./app-header-actions";

// jsdom has no Web Animations API, which Svelte's transitions drive. The
// drawer's open and close behaviour is the subject here, not its animation.
vi.mock("svelte/transition", async (importOriginal) => ({
  ...(await importOriginal<typeof import("svelte/transition")>()),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("./app-header-actions", () => ({ goToFrontPage: vi.fn() }));

vi.mock("#lib/config/index.js", () => ({
  PATREON_URL: "https://patreon.com/EspenE",
}));

vi.mock("#lib/components/VaultControls.svelte", () => ({
  default: function VaultControlsMock() {
    return {};
  },
}));

describe("MobileMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    guidedModeStore.setGuidedMode(true);
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
  });

  describe("trimmed drawer (#5458)", () => {
    afterEach(() => {
      sessionModeStore.isGuestMode = false;
      sessionModeStore.guestUsername = null;
    });

    it.each([
      "graph",
      "map",
      "adventure",
      "random",
      "generators",
      "shelf",
      "quicknote",
      "session-journal",
      "guest-chat",
    ])("no longer lists %s, which has a home in the bar", (id) => {
      render(MobileMenu, { isOpen: true });

      expect(screen.queryByTestId(`mobile-menu-${id}`)).toBeNull();
    });

    it("no longer repeats Settings, Help or Explore", () => {
      render(MobileMenu, { isOpen: true });

      for (const name of ["Settings", "Help", "Explore"]) {
        expect(screen.queryByRole("button", { name })).toBeNull();
        expect(screen.queryByRole("link", { name })).toBeNull();
      }
    });

    it("keeps the front page and legal links", () => {
      render(MobileMenu, { isOpen: true });

      expect(screen.getByTestId("mobile-menu-front-page")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Privacy" })).toBeTruthy();
      expect(screen.getByRole("link", { name: "Terms" })).toBeTruthy();
    });

    it("opens the front page and closes behind it", async () => {
      render(MobileMenu, { isOpen: true });

      await fireEvent.click(screen.getByTestId("mobile-menu-front-page"));

      expect(goToFrontPage).toHaveBeenCalledOnce();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("offers a live player no way off the session page (negative)", () => {
      sessionModeStore.isGuestMode = true;
      sessionModeStore.guestUsername = "Rin";

      render(MobileMenu, { isOpen: true });

      expect(screen.queryByTestId("mobile-menu-front-page")).toBeNull();
    });
  });

  it("exposes a Guided Mode toggle so mobile users can switch modes", () => {
    render(MobileMenu, { isOpen: true });

    const toggle = screen.getByTestId("guided-mode-toggle");
    expect(toggle).toBeTruthy();
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});
