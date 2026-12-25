import { describe, expect, it } from "vitest";
import type { Skeleton } from "./adventure-skeleton";
import { evaluateRouteClaim } from "./adventure-skeleton-graph";
import {
  extractRouteClaims,
  findRouteClaimMismatches,
  routeAndClockBlock,
  routeClaimHint,
  stage3RouteClaimProblems,
} from "./adventure-route-claims";

const loc = (id: string, role: Skeleton["nodes"][number]["role"], act = 2) => ({
  id,
  kind: "location" as const,
  role,
  purpose: id,
  act,
});

const baseSkeleton = (extra: Partial<Skeleton> = {}): Skeleton => ({
  shape: "hub-and-spokes",
  nodes: [
    loc("n1", "entry", 1),
    loc("n2", "waypoint"),
    loc("n3", "approach"),
    loc("n4", "objective", 3),
  ],
  links: [
    { from: "n1", to: "n2", cost: 1, twoWay: true },
    { from: "n2", to: "n3", cost: 1, twoWay: true },
    { from: "n3", to: "n4", cost: 1 },
    { from: "n1", to: "n4", cost: 4 },
  ],
  clock: { unit: "stages", length: 5, moves: "time" },
  conclusions: [{ id: "k1", statement: "Who holds the key" }],
  clues: [{ id: "c1", at: "n2", supports: "k1", foreshadowsMidpoint: true }],
  midpoint: { trigger: { kind: "action", ref: "Light the brazier" } },
  climax: { at: "n4", objectiveNeeds: "the seal" },
  ...extra,
});

