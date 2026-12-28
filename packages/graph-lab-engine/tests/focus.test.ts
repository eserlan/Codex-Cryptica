import { describe, expect, it } from "vitest";
import { EMPHASIS, buildLabGraph, focusOn } from "../src";

const { normal, strong, faded } = EMPHASIS;
const graph = buildLabGraph(
  ["a", "b", "c", "d"].map((id) => ({ id, label: id, type: "note" })),
  [
    { source: "a", target: "b", type: "ally" },
    { source: "c", target: "d", type: "ally" },
  ],
);

describe("focusOn", () => {
  it("draws everything normally without a selection", () => {
    const { nodes, edges } = focusOn(graph, new Set());
    expect([...nodes, ...edges]).toEqual(Array(6).fill(normal));
  });

  it("brings out the selection and its links, and fades the rest", () => {
    const { nodes, edges } = focusOn(graph, new Set([0]));
    expect([...nodes]).toEqual([strong, normal, faded, faded]);
    expect([...edges]).toEqual([strong, faded]);
  });

  it("marks the hovered node without fading the others", () => {
    expect([...focusOn(graph, new Set(), 2).nodes]).toEqual([
      normal,
      normal,
      strong,
      normal,
    ]);
  });
});
