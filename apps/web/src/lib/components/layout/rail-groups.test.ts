import { describe, expect, it } from "vitest";

import type { NavActivity, NavItem } from "./nav-items";
import { railGroups } from "./rail-groups";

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