describe("evaluateRouteClaim (#6301)", () => {
  it("flags missing direct route and the Gooseberry Moon indirect-through-climax trap", () => {
    const s = baseSkeleton();
    expect(evaluateRouteClaim(s, "n1", "n3", { direct: true })).toMatchObject({
      ok: false,
      issues: ["missing-route"],
    });

    // Gooseberry Moon shape: n1 (Gooseberry Green) -> n4 (Tower, climax),
    // and n4 -> n2 (Merrigold Dye-Works) as a side trip (travelLinks makes n4 <-> n2).
    const gooseberry = baseSkeleton({
      nodes: [
        loc("n1", "entry", 1),
        loc("n2", "waypoint"),
        loc("n4", "objective", 3),
      ],
      links: [
        { from: "n1", to: "n4", cost: 1 },
        { from: "n4", to: "n2", cost: 2 },
      ],
      clock: { unit: "stages", length: 3, moves: "time" },
    });
    expect(
      evaluateRouteClaim(gooseberry, "n1", "n2", {
        direct: false,
        worthTaking: true,
      }),
    ).toMatchObject({
      ok: false,
      issues: ["missing-route"],
    });
  });

  it("flags routes that exceed the clock or hit the exact deadline with zero slack", () => {
    const s = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 1 },
        { from: "n2", to: "n3", cost: 2 },
        { from: "n3", to: "n4", cost: 2 },
      ],
      clock: { unit: "stages", length: 4, moves: "time" },
    });
    expect(evaluateRouteClaim(s, "n2", "n3")).toMatchObject({
      ok: false,
      issues: ["over-clock"],
      thereCost: 1,
      claimCost: 2,
      onwardCost: 2,
      totalCost: 5,
    });

    const exact = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 1 },
        { from: "n2", to: "n3", cost: 1 },
        { from: "n3", to: "n4", cost: 2 },
      ],
      clock: { unit: "stages", length: 4, moves: "time" },
    });
    expect(evaluateRouteClaim(exact, "n2", "n3")).toMatchObject({
      ok: false,
      issues: ["over-clock"],
      totalCost: 4,
    });
  });

  it("flags a turn route slower than an already open unopposed route (waypoint and locked climax)", () => {
    const waypointDetour = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 1 },
        { from: "n2", to: "n3", cost: 2 },
        { from: "n3", to: "n4", cost: 2 },
        { from: "n2", to: "n4", cost: 1 },
      ],
      clock: { unit: "stages", length: 8, moves: "time" },
    });
    expect(
      evaluateRouteClaim(waypointDetour, "n2", "n3", {
        direct: true,
        worthTaking: true,
      }),
    ).toMatchObject({
      ok: false,
      issues: ["slower-than-unopposed"],
      claimCost: 2,
      onwardCost: 2,
      unopposedCost: 1,
    });

    const lockedIntoClimax = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 1 },
        { from: "n2", to: "n4", cost: 3, gatedBy: "c1" },
        { from: "n2", to: "n3", cost: 1 },
        { from: "n3", to: "n4", cost: 1 },
      ],
      clock: { unit: "stages", length: 8, moves: "time" },
    });
    expect(
      evaluateRouteClaim(lockedIntoClimax, "n2", "n4", {
        direct: true,
        worthTaking: true,
      }),
    ).toMatchObject({
      ok: false,
      issues: ["slower-than-unopposed"],
      claimCost: 3,
      onwardCost: 0,
      unopposedCost: 2,
    });

    // Equal cost is not strictly slower; worthTaking: false skips the check.
    const equalCost = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 1 },
        { from: "n2", to: "n3", cost: 1 },
        { from: "n3", to: "n4", cost: 1 },
        { from: "n2", to: "n4", cost: 2 },
      ],
      clock: { unit: "stages", length: 8, moves: "time" },
    });
    expect(
      evaluateRouteClaim(equalCost, "n2", "n3", {
        direct: true,
        worthTaking: true,
      }),
    ).toMatchObject({ ok: true, issues: [] });
    expect(
      evaluateRouteClaim(waypointDetour, "n2", "n3", {
        direct: true,
        worthTaking: false,
      }),
    ).toMatchObject({ ok: true, issues: [] });
  });

  it("accepts a good turn route (waypoint shortcut and unlocked fast link into climax)", () => {
    const shortcut = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 1 },
        { from: "n2", to: "n3", cost: 1 },
        { from: "n3", to: "n4", cost: 1 },
        { from: "n2", to: "n4", cost: 3 },
      ],
      clock: { unit: "stages", length: 5, moves: "time" },
    });
    expect(
      evaluateRouteClaim(shortcut, "n2", "n3", {
        direct: true,
        worthTaking: true,
      }),
    ).toEqual({
      ok: true,
      issues: [],
      thereCost: 1,
      claimCost: 1,
      onwardCost: 1,
      totalCost: 3,
    });

    const directIntoClimax = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 1 },
        { from: "n2", to: "n4", cost: 1 },
        { from: "n2", to: "n3", cost: 2 },
        { from: "n3", to: "n4", cost: 2 },
      ],
      clock: { unit: "stages", length: 5, moves: "time" },
    });
    expect(
      evaluateRouteClaim(directIntoClimax, "n2", "n4", {
        direct: true,
        worthTaking: true,
      }),
    ).toEqual({
      ok: true,
      issues: [],
      thereCost: 1,
      claimCost: 1,
      onwardCost: 0,
      totalCost: 2,
    });
  });

  it("handles unreachable goals, unknown nodes, missing entry, uncosted links and event clocks without NaN", () => {
    const disconnected = baseSkeleton({
      links: [{ from: "n1", to: "n2", cost: 1 }],
    });
    expect(evaluateRouteClaim(disconnected, "n1", "n2")).toMatchObject({
      ok: false,
      issues: ["unreachable-goal"],
    });

    expect(evaluateRouteClaim(baseSkeleton(), "n1", "missing")).toEqual({
      ok: false,
      issues: ["missing-route"],
    });
    expect(evaluateRouteClaim(baseSkeleton(), "n1", "n1")).toEqual({
      ok: false,
      issues: ["missing-route"],
    });

    const noEntry = baseSkeleton({
      nodes: [
        loc("n1", "hub", 1),
        loc("n2", "waypoint"),
        loc("n4", "objective", 3),
      ],
      links: [
        { from: "n1", to: "n2", cost: 1 },
        { from: "n2", to: "n4", cost: 1 },
      ],
    });
    expect(evaluateRouteClaim(noEntry, "n1", "n2")).toEqual({
      ok: false,
      issues: ["unreachable-goal"],
    });

    const uncosted = baseSkeleton({
      links: [
        { from: "n1", to: "n2" },
        { from: "n2", to: "n4" },
      ],
    });
    expect(
      evaluateRouteClaim(uncosted, "n1", "n2", {
        direct: true,
        worthTaking: true,
      }),
    ).toEqual({
      ok: true,
      issues: [],
    });
    expect(
      evaluateRouteClaim(uncosted, "n1", "n4", {
        direct: true,
        worthTaking: true,
      }),
    ).toEqual({
      ok: false,
      issues: ["missing-route"],
    });

    const eventClock = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 5 },
        { from: "n2", to: "n4", cost: 5 },
        { from: "n1", to: "n4", cost: 1 },
      ],
      clock: { unit: "strikes", length: 3, moves: "events" },
    });
    expect(
      evaluateRouteClaim(eventClock, "n1", "n2", {
        direct: true,
        worthTaking: true,
      }),
    ).toMatchObject({ ok: true, issues: [] });
  });
});

