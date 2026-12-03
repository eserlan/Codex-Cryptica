/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PrepareHub from "./PrepareHub.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "default" } },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => `/${p.replace(/^\//, "")}`,
  resolve: (route: string) => route.replace(/\/\([^)]+\)/g, "") || "/",
}));

describe("PrepareHub (#5458)", () => {
  let opener: HTMLButtonElement;

  beforeEach(() => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    opener = document.createElement("button");
    opener.dataset.testid = "phone-bar-prepare";
    document.body.append(opener);
    modalUIStore.openPrepare();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    opener.remove();
    modalUIStore.closePrepare();
    modalUIStore.closeSettings();
  });

  it("is a labelled dialog that makes the app behind it inert", () => {
    render(PrepareHub);

    expect(screen.getByRole("dialog", { name: "Prepare" })).toBeDefined();
    expect(modalUIStore.isAnyModalOpen).toBe(true);
    expect(screen.getByTestId("prepare-tables").textContent).toContain(
      "Random tables and decks",
    );
  });

  it("closes before running the chosen row", async () => {
    render(PrepareHub);

    await fireEvent.click(screen.getByTestId("prepare-templates"));

    expect(modalUIStore.showPrepare).toBe(false);
    expect(modalUIStore.activeSettingsTab).toBe("templates");
  });

  it.each([
    ["Escape", () => fireEvent.keyDown(window, { key: "Escape" })],
    [
      "the close button",
      () => fireEvent.click(screen.getByLabelText("Close Prepare")),
    ],
    [
      "the backdrop",
      () => fireEvent.click(screen.getByTestId("prepare-backdrop")),
    ],
  ])("closes on %s and returns focus to Prepare", async (_how, close) => {
    render(PrepareHub);

    await close();

    expect(modalUIStore.showPrepare).toBe(false);
    expect(modalUIStore.showSettings).toBe(false);
    expect(document.activeElement).toBe(opener);
  });
});
