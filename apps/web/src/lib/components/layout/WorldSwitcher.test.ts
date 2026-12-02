/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WorldSwitcher from "./WorldSwitcher.svelte";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

const mockPage = vi.hoisted(() => ({
  url: { pathname: "/map", search: "" },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p.replace("/(app)", "") || "/",
}));

vi.mock("$app/state", () => ({ page: mockPage }));

const segments = () =>
  Array.from(
    screen.getByTestId("world-switcher").querySelectorAll("a, button"),
    (el) => el.getAttribute("data-testid"),
  );

describe("WorldSwitcher", () => {
  beforeEach(() => {
    mockPage.url = { pathname: "/map", search: "" };
    sessionModeStore.isGuestMode = false;
    discoveryPolicyStore.aiDisabled = false;
    layoutUIStore.activeSidebarTool = "none";
  });

  afterEach(() => vi.restoreAllMocks());

  it("shows the five views, then Entities and the Oracle", () => {
    render(WorldSwitcher);

    expect(segments()).toEqual(
      ["graph", "map", "canvas", "timeline", "table", "explorer", "oracle"].map(
        (id) => `world-switcher-${id}`,
      ),
    );
  });

  it("shows a visible text label on every navigation control", () => {
    render(WorldSwitcher);

    for (const [id, label] of [
      ["graph", "Graph"],
      ["map", "Map"],
      ["canvas", "Canvas"],
      ["timeline", "Timeline"],
      ["table", "Table"],
      ["explorer", "Entities"],
      ["oracle", "Oracle"],
    ]) {
      expect(screen.getByTestId(`world-switcher-${id}`).textContent).toContain(
        label,
      );
    }
  });

  it("marks only the current view with aria-current", () => {
    render(WorldSwitcher);

    const current = screen
      .getByTestId("world-switcher")
      .querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute("aria-label")).toBe("Map");
  });

  it("is absent outside World views", () => {
    mockPage.url = { pathname: "/play", search: "" };
    render(WorldSwitcher);

    expect(screen.queryByTestId("world-switcher")).toBeNull();
  });

  it("toggles the Entities panel", async () => {
    const toggle = vi
      .spyOn(layoutUIStore, "toggleSidebarTool")
      .mockImplementation(() => {});
    render(WorldSwitcher);

    await fireEvent.click(screen.getByRole("button", { name: "Entities" }));

    expect(toggle).toHaveBeenCalledWith("explorer");
  });

  it("keeps the Oracle entry and says why chat is unavailable when AI is off", () => {
    discoveryPolicyStore.aiDisabled = true;
    render(WorldSwitcher);

    expect(
      screen.getByRole("button", { name: "Oracle (AI off, chat unavailable)" }),
    ).toBeTruthy();
  });

  it("does not blame this device's AI setting for a guest's Oracle", () => {
    discoveryPolicyStore.aiDisabled = true;
    vi.spyOn(vault, "isGuest", "get").mockReturnValue(true);
    render(WorldSwitcher);

    expect(screen.getByRole("button", { name: "Oracle" })).toBeTruthy();
  });

  it("marks an open panel as pressed", () => {
    layoutUIStore.activeSidebarTool = "explorer";
    render(WorldSwitcher);

    expect(
      screen
        .getByRole("button", { name: "Entities" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Oracle" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });
});
