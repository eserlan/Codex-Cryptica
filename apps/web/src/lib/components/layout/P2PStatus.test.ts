/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  p2pHost: {
    isHosting: false,
    state: {
      status: "idle",
      latencyMs: -1,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    },
  },
  p2pGuestService: {
    state: {
      status: "idle",
      latencyMs: -1,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    },
  },
  sessionModeStore: { isGuestMode: false },
  soloPlayGuard: { requestShare: vi.fn() },
}));

vi.mock("#lib/cloud-bridge/p2p/host-service.svelte.js", () => ({
  p2pHost: mocks.p2pHost,
}));
vi.mock("#lib/cloud-bridge/p2p/guest-service.js", () => ({
  p2pGuestService: mocks.p2pGuestService,
}));
vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: mocks.sessionModeStore,
}));
vi.mock("#lib/stores/ui/solo-play-state.svelte.js", () => ({
  soloPlayGuard: mocks.soloPlayGuard,
}));

import P2PStatus from "./P2PStatus.svelte";

describe("P2PStatus", () => {
  beforeEach(() => {
    mocks.p2pHost.isHosting = false;
    mocks.p2pHost.state = {
      status: "idle",
      latencyMs: -1,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    };
    mocks.p2pGuestService.state = {
      status: "idle",
      latencyMs: -1,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    };
    mocks.sessionModeStore.isGuestMode = false;
    mocks.soloPlayGuard.requestShare.mockClear();
  });

  it("keeps an empty status region mounted before a session starts", () => {
    render(P2PStatus);

    expect(
      screen.getByRole("status", { name: "P2P Connection Status" }).textContent,
    ).toBe("");
  });

  it("announces a connected host status to screen readers", () => {
    mocks.p2pHost.isHosting = true;
    mocks.p2pHost.state = {
      status: "connected",
      latencyMs: 42,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    };

    render(P2PStatus);

    const status = screen.getByRole("status", {
      name: "P2P Connection Status",
    });
    expect(status.textContent).toContain("P2P Connected as Host");
    expect(status.textContent).not.toContain("42ms");
  });

  it("announces a failed guest connection", () => {
    mocks.sessionModeStore.isGuestMode = true;
    mocks.p2pGuestService.state = {
      status: "failed",
      latencyMs: -1,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    };

    render(P2PStatus);

    const status = screen.getByRole("status", {
      name: "P2P Connection Status",
    });
    expect(status.textContent).toContain("P2P Connection Failed");
  });

  it("lets the host open Share from the status pill", async () => {
    mocks.p2pHost.isHosting = true;
    render(P2PStatus);

    const statusPill = screen.getByRole("button", {
      name: "Live session: show link or stop sharing",
    });
    const diagnostics = statusPill.querySelector(
      "[class*='group-focus-within:opacity-100']",
    );
    expect(diagnostics).not.toBeNull();

    await fireEvent.click(statusPill);

    expect(mocks.soloPlayGuard.requestShare).toHaveBeenCalledTimes(1);
  });

  it("gives guests a status pill, not a Share button", () => {
    mocks.sessionModeStore.isGuestMode = true;
    mocks.p2pGuestService.state = {
      status: "connected",
      latencyMs: 42,
      peerId: "guest-peer-123",
      remotePeerId: "host-peer-456",
      retryCount: 1,
    };
    render(P2PStatus);

    const guestStatus = screen.getByRole("button", {
      name: "P2P Connected as Guest (42ms): show diagnostics",
    });
    const diagnosticsId = guestStatus.getAttribute("aria-describedby");
    expect(diagnosticsId).toBeTruthy();
    const diagnostics = document.getElementById(diagnosticsId!);
    expect(diagnostics?.textContent).toContain("Status: connected");
    expect(diagnostics?.textContent).toContain("42 ms");
    expect(diagnostics?.textContent).toContain("guest-peer-123");
    expect(diagnostics?.textContent).toContain("host-peer-456");
    expect(
      guestStatus.querySelector("[class*='group-focus-within:opacity-100']"),
    ).not.toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "Live session: show link or stop sharing",
      }),
    ).toBeNull();
  });
});
