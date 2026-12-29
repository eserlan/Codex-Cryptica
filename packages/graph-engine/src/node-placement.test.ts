import { describe, expect, it } from "vitest";
import {
  findStacked,
  placeNewNodes,
  PLACEMENT_SPACING,
  spreadStacked,
} from "./node-placement";

type Position = { x: number; y: number };

const closest = (positions: Position[]) => {
  let least = Infinity;
  positions.forEach((a, i) =>
    positions.slice(i + 1).forEach((b) => {
      least = Math.min(least, Math.hypot(a.x - b.x, a.y - b.y));
    }),
  );
  return least;
};
const links = (pairs: [string, string][]) => (id: string) =>
  pairs.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));

describe("placeNewNodes", () => {
  const placed = new Map([
    ["a", { x: 0, y: 0 }],
    ["b", { x: 1000, y: 0 }],
  ]);

  it("gives entries without links a spot each near the middle", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `n${i}`);
    const spots = [...placeNewNodes(placed, ids, () => []).values()];
    expect(spots).toHaveLength(40);
    expect(closest([...placed.values(), ...spots])).toBeGreaterThanOrEqual(
      PLACEMENT_SPACING - 0.001,
    );
    for (const { x, y } of spots)
      expect(Math.hypot(x - 500, y)).toBeLessThan(1000);
  });

  it("follows links outwards, whatever the order of the entries", () => {
    const near = placeNewNodes(
      placed,
      ["far", "hub"],
      links([
        ["far", "hub"],
        ["hub", "b"],
      ]),
    );
    const hub = near.get("hub")!;
    const far = near.get("far")!;
    expect(Math.hypot(hub.x - 1000, hub.y)).toBeLessThan(250);
    expect(Math.hypot(far.x - hub.x, far.y - hub.y)).toBeLessThan(250);
  });

  it("leaves everything alone when there is nothing to place around", () => {
    expect(placeNewNodes(new Map(), ["n"], () => []).size).toBe(0);
  });
});

describe("spreadStacked", () => {
  it("moves all but the first entry on a shared spot", () => {
    const positions = new Map([
      ["a", { x: 5, y: 5 }],
      ["b", { x: 5, y: 5 }],
      ["c", { x: 5, y: 5 }],
      ["d", { x: 6, y: 5 }],
    ]);
    expect(findStacked(positions)).toEqual(["b", "c"]);
    const moved = spreadStacked(positions);
    expect([...moved.keys()]).toEqual(["b", "c"]);
    expect(
      closest([positions.get("a")!, ...moved.values()]),
    ).toBeGreaterThanOrEqual(PLACEMENT_SPACING - 0.001);
  });

  it("leaves entries that are merely close together alone", () => {
    const positions = new Map([
      ["a", { x: 5, y: 5 }],
      ["b", { x: 6, y: 5 }],
    ]);
    expect(spreadStacked(positions).size).toBe(0);
  });
});
