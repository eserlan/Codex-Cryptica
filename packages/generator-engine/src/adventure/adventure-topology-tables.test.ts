import {
  travelCostLabel as sharedTravelCostLabel,
  singularUnit as sharedSingularUnit,
} from "@codex/runtime";
import {
  travelCostLabel as topologyTravelCostLabel,
  singularUnit as topologySingularUnit,
} from "./adventure-topology-tables";
import { describe, expect, it } from "vitest";
import type { Skeleton } from "./adventure-skeleton";
import { buildClockSpec, buildRouteSummary } from "./adventure-structure-slots";
import {
  escapeMarkdownTableCell,
  parseClockTable,
  parseDiscoveryTable,
  parseMarkdownTable,
  parseRoutesTable,
  renderClockTable,
  renderDiscoveryTable,
  renderRoutesTable,
  splitGmBriefingSection,
  stripMarkdownTables,
} from "./adventure-topology-tables";

const NAMES = new Map<string, string>([
  ["n1", "Ash Pier"],
  ["n2", "Lantern Gate"],
  ["n3", "Tide Vault"],
]);

function baseSkeleton(overrides: Partial<Skeleton> = {}): Skeleton {
  return {
    shape: "hub-and-spokes",
    nodes: [
      { id: "n1", kind: "location", role: "entry", purpose: "Entry", act: 1 },
      { id: "n2", kind: "location", role: "hub", purpose: "Hub", act: 2 },
      {
        id: "n3",
        kind: "location",
        role: "objective",
        purpose: "Climax",
        act: 3,
      },
    ],
    links: [
      { from: "n1", to: "n2", cost: 0.75, twoWay: true },
      { from: "n2", to: "n3", cost: 0.75, gatedBy: "c1" },
    ],
    clock: {
      unit: "stages",
      length: 3,
      moves: "time",
      steps: 3,
      unitLasts: "about two hours",
    },
    conclusions: [{ id: "k1", statement: "Tide cipher opens the vault." }],
    clues: [
      { id: "c1", at: "n2", supports: "k1", foreshadowsMidpoint: false },
      { id: "c2", at: "n1", supports: "k1", foreshadowsMidpoint: true },
    ],
    midpoint: { trigger: { kind: "clue", ref: "c2" } },
    climax: { at: "n3", objectiveNeeds: "seal the vault" },
    ...overrides,
  };
}

