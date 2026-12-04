/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppFooter from "./AppFooter.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/config/index.js", () => ({
  PATREON_URL: "https://patreon.com/codexcryptica",
}));

describe("AppFooter", () => {
  beforeEach(() => {
    modalUIStore.showSettings = false;
    modalUIStore.activeSettingsTab = "vault";
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
  });

  it.each([
    ["a GM", false, null, true],
    ["a published visitor", true, null, true],
    ["a live player", true, "Rin", false],
  ])(
    "decides the same-tab links for %s (#5513)",
    (_who, guestMode, username, shown) => {
      sessionModeStore.isGuestMode = guestMode;
      sessionModeStore.guestUsername = username;
      render(AppFooter);

      for (const name of ["Generators", "Explore"]) {
        expect(screen.queryByRole("link", { name }) !== null, name).toBe(shown);
      }
      // These open a modal or a new tab, so everyone keeps them.
      expect(screen.getByRole("button", { name: "Help" })).toBeTruthy();
      for (const name of [
        "Support Codex Cryptica on Patreon",
        "Privacy",
        "Terms",
      ]) {
        expect(screen.getByRole("link", { name }).getAttribute("target")).toBe(
          "_blank",
        );
      }
    },
  );

  it("renders the lightweight footer links", () => {
    render(AppFooter);

    expect(screen.getByTestId("app-footer")).toBeTruthy();
    const patreonLink = screen.getByRole("link", {
      name: "Support Codex Cryptica on Patreon",
    });
    expect(patreonLink.getAttribute("href")).toBe(
      "https://patreon.com/codexcryptica",
    );
    expect(screen.getByRole("link", { name: "Generators" })).toBeTruthy();
    const generatorsLink = screen.getByRole("link", { name: "Generators" });
    expect(generatorsLink.getAttribute("href")).toBe("/generators");
    expect(screen.getByRole("link", { name: "Explore" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Privacy" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Terms" })).toBeTruthy();
  });

  it("does not duplicate discovery destinations already available from Explore", () => {
    render(AppFooter);

    expect(screen.queryByRole("link", { name: "Discord" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Tools" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Examples" })).toBeNull();
  });

  it("links Explore to the site directory page", () => {
    render(AppFooter);

    const exploreLink = screen.getByRole("link", { name: "Explore" });
    expect(exploreLink.getAttribute("href")).toBe("/explore");
  });

  it("opens Help settings when clicking the Help button", async () => {
    render(AppFooter);

    const helpBtn = screen.getByRole("button", { name: "Help" });
    await fireEvent.click(helpBtn);

    expect(modalUIStore.showSettings).toBe(true);
    expect(modalUIStore.activeSettingsTab).toBe("help");
  });
});
