import { describe, expect, it } from "bun:test";
import {
  mergeTopologyFallback,
  parseClockTableFromSection,
  parseRoutesTableFromSection,
} from "./extract-markdown-tables";
import type { CompilableAdventureTopology } from "./types";

describe("extract-markdown-tables (#6445)", () => {
  it("parses timed Clock tables including stepMarks, negative midpointCost, and singular/plural unit preference", () => {
    const section = [
      "Reach the bell tower before the storm breaks.",
      "",
      "| Clock | Value |",
      "|---|---|",
      "| Mode | Time |",
      "| Starts at | Ash Pier |",
      "| Climax at | Tide Vault |",
      "| Length | 1 day (24 hours each) |",
      "| Steps | 3 (at 0.25, 0.5, 0.75 days) |",
      "| Fastest route | half a day |",
      "| Spare budget | half a day |",
      "| Long delay | a quarter of a day |",
      "| Midpoint turn | -a quarter of a day |",
    ].join("\n");

    expect(parseClockTableFromSection(section)).toEqual({
      mode: "time",
      unit: "days",
      length: 1,
      unitLasts: "24 hours",
      steps: 3,
      stepMarks: [
        { step: 1, at: 0.25 },
        { step: 2, at: 0.5 },
        { step: 3, at: 0.75 },
      ],
      startsAt: "Ash Pier",
      climaxAt: "Tide Vault",
      fastestRouteCost: 0.5,
      spareBudget: 0.5,
      delayCost: 0.25,
      midpointCost: 0.25,
      hasTravelTimes: true,
    });
  });

  it("parses event-stepped and local Clock tables", () => {
    const eventSection = [
      "| Clock | Value |",
      "|---|---|",
      "| Mode | Events |",
      "| Steps | 4 |",
      "| Trigger | a district pump station fails |",
      "| Travel & rest | Does not advance on travel or rest |",
    ].join("\n");

    expect(parseClockTableFromSection(eventSection)).toEqual({
      mode: "events",
      hasTravelTimes: false,
      steps: 4,
      movedBy: "a district pump station fails",
    });

    const localSection = [
      "| Clock | Value |",
      "|---|---|",
      "| Mode | Time |",
      "| Length | 6 watches |",
      "| Travel | Local sites (travel uses negligible time) |",
      "| Spare budget | 6 watches |",
      "| Midpoint turn | −1 watch |",
    ].join("\n");

    expect(parseClockTableFromSection(localSection)).toEqual({
      mode: "time",
      unit: "watches",
      length: 6,
      local: true,
      spareBudget: 6,
      midpointCost: 1,
      hasTravelTimes: false,
    });
  });

  it("parses Routes pipe tables with fractional costs, #6439 edge locks, closed shortcuts, and footer", () => {
    const section = [
      "Reclaim the sea-wall ledger.",
      "",
      "| From | To | Dir | Cost | Status |",
      "|---|---|---|---|---|",
      "| Ash Pier | Lantern Gate | ↔ | three quarters of a watch | Open |",
      "| Lantern Gate | Tide Vault | → | 1 watch | Locked |",
      "| Ash Pier | Tide Vault | ↔ | half a watch | Closed until Lantern Gate |",
      "| Ash Pier | Fen Causeway | → | a quarter of an hour | Alternate (open) |",
      "",
      "*Fastest route from Ash Pier to Tide Vault (assuming locked links are open): 1.75 watches.*",
    ].join("\n");

    expect(parseRoutesTableFromSection(section)).toEqual({
      hasTravelTimes: true,
      unit: "watches",
      entryPlace: "Ash Pier",
      climaxPlace: "Tide Vault",
      fastestRouteCost: 1.75,
      assumesLocksOpen: true,
      entries: [
        {
          from: "Ash Pier",
          to: "Lantern Gate",
          twoWay: true,
          cost: 0.75,
          unit: "watch",
          status: "open",
        },
        {
          from: "Lantern Gate",
          to: "Tide Vault",
          twoWay: false,
          cost: 1,
          unit: "watch",
          status: "locked",
        },
        {
          from: "Ash Pier",
          to: "Tide Vault",
          twoWay: true,
          cost: 0.5,
          unit: "watch",
          status: "closed-shortcut",
          opensAt: "Lantern Gate",
        },
        {
          from: "Ash Pier",
          to: "Fen Causeway",
          twoWay: false,
          cost: 0.25,
          unit: "hour",
          status: "alternate-open",
        },
      ],
    });
  });

  it("ignores malformed pipe tables, unknown Mode, invalid stepMarks, and non-finite costs gracefully", () => {
    expect(parseClockTableFromSection("Just prose")).toBeNull();
    expect(
      parseClockTableFromSection(
        "| Clock | Value |\n|---|---|\n| Mode | Lunar |",
      ),
    ).toBeNull();
    expect(
      parseClockTableFromSection(
        "| Clock | Value |\n|---|---|\n| Mode | Time |\n| Steps | 3 (at nope, -1 days) |\n| Length | NaN days |",
      ),
    ).toEqual({
      mode: "time",
      steps: 3,
      hasTravelTimes: true,
    });
    expect(
      parseRoutesTableFromSection("| From | To |\nNo separator row"),
    ).toBeNull();
  });

  it("merges adventureTopology via node ID->title mapping without overwriting Markdown-only fields", () => {
    const parsedClock = parseClockTableFromSection(
      [
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Time |",
        "| Starts at | Ash Pier |",
        "| Climax at | Tide Vault |",
        "| Length | 3 stages |",
        "| Steps | 3 (at 1, 2, 3 stages) |",
        "| Midpoint turn | -1 stage |",
      ].join("\n"),
    );
    const parsedRoutes = parseRoutesTableFromSection(
      [
        "| From | To | Dir | Cost | Status |",
        "|---|---|---|---|---|",
        "| Lantern Gate | Tide Vault | → | 1 stage | Locked |",
      ].join("\n"),
    );

    const topology: CompilableAdventureTopology = {
      hasTravelTimes: true,
      unit: "stages",
      clock: {
        mode: "time",
        unit: "hours",
        length: 99,
        unitLasts: "about two hours",
        steps: 9,
        fastestRouteCost: 1.5,
        spareBudget: 1.5,
        delayCost: 0.5,
        hasTravelTimes: true,
      },
      nodes: [
        {
          id: "n1",
          title: "Ash Pier",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
          isCrucible: false,
          connectsTo: ["Lantern Gate"],
        },
        {
          id: "n2",
          title: "Lantern Gate",
          act: 2,
          tier: "core",
          detailState: "detailed",
          isEntry: false,
          isCrucible: false,
          connectsTo: ["Tide Vault"],
        },
        {
          id: "n3",
          title: "Tide Vault",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          isEntry: false,
          isCrucible: true,
          connectsTo: [],
        },
      ],
      edges: [
        {
          id: "e1",
          from: "n2",
          to: "n3",
          twoWay: false,
          status: "locked",
          cost: 1,
          unit: "stages",
          gatedBy: "Brass Tide Key",
          pastLockCost: 0.5,
        },
        // Malformed edges (missing node or self-loop) must be ignored gracefully:
        {
          id: "bad-self",
          from: "n1",
          to: "n1",
          twoWay: false,
          status: "open",
        },
        {
          id: "bad-missing",
          from: "n1",
          to: "missing-node",
          twoWay: false,
          status: "open",
        },
      ],
      discoveries: [],
    };

    const merged = mergeTopologyFallback(parsedClock, parsedRoutes, topology);
    expect(merged.clockSpec).toMatchObject({
      mode: "time",
      unit: "stages",
      length: 3,
      unitLasts: "about two hours",
      steps: 3,
      stepMarks: [
        { step: 1, at: 1 },
        { step: 2, at: 2 },
        { step: 3, at: 3 },
      ],
      startsAt: "Ash Pier",
      climaxAt: "Tide Vault",
      midpointCost: 1,
      fastestRouteCost: 1.5,
      spareBudget: 1.5,
      delayCost: 0.5,
    });
    expect(merged.routeSummary?.entries).toEqual([
      {
        from: "Lantern Gate",
        to: "Tide Vault",
        twoWay: false,
        cost: 1,
        unit: "stage",
        status: "locked",
        gatedBy: "Brass Tide Key",
        pastLockCost: 0.5,
      },
    ]);

    // Oversized topology (> 24 edges) is ignored gracefully without crashing.
    const oversized: CompilableAdventureTopology = {
      ...topology,
      edges: Array.from({ length: 25 }, (_, idx) => ({
        id: `e-${idx}`,
        from: "n1",
        to: "n2",
        twoWay: false,
        status: "open" as const,
      })),
    };
    const withoutOversized = mergeTopologyFallback(null, null, oversized);
    expect(withoutOversized.clockSpec).toBeUndefined();
    expect(withoutOversized.routeSummary).toBeUndefined();
  });
});
