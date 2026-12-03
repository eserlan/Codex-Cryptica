/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PhoneActivityBar from "./PhoneActivityBar.svelte";
import { page } from "$app/state";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { sessionJournalStore } from "#lib/stores/session-journal.svelte.js";

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "default" } },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => `/${p.replace(/^\//, "")}`,
  resolve: (route: string) => route.replace(/\/\([^)]+\)/g, "") || "/",
}));

vi.mock("$app/state", () => ({ page: { url: { pathname: "/" } } }));

describe("PhoneActivityBar (#5458)", () => {
  beforeEach(() => {
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
    modalUIStore.closePrepare();
    modalUIStore.closeUtilities();
    (page.url as any).pathname = "/";
  });
  afterEach(() => vi.restoreAllMocks());

  const slot = (id: string) => screen.getByTestId(id);

  it("is four icons with accessible names and no visible text", () => {
    render(PhoneActivityBar);
    const bar = screen.getByRole("navigation", { name: "Activities" });

    expect(bar.textContent?.trim()).toBe("");
    for (const name of ["World", "Prepare", "Play", "Utilities"]) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
    expect(bar.className).toContain("md:hidden");
  });

  it("keeps every slot at 44px or more", () => {
    render(PhoneActivityBar);

    for (const id of [
      "phone-bar-world",
      "phone-bar-prepare",
      "phone-bar-play",
      "activity-bar-utilities",
    ]) {
      expect(slot(id).className).toContain("h-11");
      expect(slot(id).className).toContain("w-16");
    }
  });

  it("announces the current activity", () => {
    (page.url as any).pathname = "/map";
    render(PhoneActivityBar);

    expect(slot("phone-bar-world").getAttribute("aria-current")).toBe("true");
    expect(slot("phone-bar-play").getAttribute("aria-current")).toBeNull();
  });

  it.each([
    ["phone-bar-prepare", () => modalUIStore.showPrepare],
    ["activity-bar-utilities", () => modalUIStore.showUtilities],
  ])("opens a panel from %s and says so", async (id, isOpen) => {
    render(PhoneActivityBar);
    expect(slot(id).getAttribute("aria-expanded")).toBe("false");

    await fireEvent.click(slot(id));

    expect(isOpen()).toBe(true);
    expect(slot(id).getAttribute("aria-expanded")).toBe("true");
  });

  it("shows a running journal on Play, and nothing otherwise", () => {
    const state = vi
      .spyOn(sessionJournalStore, "controlState", "get")
      .mockReturnValue("open");
    const running = render(PhoneActivityBar);
    expect(screen.getByTestId("session-journal-indicator")).toBeTruthy();
    expect(screen.getByLabelText("Play (a session journal is active)"));
    running.unmount();

    state.mockReturnValue("start");
    render(PhoneActivityBar);
    expect(screen.queryByTestId("session-journal-indicator")).toBeNull();
  });
});
