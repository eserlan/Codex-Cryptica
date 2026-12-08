import { describe, expect, it } from "vitest";

import type { NavActivity, NavItem } from "./nav-items";
import { guidedCoreItems, railGroups } from "./rail-groups";

const item = (id: string, activity: NavActivity): NavItem => ({
  id,
  activity,
  icon: "",
  label: id,
  group: "view",
});

describe("railGroups", () => {
  it("groups by activity in a fixed order, keeping item order within a group", () => {
    const groups = railGroups([
      item("graph", "world"),
      item("adventure", "play"),
      item("random", "prepare"),
      item("explorer", "world"),
      item("shelf", "utility"),
    ]);

    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["World", ["graph", "explorer"]],
      ["Prepare", ["random"]],
      ["Play", ["adventure"]],
      ["Utilities", ["shelf"]],
    ]);
  });

  it("returns empty groups rather than inventing items", () => {
    const groups = railGroups([item("graph", "world")]);

    expect(groups.slice(1).every((g) => g.items.length === 0)).toBe(true);
  });
});

describe("guidedCoreItems (#5622)", () => {
  it("picks the 5 core tools in display order and omits non-core items", () => {
    const items = [
      item("graph", "world"),
      item("map", "world"),
      item("canvas", "world"),
      item("table", "world"),
      item("adventure", "play"),
      item("oracle", "world"),
      item("shelf", "utility"),
    ];

    expect(guidedCoreItems(items).map((i) => i.id)).toEqual([
      "graph",
      "table",
      "map",
      "adventure",
      "oracle",
    ]);
  });

  it("omits any core item absent from the input list (negative)", () => {
    const items = [item("graph", "world"), item("map", "world")];

    expect(guidedCoreItems(items).map((i) => i.id)).toEqual(["graph", "map"]);
  });
});
