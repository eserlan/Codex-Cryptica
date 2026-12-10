import { describe, expect, it } from "vitest";
import {
  fitEntityActions,
  fullEntityBarWidth,
} from "./entity-action-layout.js";

type Item = { id: string; barPriority?: 1 | 2 | 3 | 4 };

// Registry order, deliberately not priority order.
const actions: Item[] = [
  { id: "edit", barPriority: 1 },
  { id: "expand", barPriority: 1 },
  { id: "find-in-graph", barPriority: 2 },
  { id: "revise" },
  { id: "show-image-to-guests", barPriority: 3 },
  { id: "sound-bite", barPriority: 3 },
  { id: "shelf", barPriority: 4 },
  { id: "delete" },
];

/** Width that holds exactly `n` 44px slots with 4px gaps. */
const slots = (n: number) => n * 44 + (n - 1) * 4;

const ids = (list: Item[]) => list.map((a) => a.id);
const barAt = (width: number, list = actions) =>
  ids(fitEntityActions(list, width).bar);

describe("fitEntityActions", () => {
  it.each([
    [1, []],
    [2, ["edit"]],
    [3, ["edit", "expand"]],
    [4, ["edit", "expand", "find-in-graph"]],
    [5, ["edit", "expand", "find-in-graph", "show-image-to-guests"]],
    [
      6,
      ["edit", "expand", "find-in-graph", "show-image-to-guests", "sound-bite"],
    ],
    [
      7,
      [
        "edit",
        "expand",
        "find-in-graph",
        "show-image-to-guests",
        "sound-bite",
        "shelf",
      ],
    ],
  ])("fills %i slots by priority, one of them for More", (n, expected) => {
    expect(barAt(slots(n))).toEqual(expected);
  });

  it("moves Shelf to More before any play action, even when listed first", () => {
    const list: Item[] = [
      { id: "shelf", barPriority: 4 },
      { id: "sound-bite", barPriority: 3 },
    ];
    const { bar, menu } = fitEntityActions(
      [...list, { id: "delete" }],
      slots(2),
    );
    expect(ids(bar)).toEqual(["sound-bite"]);
    expect(ids(menu)).toEqual(["shelf", "delete"]);
  });

  it("picks by priority but returns both lists in registry order", () => {
    const list: Item[] = [
      { id: "shelf", barPriority: 4 },
      { id: "revise" },
      { id: "chat", barPriority: 3 },
      { id: "edit", barPriority: 1 },
      { id: "delete" },
    ];
    const { bar, menu } = fitEntityActions(list, slots(3));
    expect(ids(bar)).toEqual(["chat", "edit"]);
    expect(ids(menu)).toEqual(["shelf", "revise", "delete"]);
  });

  it("places each action exactly once at every width", () => {
    for (let width = -10; width <= 500; width++) {
      const { bar, menu } = fitEntityActions(actions, width);
      expect([...ids(bar), ...ids(menu)].sort()).toEqual(ids(actions).sort());
    }
  });

  it("never lets the bar and More outgrow the width", () => {
    for (let width = slots(1); width <= 500; width++) {
      const { bar, menu } = fitEntityActions(actions, width);
      const used = bar.length + (menu.length > 0 ? 1 : 0);
      expect(slots(used)).toBeLessThanOrEqual(width);
    }
  });

  it("reserves no slot for More when everything fits", () => {
    const list = actions.filter((a) => a.barPriority);
    const { bar, menu } = fitEntityActions(list, slots(list.length));
    expect(ids(bar)).toEqual(ids(list));
    expect(menu).toEqual([]);
  });

  it("reserves a slot for More as soon as one action overflows", () => {
    const list = actions.filter((a) => a.barPriority);
    const { bar, menu } = fitEntityActions(list, slots(list.length) - 1);
    expect(bar).toHaveLength(list.length - 2);
    expect(ids(menu)).toEqual(["sound-bite", "shelf"]);
  });

  it("reserves a slot for More when a menu-only action exists", () => {
    const list: Item[] = [
      { id: "edit", barPriority: 1 },
      { id: "expand", barPriority: 1 },
      { id: "delete" },
    ];
    const { bar, menu } = fitEntityActions(list, slots(2));
    expect(ids(bar)).toEqual(["edit"]);
    expect(ids(menu)).toEqual(["expand", "delete"]);
  });

  it("keeps menu-only actions off the bar however wide it is", () => {
    expect(ids(fitEntityActions(actions, 5000).menu)).toEqual([
      "revise",
      "delete",
    ]);
  });

  it.each([0, -100, 10, Number.NaN])(
    "puts everything in More at width %s",
    (width) => {
      const { bar, menu } = fitEntityActions(actions, width);
      expect(bar).toEqual([]);
      expect(ids(menu)).toEqual(ids(actions));
    },
  );

  it("returns two empty lists for no actions", () => {
    expect(fitEntityActions([], 500)).toEqual({ bar: [], menu: [] });
  });

  it("honours a custom slot and gap size", () => {
    const list: Item[] = [
      { id: "edit", barPriority: 1 },
      { id: "expand", barPriority: 1 },
    ];
    expect(
      fitEntityActions(list, 100, { slotPx: 50, gapPx: 0 }).bar,
    ).toHaveLength(2);
    expect(
      fitEntityActions(list, 99, { slotPx: 50, gapPx: 0 }).bar,
    ).toHaveLength(0);
  });
});

describe("fullEntityBarWidth", () => {
  it("is just wide enough for every ranked action, plus More when needed", () => {
    const width = fullEntityBarWidth(actions);
    expect(width).toBe(slots(7));
    expect(fitEntityActions(actions, width).bar).toHaveLength(6);
    expect(fitEntityActions(actions, width - 1).bar).toHaveLength(5);
  });

  it("reserves no More slot when everything is ranked, and is 0 when empty", () => {
    expect(fullEntityBarWidth([{ barPriority: 1 }, { barPriority: 2 }])).toBe(
      slots(2),
    );
    expect(fullEntityBarWidth([])).toBe(0);
  });
});
