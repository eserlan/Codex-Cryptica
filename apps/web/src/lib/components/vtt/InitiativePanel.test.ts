/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mapSessionMock = vi.hoisted(() => ({
  initiativeEntries: [
    {
      tokenId: "token-abc123",
      initiativeValue: 18,
      hasActed: false,
    },
  ],
  activeTokenId: "token-abc123",
  round: 3,
  tokens: {
    "token-abc123": {
      id: "token-abc123",
      name: "Mara",
      entityId: "entity-mara",
    },
  },
  advanceTurn: vi.fn(),
  setInitiativeValue: vi.fn(),
  reorderInitiative: vi.fn(),
  pingToken: vi.fn(),
  refreshPopoutSnapshot: vi.fn(),
  setSelection: vi.fn(),
  removeToken: vi.fn(),
  canAdvanceTurn: vi.fn(() => true),
  canViewToken: vi.fn(() => true),
  myPeerId: "host-peer",
}));

const mapStoreMock = vi.hoisted(() => ({
  isGMMode: true,
}));

vi.mock("#lib/stores/map-session.svelte.js", () => ({
  mapSession: mapSessionMock,
}));

vi.mock("#lib/stores/map.svelte.js", () => ({
  mapStore: mapStoreMock,
}));

import InitiativePanel from "./InitiativePanel.svelte";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

describe("InitiativePanel", () => {
  beforeEach(() => {
    mapSessionMock.initiativeEntries = [
      {
        tokenId: "token-abc123",
        initiativeValue: 18,
        hasActed: false,
      },
    ];
    mapSessionMock.activeTokenId = "token-abc123";
    mapSessionMock.round = 3;
    mapSessionMock.tokens = {
      "token-abc123": {
        id: "token-abc123",
        name: "Mara",
        entityId: "entity-mara",
      },
    };
    mapSessionMock.advanceTurn.mockReset();
    mapSessionMock.setInitiativeValue.mockReset();
    mapSessionMock.reorderInitiative.mockReset();
    mapSessionMock.pingToken.mockReset();
    mapSessionMock.refreshPopoutSnapshot.mockReset();
    mapSessionMock.setSelection.mockReset();
    mapSessionMock.removeToken.mockReset();
    mapSessionMock.canAdvanceTurn.mockReset();
    mapSessionMock.canAdvanceTurn.mockReturnValue(true);
    mapSessionMock.canViewToken.mockReset();
    mapSessionMock.canViewToken.mockReturnValue(true);
    mapSessionMock.myPeerId = "host-peer";
    mapStoreMock.isGMMode = true;
    sessionModeStore.isGuestMode = false;
  });

  it("carries a stable help target", () => {
    const { container } = render(InitiativePanel);

    expect(
      container.querySelector('[data-help-target="vtt-initiative-panel"]'),
    ).not.toBeNull();
  });

  it("hides the internal combatant id", () => {
    render(InitiativePanel);

    expect(screen.getByText("Mara")).toBeTruthy();
    expect(screen.getByText("Round 3")).toBeTruthy();
    expect(screen.getByText("Init")).toBeTruthy();
    expect(screen.queryByText("token-abc123")).toBeNull();
  });

  it("names the icon-only token actions", () => {
    render(InitiativePanel);

    expect(
      screen.getByRole("button", { name: "Ping Mara on map" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Open Mara in Zen view" }),
    ).toBeTruthy();
  });

  it("pings a combatant on double click", async () => {
    render(InitiativePanel);

    await fireEvent.dblClick(screen.getByTestId("initiative-row"));

    expect(mapSessionMock.pingToken).toHaveBeenCalledWith("token-abc123");
  });

  it("selects a combatant from the initiative list", async () => {
    render(InitiativePanel);

    await fireEvent.click(screen.getByRole("button", { name: "Mara" }));

    expect(mapSessionMock.setSelection).toHaveBeenCalledWith("token-abc123");
  });

  it("deletes a combatant on right click for GMs", async () => {
    render(InitiativePanel);

    await fireEvent.contextMenu(screen.getByRole("button", { name: "Mara" }));

    expect(mapSessionMock.removeToken).toHaveBeenCalledWith("token-abc123");
  });

  it("steps initiative with arrow keys", async () => {
    render(InitiativePanel);

    const input = screen.getByLabelText("Init");
    input.focus();

    await fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(mapSessionMock.setInitiativeValue).toHaveBeenCalledWith(
      "token-abc123",
      19,
    );

    await fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(mapSessionMock.setInitiativeValue).toHaveBeenCalledWith(
      "token-abc123",
      18,
    );
    expect(document.activeElement).toBe(input);
  });

  it("opens the initiative list in a standalone window", async () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);

    render(InitiativePanel);

    await fireEvent.click(screen.getByLabelText("Pop out initiative list"));

    expect(openSpy).toHaveBeenCalledWith(
      "/map/initiative",
      "codex-initiative",
      "width=392,height=612,menubar=no,toolbar=no,location=no,status=no",
    );

    openSpy.mockRestore();
  });

  it("disables next turn for guests who do not own the active token", () => {
    mapStoreMock.isGMMode = false;
    sessionModeStore.isGuestMode = true;
    mapSessionMock.myPeerId = "guest-2";
    mapSessionMock.canAdvanceTurn.mockReturnValue(false);

    render(InitiativePanel);

    expect(screen.getByRole("button", { name: "Next Turn" })).toHaveProperty(
      "disabled",
      true,
    );
  });
});