describe("adventure-topology-tables (#6420)", () => {
  it("Case 1: renders ordinary time clock with travel costs and fastest route", () => {
    const s = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 2, twoWay: true },
        { from: "n2", to: "n3", cost: 2 },
      ],
      clock: { unit: "hours", length: 8, moves: "time" },
    });

    const clockSpec = buildClockSpec(s, NAMES);
    const routeSummary = buildRouteSummary(s, NAMES);
    expect(clockSpec).toMatchObject({
      mode: "time",
      unit: "hours",
      length: 8,
      startsAt: "Ash Pier",
      climaxAt: "Tide Vault",
      fastestRouteCost: 4,
      spareBudget: 4,
      hasTravelTimes: true,
    });
    expect(clockSpec?.delayCost).toBeGreaterThan(0);

    const clockMd = renderClockTable(clockSpec);
    expect(clockMd).toContain("| Mode | Time |");
    expect(clockMd).toContain("| Length | 8 hours |");
    expect(clockMd).toContain("| Fastest route | 4 hours |");
    expect(clockMd).toContain("| Spare budget | 4 hours |");

    const routesMd = renderRoutesTable(routeSummary);
    expect(routesMd).toContain("| From | To | Dir | Cost | Status |");
    expect(routesMd).toContain(
      "| Ash Pier | Lantern Gate | ↔ | 2 hours | Open |",
    );
    expect(routesMd).toContain(
      "*Fastest route from Ash Pier to Tide Vault: 4 hours.*",
    );
  });

  it("Case 2: renders stage/custom unit clock with unitLasts, stepMarks, and midpointCost", () => {
    const s = baseSkeleton();
    const clockSpec = buildClockSpec(
      s,
      NAMES,
      "The flood advances another stage at once.",
    );
    expect(clockSpec).toMatchObject({
      mode: "time",
      unit: "stages",
      length: 3,
      unitLasts: "about two hours",
      steps: 3,
      fastestRouteCost: 1.5,
      spareBudget: 1.5,
      midpointCost: 1,
      hasTravelTimes: true,
    });
    expect(clockSpec?.stepMarks).toEqual([
      { step: 1, at: 1 },
      { step: 2, at: 2 },
      { step: 3, at: 3 },
    ]);

    const clockMd = renderClockTable(clockSpec);
    expect(clockMd).toContain("| Length | 3 stages (about two hours each) |");
    expect(clockMd).toContain("| Steps | 3 (at 1, 2, 3 stages) |");
    expect(clockMd).toContain("| Midpoint turn | -1 stage |");

    const routesMd = renderRoutesTable(buildRouteSummary(s, NAMES));
    expect(routesMd).toContain("three quarters of a stage");
    expect(routesMd).toContain(
      "*Fastest route from Ash Pier to Tide Vault (assuming locked links are open): 1.5 stages.*",
    );
  });

  it("Case 3: omits fastestRouteCost and Routes Cost column for single-settlement local clock (#6360)", () => {
    const s = baseSkeleton({
      clock: { unit: "days", length: 6, moves: "time", local: true },
    });
    const clockSpec = buildClockSpec(s, NAMES);
    expect(clockSpec).toMatchObject({
      mode: "time",
      local: true,
      hasTravelTimes: false,
      spareBudget: 6,
    });
    expect(clockSpec?.fastestRouteCost).toBeUndefined();

    const clockMd = renderClockTable(clockSpec);
    expect(clockMd).toContain("| Travel | Local sites");
    expect(clockMd).not.toContain("Fastest route");

    const routeSummary = buildRouteSummary(s, NAMES)!;
    expect(routeSummary.hasTravelTimes).toBe(false);
    expect(routeSummary.quickestApproachFrom).toBeUndefined();
    expect(
      routeSummary.entries.every(
        (e) => e.cost === undefined && e.unit === undefined,
      ),
    ).toBe(true);

    const routesMd = renderRoutesTable(routeSummary);
    expect(routesMd).toContain("| From | To | Dir | Status |");
    expect(routesMd).not.toContain("| Cost |");
    expect(routesMd).not.toContain("Quickest way");
  });

  it("Case 4: renders event-driven clock without lengths/budgets/costs (#6345)", () => {
    const s = baseSkeleton({
      clock: {
        unit: "tolls",
        length: 4,
        moves: "events",
        steps: 3,
        movedBy: "a bell cracks",
      },
    });
    const clockSpec = buildClockSpec(s, NAMES);
    expect(clockSpec).toEqual({
      mode: "events",
      hasTravelTimes: false,
      steps: 3,
      movedBy: "a bell cracks",
    });

    const clockMd = renderClockTable(clockSpec);
    expect(clockMd).toContain("| Mode | Events |");
    expect(clockMd).toContain("| Steps | 3 |");
    expect(clockMd).toContain("| Trigger | a bell cracks |");
    expect(clockMd).toContain("Does not advance on travel or rest");
    expect(clockMd).not.toContain("Spare budget");
    expect(clockMd).not.toContain("Fastest route");

    const routesMd = renderRoutesTable(buildRouteSummary(s, NAMES));
    expect(routesMd).not.toContain("| Cost |");
    expect(routesMd).not.toContain("Quickest way");
  });

  it("renders 4-step event clock table and omits Quickest way footer even on legacy untimed summaries", () => {
    const s = baseSkeleton({
      clock: {
        unit: "days",
        length: 4,
        moves: "events",
        steps: 4,
        movedBy: "a district pump station fails",
      },
    });
    const clockMd = renderClockTable(buildClockSpec(s, NAMES));
    expect(clockMd).toContain("| Mode | Events |");
    expect(clockMd).toContain("| Steps | 4 |");
    expect(clockMd).toContain("| Trigger | a district pump station fails |");

    const legacyUntimed = renderRoutesTable({
      hasTravelTimes: false,
      climaxPlace: "Tide Vault",
      quickestApproachFrom: "Lantern Gate",
      assumesLocksOpen: true,
      entries: [
        { from: "Ash Pier", to: "Tide Vault", twoWay: true, status: "open" },
      ],
    });
    expect(legacyUntimed).not.toContain("Quickest way");
  });

  it("Case 5: omits clock table when moves is undefined or slack <= 0, and keeps untimed routeSummary", () => {
    const unclocked = baseSkeleton({
      clock: { unit: "hours", length: 4 },
    });
    expect(buildClockSpec(unclocked, NAMES)).toBeUndefined();
    expect(renderClockTable(undefined)).toBe("");

    const routeSummary = buildRouteSummary(unclocked, NAMES)!;
    expect(routeSummary.hasTravelTimes).toBe(false);
    expect(routeSummary.entries.every((e) => e.cost === undefined)).toBe(true);

    const tightSlack = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 2 },
        { from: "n2", to: "n3", cost: 2 },
      ],
      clock: { unit: "hours", length: 4, moves: "time" },
    });
    expect(buildClockSpec(tightSlack, NAMES)).toBeUndefined();
  });

  it("escapes and unescapes pipes and newlines in Discovery, Routes, and Clock tables", () => {
    const cell = escapeMarkdownTableCell("Bell | Tower\nNorth Wing");
    expect(cell).toBe("Bell \\| Tower North Wing");

    const discoveryMd = renderDiscoveryTable([
      {
        title: "Ledger | Copy\nFragment",
        foundAt: ["Ash | Pier", "Lantern Gate"],
        opens: "Tide\nVault",
      },
    ]);
    const parsedDisc = parseDiscoveryTable(discoveryMd);
    expect(parsedDisc).toEqual([
      {
        title: "Ledger | Copy Fragment",
        foundAt: ["Ash | Pier", "Lantern Gate"],
        opens: "Tide Vault",
      },
    ]);

    const rawTable = [
      "| Name | Note |",
      "|---|---|",
      `| ${cell} | First |`,
    ].join("\n");
    expect(parseMarkdownTable(rawTable)).toEqual({
      headers: ["Name", "Note"],
      rows: [["Bell | Tower North Wing", "First"]],
    });
  });

  it("omits Discovery table when rows have neither foundAt nor opens", () => {
    expect(
      renderDiscoveryTable([{ title: "Orphan Clue", foundAt: [], opens: "" }]),
    ).toBe("");
  });

  it("round-trips Routes and Clock tables and handles malformed inputs safely", () => {
    const s = baseSkeleton({
      links: [
        { from: "n1", to: "n2", cost: 0.75, twoWay: true },
        { from: "n2", to: "n3", cost: 1, gatedBy: "c1" },
        {
          from: "n1",
          to: "n3",
          cost: 0.5,
          gatedBy: "c2",
          closedShortcut: true,
        },
      ],
    });
    const routesMd = renderRoutesTable(buildRouteSummary(s, NAMES));
    const parsedRoutes = parseRoutesTable(routesMd);
    expect(parsedRoutes).toEqual([
      {
        from: "Ash Pier",
        to: "Lantern Gate",
        twoWay: true,
        cost: 0.75,
        unit: "stage",
        status: "open",
      },
      {
        from: "Lantern Gate",
        to: "Tide Vault",
        twoWay: true,
        cost: 1,
        unit: "stage",
        status: "locked",
      },
      {
        from: "Ash Pier",
        to: "Tide Vault",
        twoWay: true,
        cost: 0.5,
        unit: "stage",
        status: "closed-shortcut",
        opensAt: "Ash Pier",
      },
    ]);

    const clockMd = renderClockTable(buildClockSpec(s, NAMES));
    const parsedClock = parseClockTable(clockMd);
    expect(parsedClock).toMatchObject({
      mode: "time",
      startsAt: "Ash Pier",
      length: 3,
      unit: "stages",
      unitLasts: "about two hours",
      steps: 3,
      hasTravelTimes: true,
    });

    expect(parseMarkdownTable("Just prose without any table")).toBeNull();
    expect(
      parseDiscoveryTable("| Discovery | Found at |\nNo separator row"),
    ).toEqual([]);
    expect(parseRoutesTable("")).toEqual([]);
    expect(
      parseClockTable("| Clock | Value |\n|---|---|\n| Mode | Unknown |"),
    ).toBeNull();
  });

  it("strips Markdown tables cleanly from objective prose while preserving non-table lines", () => {
    const body = [
      "Reach the Tide Vault before midnight.",
      "",
      "| Clock | Value |",
      "|---|---|",
      "| Mode | Time |",
      "",
      "| From | To | Dir | Status |",
      "|---|---|---|---|",
      "| Ash Pier | Tide Vault | ↔ | Open |",
    ].join("\n");
    expect(stripMarkdownTables(body)).toBe(
      "Reach the Tide Vault before midnight.",
    );
  });

  it("splits both new ## GM Briefing and legacy Hidden Truth bodies", () => {
    const briefing = splitGmBriefingSection(
      [
        "**GM Note:** The captain burned the manifest himself.",
        "",
        "**Hidden Truth:** The lighthouse beam was tampered with.",
        "Second paragraph of truth.",
        "",
        "**Villain Motive:** Desperation to pay off the harbour debt.",
        "",
        "**Midpoint Turn:** The storm wall breaks the outer jetty.",
      ].join("\n"),
    );
    expect(briefing).toEqual({
      gmNote: "The captain burned the manifest himself.",
      hiddenTruth:
        "The lighthouse beam was tampered with.\nSecond paragraph of truth.",
      villainMotive: "Desperation to pay off the harbour debt.",
      midpointTurn: "The storm wall breaks the outer jetty.",
    });

    const legacy = splitGmBriefingSection(
      "The priest forged the seal.\n\n**Midpoint Turn:** Bell tolls early.",
    );
    expect(legacy).toEqual({
      hiddenTruth: "The priest forged the seal.",
      midpointTurn: "Bell tolls early.",
    });
  });
});

it("uses shared runtime wording through the existing topology API", () => {
  expect(topologyTravelCostLabel).toBe(sharedTravelCostLabel);
  expect(topologySingularUnit).toBe(sharedSingularUnit);
});
