/** @vitest-environment jsdom */

import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, expect, it, beforeEach } from "vitest";
import GuidedModeToggle from "./GuidedModeToggle.svelte";
import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";

describe("GuidedModeToggle", () => {
  beforeEach(() => {
    guidedModeStore.setGuidedMode(true);
  });

  it("reflects the current Guided Mode state", async () => {
    render(GuidedModeToggle);
    const toggle = await screen.findByTestId("guided-mode-toggle");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });

  it("toggles Guided Mode instantly and non-destructively when clicked", async () => {
    render(GuidedModeToggle);
    const toggle = await screen.findByTestId("guided-mode-toggle");

    await fireEvent.click(toggle);
    expect(guidedModeStore.isGuidedMode).toBe(false);
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    await fireEvent.click(toggle);
    expect(guidedModeStore.isGuidedMode).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });

  it("uses neutral chrome styling rather than a primary-filled button in both modes", async () => {
    render(GuidedModeToggle);
    const toggle = await screen.findByTestId("guided-mode-toggle");

    expect(toggle.className).toContain("bg-chrome-bg");
    expect(toggle.className).toContain("border-chrome-muted");
    expect(toggle.innerHTML).toContain("ring-chrome-muted");
    expect(toggle.className).not.toContain("bg-theme-primary");
    expect(toggle.innerHTML).not.toContain("bg-theme-primary");
    expect(toggle.innerHTML).not.toContain("bg-chrome-accent");

    await fireEvent.click(toggle);
    expect(toggle.innerHTML).not.toContain("bg-theme-primary");
    expect(toggle.innerHTML).not.toContain("bg-chrome-accent");
  });
});
