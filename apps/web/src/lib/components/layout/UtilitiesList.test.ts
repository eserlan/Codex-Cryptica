/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import UtilitiesList from "./UtilitiesList.svelte";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { helpAssistant } from "#lib/stores/help-assistant/help-runtime.js";

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "default" } },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => `/${p.replace(/^\//, "")}`,
  resolve: (route: string) => route.replace(/\/\([^)]+\)/g, "") || "/",
}));

describe("UtilitiesList (#5459)", () => {
  let opener: HTMLButtonElement;

  beforeEach(() => {
    vi.stubEnv("VITE_HELP_ASSISTANT", "true");
    sessionModeStore.isGuestMode = false;
    discoveryPolicyStore.aiDisabled = false;
    opener = document.createElement("button");
    opener.dataset.testid = "activity-bar-utilities";
    document.body.append(opener);
    modalUIStore.openUtilities();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    opener.remove();
    discoveryPolicyStore.aiDisabled = false;
    modalUIStore.closeUtilities();
    modalUIStore.closeSettings();
    helpAssistant.close();
  });

  it("is a labelled dialog whose rows carry visible text", () => {
    render(UtilitiesList);

    expect(screen.getByRole("dialog", { name: "Utilities" })).toBeDefined();
    // Counted as a dialog, so the app behind it is made inert.
    expect(modalUIStore.isAnyModalOpen).toBe(true);
    expect(screen.getByTestId("utility-settings").textContent).toContain(
      "Settings",
    );
  });

  it("keeps the interactive row boundary distinct in default and hover states", () => {
    render(UtilitiesList);
    const settings = screen.getByTestId("utility-settings");

    expect(settings.className).toContain("border-chrome-muted");
    expect(settings.className).toContain("hover:border-chrome-muted");
    expect(settings.className).not.toContain("border-chrome-border");
    expect(settings.className).not.toContain("hover:border-chrome-accent");
  });

  it("closes first, then runs the chosen action", async () => {
    render(UtilitiesList);
    await fireEvent.click(screen.getByTestId("utility-settings"));

    expect(modalUIStore.showUtilities).toBe(false);
    expect(modalUIStore.showSettings).toBe(true);
  });

  it.each([
    ["Escape", () => fireEvent.keyDown(window, { key: "Escape" })],
    [
      "the close button",
      () => fireEvent.click(screen.getByLabelText("Close Utilities")),
    ],
    [
      "the backdrop",
      () => fireEvent.click(screen.getByTestId("utilities-backdrop")),
    ],
  ])("closes on %s and returns focus to the opener", async (_name, act) => {
    render(UtilitiesList);
    await act();

    expect(modalUIStore.showUtilities).toBe(false);
    expect(modalUIStore.showSettings).toBe(false);
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("shows Cif's reason as text that cannot be activated when AI is off", async () => {
    discoveryPolicyStore.aiDisabled = true;
    render(UtilitiesList);
    const cif = screen.getByTestId("utility-cif");

    expect(cif.textContent).toContain(
      "Off because AI is disabled. Help still works.",
    );
    expect(cif.querySelector("button, a")).toBeNull();
    expect(cif.closest("button, a")).toBeNull();
    await fireEvent.click(cif);
    expect(modalUIStore.showUtilities).toBe(true);
    expect(helpAssistant.isOpen).toBe(false);
  });
});
