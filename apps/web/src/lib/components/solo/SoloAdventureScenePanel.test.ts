/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { ArtworkDisplayService } from "#lib/services/adventure/artwork/artwork-display-service.js";
import SoloAdventureScenePanel from "./SoloAdventureScenePanel.svelte";
import type { SoloPlayerView } from "./solo-player-types.js";

const display = {
  load: vi.fn(async () => null),
} as unknown as ArtworkDisplayService;

function place(name: string) {
  return {
    npcs: [],
    monsters: [],
    location: {
      id: name,
      kind: "location" as const,
      name,
      alt: `A view of ${name}`,
      title: name,
      selection: {
        kind: "catalogue",
        subjectKey: `location:${name}`,
        alt: `A view of ${name}`,
        asset: { provenance: { attribution: "Codex" } },
      } as never,
    },
  };
}

function view(overrides: Partial<SoloPlayerView> = {}): SoloPlayerView {
  return {
    location: "Stone Quay",
    situation: "Fog settles over the harbour.",
    clock: null,
    isUnexpandedHorizon: false,
    knownPeople: [
      {
        id: "p1",
        name: "Orin",
        aliases: [],
        linkedFactIds: [],
        presentHere: true,
      },
      {
        id: "p2",
        name: "Vesper",
        aliases: [],
        linkedFactIds: [],
        presentHere: false,
      },
    ],
    objectives: [{ id: "o1", text: "Find the bell" }],
    leads: [
      {
        id: "l1",
        source: "scenario",
        title: "Ask the ferryman",
        status: "open",
        focused: false,
      },
      {
        id: "l2",
        source: "scenario",
        title: "Search the pier",
        status: "resolved",
        focused: false,
      },
    ],
    scenarioMap: null,
    artworkByTurn: {},
    ...overrides,
  } as SoloPlayerView;
}

describe("SoloAdventureScenePanel", () => {
  it("shows where the player is, who is there and what is open", () => {
    render(SoloAdventureScenePanel, { view: view(), display });
    const panel = screen.getByRole("complementary", {
      name: "Current scene",
      hidden: true,
    });
    for (const text of [
      "Stone Quay",
      "Fog settles",
      "Orin",
      "Find the bell",
      "Ask the ferryman",
    ])
      expect(panel.textContent).toContain(text);
    expect(panel.textContent).not.toContain("Vesper");
    expect(panel.textContent).not.toContain("Search the pier");
  });

  it("pictures the current place only, never the one just left", async () => {
    const { rerender } = render(SoloAdventureScenePanel, {
      view: view({ artworkByTurn: { 1: place("Stone Quay") } }),
      display,
    });
    expect(screen.getByTestId("solo-scene-panel").textContent).toContain(
      "Stone Quay",
    );
    expect(
      screen.queryByRole("heading", { name: "Stone Quay", hidden: true }),
    ).toBeNull();

    await rerender({
      view: view({
        location: "Bell Tower",
        artworkByTurn: { 1: place("Stone Quay") },
      }),
      display,
    });
    const text = screen.getByTestId("solo-scene-panel").textContent;
    expect(text).toContain("Bell Tower");
    expect(text).not.toContain("Stone Quay");
  });

  it("falls back to the place name when illustrations are off", () => {
    render(SoloAdventureScenePanel, {
      view: view({ artworkByTurn: { 1: place("Stone Quay") } }),
      display: null,
    });
    expect(
      screen.getByRole("heading", { name: "Stone Quay", hidden: true }),
    ).toBeTruthy();
  });
});
