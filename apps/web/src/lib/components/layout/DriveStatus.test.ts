/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DriveStatus from "./DriveStatus.svelte";

const state = vi.hoisted(() => ({
  driveStatus: "error",
  errorMessage: "Sync failed",
  online: true,
}));

vi.mock("#lib/stores/drive.svelte.js", () => ({
  driveStore: {
    get status() {
      return state.driveStatus;
    },
    get errorMessage() {
      return state.errorMessage;
    },
  },
}));

vi.mock("#lib/stores/online.svelte.js", () => ({
  onlineStatus: {
    get current() {
      return state.online;
    },
  },
}));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: { isDemoMode: false, isGuestMode: false },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: { toggleSettings: vi.fn() },
}));

describe("DriveStatus", () => {
  beforeEach(() => {
    state.driveStatus = "error";
    state.errorMessage = "Sync failed";
    state.online = true;
  });

  it("uses the appearance-owned danger color for sync errors", () => {
    render(DriveStatus);

    expect(screen.getByTitle("Drive Error: Sync failed")).toBeTruthy();
    const icon = screen
      .getByTitle("Drive Error: Sync failed")
      .querySelector("span");
    expect(icon?.className).toContain("text-chrome-danger");
    expect(icon?.className).not.toContain("text-theme-danger");
  });
});
