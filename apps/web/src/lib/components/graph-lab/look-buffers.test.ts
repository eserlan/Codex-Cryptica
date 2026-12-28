import { buildLabGraph, focusOn } from "graph-lab-engine";
import { DEFAULT_CATEGORIES, DEFAULT_THEME } from "schema";
import { describe, expect, it } from "vitest";
import { createLook } from "./look";
import { EdgeBuffers, NodeBuffers } from "./look-buffers";

const graph = buildLabGraph(
  ["a", "b", "c", "d"].map((id) => ({
    id,
    label: id,
    type: "character",
    isImportant: id === "d",
  })),
  [
    { source: "a", target: "b", type: "enemy" },
    { source: "c", target: "d", type: "ally" },
  ],
);
const look = createLook(DEFAULT_THEME, DEFAULT_CATEGORIES);

describe("NodeBuffers", () => {
  const buffers = new NodeBuffers(graph, look);

  it("keeps the order of the graph, and says which picture to show", () => {
    buffers.update(focusOn(graph, new Set()), Float32Array.of(-1, 0, 5, -1), 1);
    expect([...buffers.node]).toEqual([0, 1, 2, 3]);
    expect([...buffers.kinds.filter((_, i) => i % 3 === 2)]).toEqual([
      -1, 0, 5, -1,
    ]);
    // Three stands for the double border of an important entry.
    expect(buffers.kinds[9]).toBe(3);
  });

  it("puts the selection last, so that it is drawn on top", () => {
    buffers.update(focusOn(graph, new Set([0])), new Float32Array(4), 1);
    expect([...buffers.node]).toEqual([2, 3, 1, 0]);
    const opacity = buffers.measures.filter((_, i) => i % 4 === 3);
    expect([...opacity].map((value) => +value.toFixed(2))).toEqual([
      0.08, 0.08, 0.75, 1,
    ]);
    // Looks stay in the order of the graph.
    expect(buffers.looks[0].labelHalo).toBe(true);
  });
});

describe("EdgeBuffers", () => {
  it("keeps each connection's ends and colour together when reordered", () => {
    const buffers = new EdgeBuffers(graph, look);
    buffers.update(focusOn(graph, new Set([0])));
    const xy = Float32Array.of(0, 0, 100, 0, 0, 50, 100, 50);
    buffers.place(xy, new Float32Array(4));
    expect([...buffers.curve]).toEqual([0, 50, 50, 50, 0, 0, 50, 0]);
    expect([...buffers.finish]).toEqual([100, 50, 100, 0]);
    expect(buffers.paint[3]).toBeCloseTo(0.08);
    expect(buffers.paint[7]).toBeCloseTo(0.75);
    expect(buffers.paint[4]).toBeCloseTo(0xef / 255);
  });

  it("copes with a graph without connections", () => {
    const empty = buildLabGraph([], []);
    const buffers = new EdgeBuffers(empty, look);
    buffers.update(focusOn(empty, new Set()));
    buffers.place(new Float32Array(), new Float32Array());
    expect(buffers.curve).toHaveLength(0);
  });
});
