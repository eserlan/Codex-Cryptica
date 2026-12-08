import { describe, expect, it } from "vitest";
import {
  CONTROL_TEST_IDS,
  STANDARD_VIEWS,
  failures,
  isReachable,
  renderReachabilityTable,
  type ReachabilityRow,
} from "./reachability";

const all = {
  graph: ["activity-bar-graph"],
  search: ["mobile-search-button"],
  create: ["header-create-button"],
};

const row = (
  view: string,
  width: number,
  visible: Partial<ReachabilityRow["visible"]> = {},
): ReachabilityRow => ({ view, width, visible: { ...all, ...visible } });

describe("reachability", () => {
  it("treats a control with at least one visible test id as reachable", () => {
    expect(isReachable(row("graph", 360), "create")).toBe(true);
  });

  it("treats a control with no visible test id as missing", () => {
    expect(isReachable(row("table", 360, { create: [] }), "create")).toBe(
      false,
    );
  });

  it("reports nothing when every control is reachable", () => {
    expect(failures([row("graph", 360), row("table", 1440)])).toEqual([]);
  });

  it("lists each missing control with its view and width", () => {
    expect(
      failures([
        row("table", 360, { create: [] }),
        row("map", 360, { create: [], search: [] }),
      ]),
    ).toEqual([
      { view: "table", width: 360, control: "create" },
      { view: "map", width: 360, control: "search" },
      { view: "map", width: 360, control: "create" },
    ]);
  });

  it("renders no for a missing control and names it in the summary", () => {
    const table = renderReachabilityTable([row("table", 360, { create: [] })]);
    expect(table).toContain("| table | 360 | yes | yes | **no** |");
    expect(table).toContain("1 missing: table@360 create.");
  });

  it("says so when the rule holds everywhere", () => {
    expect(renderReachabilityTable([row("graph", 1440)])).toContain(
      "Every probed view meets the one-tap rule.",
    );
  });

  it("probes both Rolls & Decks routes, not only the tables one", () => {
    const paths = STANDARD_VIEWS.map((v) => v.path);
    expect(paths).toContain("/tables");
    expect(paths).toContain("/decks");
  });

  it("probes every standard view once, and every control has a test id", () => {
    const ids = STANDARD_VIEWS.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const testIds of Object.values(CONTROL_TEST_IDS)) {
      expect(testIds.length).toBeGreaterThan(0);
    }
  });
});
