/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { buildAdventureBadgeView } from "generator-engine/adventure-scenario-map";
import type { AdventureScenarioDocument } from "generator-engine/adventure";
import AdventureSummaryBadges from "./AdventureSummaryBadges.svelte";

function makeDoc(
  overrides: Partial<AdventureScenarioDocument> = {},
): AdventureScenarioDocument {
  return {
    version: 1,
    prepMode: "horizon",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "One-Shot",
    tone: "Heroic & High Stakes",
    title: "The Sunken Belfry",
    summary: "Summary",
    throughline: "Throughline",
    lockedTruth: {
      coldOpen: "Cold open",
      initialSituation: "GM_CANARY_SITUATION",
      primaryObjective: "Objective",
      hiddenTruth: "GM_CANARY_TRUTH",
      villainMotive: "GM_CANARY_MOTIVE",
      midpointTurn: "GM_CANARY_MIDPOINT",
      clockSpec: {
        mode: "time",
        unit: "hours",
        length: 8,
        fastestRouteCost: 4,
        spareBudget: 4,
        delayCost: 1,
        midpointCost: 2,
        hasTravelTimes: true,
      },
      assets: [],
    },
    locations: [
      {
        id: "loc-0",
        name: "Ash Pier",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        isEntry: true,
        connectsTo: ["Lantern Gate"],
        description: "Pier",
      },
      {
        id: "loc-1",
        name: "Lantern Gate",
        act: 2,
        tier: "core",
        detailState: "horizon",
        connectsTo: ["Ash Pier", "Tide Vault"],
        description: "Gate",
        horizon: {
          hook: "GM_CANARY_HORIZON_HOOK",
          stakes: "GM_CANARY_HORIZON_STAKES",
          factionOwner: "GM_CANARY_HORIZON_FACTION",
        },
      },
      {
        id: "loc-2",
        name: "Tide Vault",
        act: 3,
        tier: "crucible",
        detailState: "detailed",
        isCrucible: true,
        gatedBy: "Brass Tide-Key",
        connectsTo: ["Lantern Gate"],
        description: "Vault",
      },
    ],
    npcs: [],
    threats: [],
    discoveries: [
      {
        id: "clue-0",
        title: "Wax Charter",
        act: 1,
        detailState: "detailed",
        text: "GM_CANARY_CLUE_PROSE",
        foundAt: ["Ash Pier"],
        opens: "Tide Vault",
        involves: [],
        foreshadowsMidpoint: true,
      },
    ],
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: [],
    hooks: [],
    graph: { nodes: [], edges: [] },
    playUpdates: [],
    ...overrides,
  };
}

describe("AdventureSummaryBadges (#6421)", () => {
  it("renders clock, locations, and discoveries groups without midpointCost or GM spoilers", () => {
    const badges = buildAdventureBadgeView({ adventureScenario: makeDoc() });
    const { container } = render(AdventureSummaryBadges, { props: { badges } });

    const clock = container.querySelector(
      '[data-adventure-badge-group="clock"]',
    )!;
    const locs = container.querySelector(
      '[data-adventure-badge-group="locations"]',
    )!;
    const discs = container.querySelector(
      '[data-adventure-badge-group="discoveries"]',
    )!;

    expect(clock.textContent).toContain("Time");
    expect(clock.textContent).toContain("Length: 8 hours");
    expect(clock.textContent).toContain("Fastest route: 4 hours");
    expect(clock.textContent).not.toContain("Midpoint");

    expect(locs.textContent).toContain("Ash Pier");
    expect(locs.textContent).toContain("Entry");
    expect(locs.textContent).toContain("Horizon");
    expect(locs.textContent).toContain("Gated by: Brass Tide-Key");
    expect(locs.textContent).toContain("Connects to: Ash Pier, Tide Vault");

    expect(discs.textContent).toContain("Wax Charter");
    expect(discs.textContent).toContain("Found at: Ash Pier");
    expect(discs.textContent).toContain("Opens: Tide Vault");

    for (const canary of [
      "GM_CANARY_SITUATION",
      "GM_CANARY_TRUTH",
      "GM_CANARY_MOTIVE",
      "GM_CANARY_MIDPOINT",
      "GM_CANARY_HORIZON_HOOK",
      "GM_CANARY_HORIZON_STAKES",
      "GM_CANARY_HORIZON_FACTION",
      "GM_CANARY_CLUE_PROSE",
    ]) {
      expect(container.innerHTML).not.toContain(canary);
    }
  });

  it("omits Fastest route for local clocks and travel costs for event clocks", () => {
    const localDoc = makeDoc();
    localDoc.lockedTruth.clockSpec = {
      mode: "time",
      unit: "days",
      length: 5,
      local: true,
      spareBudget: 5,
      hasTravelTimes: false,
    };
    const { container, rerender } = render(AdventureSummaryBadges, {
      props: {
        badges: buildAdventureBadgeView({ adventureScenario: localDoc }),
      },
    });
    const localClock = container.querySelector(
      '[data-adventure-badge-group="clock"]',
    )!;
    expect(localClock.textContent).toContain("Local");
    expect(localClock.textContent).not.toContain("Fastest route");

    const eventDoc = makeDoc();
    eventDoc.lockedTruth.clockSpec = {
      mode: "events",
      steps: 4,
      movedBy: "each bell strike",
      hasTravelTimes: false,
    };
    rerender({
      badges: buildAdventureBadgeView({ adventureScenario: eventDoc }),
    });
    const eventClock = container.querySelector(
      '[data-adventure-badge-group="clock"]',
    )!;
    expect(eventClock.textContent).toContain("Events");
    expect(eventClock.textContent).toContain("No travel cost");
    expect(eventClock.textContent).toContain("Trigger: each bell strike");
  });

  it("hides completely when badges is null", () => {
    render(AdventureSummaryBadges, { props: { badges: null } });
    expect(screen.queryByTestId("adventure-summary-badges")).toBeNull();
  });

  it("renders only requested groups and emits nothing when the requested group is empty", () => {
    const badges = buildAdventureBadgeView({ adventureScenario: makeDoc() })!;
    const { container, rerender } = render(AdventureSummaryBadges, {
      props: { badges, groups: ["clock"] },
    });

    expect(
      container.querySelector('[data-adventure-badge-group="clock"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-adventure-badge-group="locations"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-adventure-badge-group="discoveries"]'),
    ).toBeNull();

    rerender({
      badges: { ...badges, clock: null },
      groups: ["clock"],
    });
    expect(screen.queryByTestId("adventure-summary-badges")).toBeNull();
  });
});