describe("route-claim extraction, hints, and Stage 3 checks (#6301)", () => {
  const names = new Map([
    ["n1", "Gooseberry Green"],
    ["n2", "Merrigold Dye-Works"],
    ["n3", "Green"],
    ["n4", "Tower"],
  ]);

  const gooseberrySkeleton = baseSkeleton({
    links: [
      { from: "n1", to: "n4", cost: 1 },
      { from: "n4", to: "n2", cost: 2 },
      { from: "n3", to: "n4", cost: 1 },
    ],
    clock: { unit: "stages", length: 3, moves: "time" },
  });

  it("matches longest place names first so 'Green' never matches inside 'Gooseberry Green'", () => {
    const claims = extractRouteClaims(
      {
        situation: {
          midpointTurn:
            "Lighting the brazier at Gooseberry Green reveals a hidden route through the Merrigold Dye-Works.",
        },
        consequences: {},
      },
      names,
    );
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({
      field: "midpointTurn",
      fromId: "n1",
      toId: "n2",
      direct: true,
      worthTaking: true,
    });
  });

  it("skips negated sentences/clauses while still catching unnegated route clauses", () => {
    const claims = extractRouteClaims(
      {
        situation: {
          midpointTurn:
            "No route connects Gooseberry Green to Merrigold Dye-Works. Flooding cuts off Green to Tower. The bridge from Gooseberry Green to Merrigold Dye-Works is sealed until dawn.",
        },
        consequences: {
          escalationBeats: [
            {
              trigger:
                "The main gate is blocked; the party slips from Gooseberry Green into Merrigold Dye-Works.",
              consequence: "They cannot reach Tower from Green.",
            },
          ],
          discoveries: [
            {
              text: "An old map reveals a shortcut from Gooseberry Green to Merrigold Dye-Works.",
            },
          ],
        },
      },
      names,
    );
    expect(claims.map((c) => [c.field, c.direct, c.worthTaking])).toEqual([
      ["escalationBeats[0].trigger", false, true],
      ["discoveries[0].text", false, true],
    ]);
  });

  it("reports mismatches and keeps Stage 3 scoped away from situation.midpointTurn", () => {
    const parts = {
      situation: {
        midpointTurn:
          "Lighting the brazier at Gooseberry Green reveals a hidden route through Merrigold Dye-Works.",
      },
      consequences: {
        escalationBeats: [
          {
            trigger: "Alarm bells ring.",
            consequence:
              "A smuggler opens a passage from Gooseberry Green to Merrigold Dye-Works.",
          },
        ],
        discoveries: [
          {
            text: "A chalk arrow leads from Gooseberry Green to Tower.",
          },
        ],
      },
    };
    const mismatches = findRouteClaimMismatches(
      parts,
      gooseberrySkeleton,
      names,
    );
    expect(mismatches).toHaveLength(2);
    expect(mismatches[0]!.field).toBe("midpointTurn");
    expect(mismatches[1]!.field).toBe("escalationBeats[0].consequence");

    const stage3 = stage3RouteClaimProblems(
      parts.consequences,
      gooseberrySkeleton,
      names,
    );
    expect(stage3).toHaveLength(1);
    expect(stage3[0]).toContain("escalationBeats[0].consequence");
    expect(stage3[0]).not.toContain("midpointTurn");

    const hint = routeClaimHint(parts, gooseberrySkeleton, names);
    expect(hint).toContain("midpointTurn");
    expect(hint).toContain("escalationBeats[0].consequence");
    expect(
      routeClaimHint(
        {
          situation: { midpointTurn: "Bells toll across the square." },
          consequences: {
            discoveries: [
              { text: "A chalk arrow leads from Gooseberry Green to Tower." },
            ],
          },
        },
        gooseberrySkeleton,
        names,
      ),
    ).toBe("");
  });

  it("formats routeAndClockBlock cleanly and omits empty lines", () => {
    expect(routeAndClockBlock("A -> B", "3 stages")).toBe(
      "- Routes: A -> B\n- Clock: 3 stages\n",
    );
    expect(routeAndClockBlock("A -> B", "")).toBe("- Routes: A -> B\n");
    expect(routeAndClockBlock("", "")).toBe("");
  });

  it("flags gated slower detours in escalation beats and discoveries for Stage 3 and Stage 4", () => {
    const detourSkeleton = baseSkeleton({
      nodes: [
        loc("n1", "entry", 1),
        loc("n2", "waypoint"),
        loc("n3", "objective", 3),
      ],
      links: [
        { from: "n1", to: "n2", cost: 2 },
        { from: "n2", to: "n3", cost: 3, gatedBy: "c1" },
        { from: "n1", to: "n3", cost: 1 },
      ],
      climax: { at: "n3", objectiveNeeds: "the seal" },
      clock: { unit: "stages", length: 6, moves: "time" },
    });
    const detourNames = new Map([
      ["n1", "Lantern Toll-House"],
      ["n2", "Ferry Causeway"],
      ["n3", "Weir Mill"],
    ]);
    const parts = {
      situation: { midpointTurn: "Bells toll across the river." },
      consequences: {
        escalationBeats: [
          {
            trigger:
              "A smuggler opens a passage from Lantern Toll-House to Ferry Causeway.",
            consequence: "Watchmen seal the floodgate.",
          },
        ],
        discoveries: [
          {
            text: "An old map reveals a shortcut from Lantern Toll-House to Ferry Causeway.",
          },
        ],
      },
    };

    const mismatches = findRouteClaimMismatches(
      parts,
      detourSkeleton,
      detourNames,
    );
    expect(mismatches).toHaveLength(2);
    expect(mismatches.map((m) => [m.field, m.issues])).toEqual([
      ["escalationBeats[0].trigger", ["slower-than-unopposed"]],
      ["discoveries[0].text", ["slower-than-unopposed"]],
    ]);

    const stage3 = stage3RouteClaimProblems(
      parts.consequences,
      detourSkeleton,
      detourNames,
    );
    expect(stage3).toHaveLength(2);
    expect(stage3[0]).toContain("escalationBeats[0].trigger");
    expect(stage3[1]).toContain("discoveries[0].text");

    const hint = routeClaimHint(parts, detourSkeleton, detourNames);
    expect(hint).toContain("escalationBeats[0].trigger");
    expect(hint).toContain("discoveries[0].text");
    expect(hint).toContain("already open unopposed route");
  });
});
