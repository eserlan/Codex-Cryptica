/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ShellToggle from "./ShellToggle.svelte";
import { mapControlsUIStore } from "#lib/stores/ui/map-controls-ui.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

const { mapSession, mapStore } = vi.hoisted(() => ({
  mapSession: { vttEnabled: true },
  mapStore: { activeMap: { id: "keep" } as { id: string } | null },
}));

vi.mock("#lib/stores/map-session.svelte.js", () => ({ mapSession }));
vi.mock("#lib/stores/map.svelte.js", () => ({ mapStore }));

describe("ShellToggle (#5462)", () => {
  beforeEach(() => {
    mapSession.vttEnabled = true;
    mapStore.activeMap = { id: "keep" };
    sessionModeStore.isGuestMode = false;
    mapControlsUIStore.maximized = false;
  });

  it("hides the interface and brings it back from the same button", async () => {
    render(ShellToggle);
    const button = screen.getByRole("button", { name: "Hide interface" });

    await fireEvent.click(button);
    expect(mapControlsUIStore.maximized).toBe(true);
    expect(button.getAttribute("aria-label")).toBe("Show interface");
    expect(button.getAttribute("title")).toBe("Show interface");

    await fireEvent.click(button);
    expect(mapControlsUIStore.maximized).toBe(false);
    expect(button.getAttribute("aria-label")).toBe("Hide interface");
    expect(button.textContent?.trim()).toBe("");
  });

  it.each([
    ["a guest", { guest: true, vtt: true, map: true }],
    ["a GM outside a session", { guest: false, vtt: false, map: true }],
    ["a session with no map open", { guest: false, vtt: true, map: false }],
  ])("offers %s nothing", (_who, { guest, vtt, map }) => {
    sessionModeStore.isGuestMode = guest;
    mapSession.vttEnabled = vtt;
    mapStore.activeMap = map ? { id: "keep" } : null;

    render(ShellToggle);

    expect(screen.queryByRole("button")).toBeNull();
  });
});
