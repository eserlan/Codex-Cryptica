import { describe, expect, it } from "vitest";
import { EMPHASIS, buildLabGraph, focusOn } from "../src";

const { faded, normal, second, near, selected } = EMPHASIS;
const link = (source: string, target: string) => ({
  source,
  target,
  type: "ally",
});
/** a - b - c - d, with a also linked to e and e to b. */
const graph = buildLabGraph(
  ["a", "b", "c", "d", "e"].map((id) => ({ id, label: id, type: "note" })),
  [
    link("a", "b"),
    link("c", "b"),
    link("c", "d"),
    link("a", "e"),
    link("e", "b"),
  ],
);

describe("focusOn", () => {
  it("draws everything normally without a selection", () => {
    const { nodes, edges } = focusOn(graph, new Set());
    expect([...nodes, ...edges]).toEqual(Array(10).fill(normal));
  });

  it("fades in steps away from the selection", () => {
    const { nodes, edges } = focusOn(graph, new Set([0]));
    expect([...nodes]).toEqual([selected, near, second, faded, near]);
    // A link between two neighbours fades, as it does in the main graph.
    expect([...edges]).toEqual([near, second, faded, near, faded]);
  });

  it("keeps the hovered node without changing the others", () => {
    const { nodes, hovered } = focusOn(graph, new Set(), 2);
    expect([...nodes]).toEqual(Array(5).fill(normal));
    expect(hovered).toBe(2);
  });
});
