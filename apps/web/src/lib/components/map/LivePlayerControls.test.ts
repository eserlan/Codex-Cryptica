/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LivePlayerControls from "./LivePlayerControls.svelte";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

const { mapSession, searchStore, leave } = vi.hoisted(() => ({
  mapSession: { vttEnabled: true },
  searchStore: { open: vi.fn() },
  leave: vi.fn(),
}));

vi.mock("#lib/stores/map-session.svelte.js", () => ({ mapSession }));
vi.mock("#lib/stores/search.svelte.js", () => ({ searchStore }));
vi.mock("#lib/components/layout/leave-session.js", () => ({
  leaveLiveSession: leave,
}));
vi.mock("#lib/components/layout/leave-session", () => ({
  leaveLiveSession: leave,
}));

describe("LivePlayerControls (#5461)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mapSession.vttEnabled = true;
    sessionModeStore.isGuestMode = true;
    sessionModeStore.guestUsername = "Rin";
  });

  it("offers a live player Search and Leave on a full-screen map", async () => {
    render(LivePlayerControls);

    await fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "Leave session" }),
    );

    expect(searchStore.open).toHaveBeenCalledOnce();
    expect(leave).toHaveBeenCalledOnce();
    expect(screen.getByTestId("live-player-controls").textContent?.trim()).toBe(
      "",
    );
  });

  it.each([
    ["a GM", false, null, true],
    ["a published visitor", true, null, true],
    ["a live player while the header is shown", true, "Rin", false],
  ])("offers %s nothing", (_who, guest, name, vtt) => {
    sessionModeStore.isGuestMode = guest;
    sessionModeStore.guestUsername = name;
    mapSession.vttEnabled = vtt;

    render(LivePlayerControls);

    expect(screen.queryByTestId("live-player-controls")).toBeNull();
  });
});
