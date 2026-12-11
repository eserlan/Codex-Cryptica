/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$app/environment", () => ({
  browser: true,
  building: false,
}));

vi.mock("$app/navigation", () => ({
  goto: vi.fn(),
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/state", () => ({
  page: {
    url: new URL("https://example.com/map?shareId=p2p-guest-123&view=map"),
  },
}));

let capturedOnGraphData: ((graph: unknown) => void) | null = null;
let capturedOnShareEnded: (() => void) | null = null;

vi.mock("#lib/cloud-bridge/p2p/guest-service.js", () => ({
  p2pGuestService: {
    connectToHost: vi.fn((...args: any[]) => {
      capturedOnGraphData = args[1];
      capturedOnShareEnded = args[8];
      return new Promise(() => {});
    }),
    leaveSession: vi.fn(),
    updateGuestStatus: vi.fn(),
  },
}));

import GuestSessionBootstrap from "./GuestSessionBootstrap.svelte";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

describe("GuestSessionBootstrap", () => {
  beforeEach(() => {
    window.localStorage.clear();
    sessionModeStore.guestUsername = null;
    sessionModeStore.isGuestMode = false;
    capturedOnGraphData = null;
    capturedOnShareEnded = null;
  });

  it("shows the guest login modal when opening a shared map link", () => {
    render(GuestSessionBootstrap);

    expect(screen.getByText("Shared Campaign")).toBeTruthy();
    expect(screen.getByRole("button", { name: "JOIN" })).toBeTruthy();
  });

  it("normalizes entity ids and _path when syncing a valid graph payload", async () => {
    sessionModeStore.guestUsername = "Tester";
    render(GuestSessionBootstrap);

    expect(capturedOnGraphData).toBeTruthy();

    capturedOnGraphData?.({
      entities: {
        "entity-1": { title: "Foo", _path: "root/entity-1" },
        "entity-2": { title: "Bar", _path: ["root", "entity-2"] },
      },
    });

    expect(vault.repository.entities["entity-1"]).toMatchObject({
      id: "entity-1",
      title: "Foo",
      _path: ["root/entity-1"],
    });
    expect(vault.repository.entities["entity-2"]).toMatchObject({
      id: "entity-2",
      title: "Bar",
      _path: ["root", "entity-2"],
    });
    expect(vault.status).toBe("idle");
  });

  it("sets an error state instead of clearing the vault on a malformed graph payload", async () => {
    sessionModeStore.guestUsername = "Tester";
    render(GuestSessionBootstrap);

    vault.repository.entities = {
      "existing-entity": { id: "existing-entity", title: "Existing" },
    } as unknown as typeof vault.repository.entities;

    capturedOnGraphData?.({});

    expect(vault.status).toBe("error");
    expect(vault.errorMessage).toBeTruthy();
    expect(vault.repository.entities["existing-entity"]).toBeTruthy();
  });

  it("drops the shared world and says so when the GM ends the session", async () => {
    sessionModeStore.guestUsername = "Tester";
    render(GuestSessionBootstrap);
    capturedOnGraphData?.({
      entities: { "entity-1": { title: "Foo" } },
    });
    vault.selectedEntityId = "entity-1";
    expect(capturedOnShareEnded).toBeTypeOf("function");

    capturedOnShareEnded?.();

    const heading = await screen.findByRole("heading", {
      name: "The GM ended this live session",
    });
    await vi.waitFor(() => expect(document.activeElement).toBe(heading));
    // A modal dialog that traps focus, so the app behind it cannot be reached.
    expect(
      screen
        .getByRole("dialog", { name: "The GM ended this live session" })
        .getAttribute("aria-modal"),
    ).toBe("true");
    expect(vault.repository.entities).toEqual({});
    expect(vault.selectedEntityId).toBeNull();
  });
});
