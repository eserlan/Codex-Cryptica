import { describe, expect, it } from "vitest";
import {
  buildLabGraph,
  fitCamera,
  pickEdge,
  pickLabels,
  pickNode,
  pointOnEdge,
  sampleGraph,
  toScreen,
  toWorld,
  zoomAt,
  MAX_ZOOM,
} from "../src";

const size = { width: 800, height: 600 };
const at = (id: string, x: number, y: number) => ({
  id,
  label: id,
  type: "note",
  position: { x, y },
});
const link = (source: string, target: string) => ({
  source,
  target,
  type: "ally",
});

describe("buildLabGraph", () => {
  it("indexes links and counts connections", () => {
    const graph = buildLabGraph(
      [at("a", 0, 0), at("b", 1, 0), at("c", 2, 0)],
      [link("a", "b"), link("c", "b")],
    );
    expect([...graph.edges]).toEqual([0, 1, 2, 1]);
    expect([...graph.degree]).toEqual([1, 2, 1]);
    expect(graph.byDegree[0]).toBe(1);
  });

  it("drops links to missing nodes and to the node itself", () => {
    const graph = buildLabGraph(
      [at("a", 0, 0)],
      [link("a", "gone"), link("a", "a")],
    );
    expect(graph.links).toEqual([]);
    expect([...graph.degree]).toEqual([0]);
  });

  it("counts a repeated link once, and spreads links between one pair", () => {
    const graph = buildLabGraph(
      [at("a", 0, 0), at("b", 100, 0), at("c", 200, 0)],
      [
        link("a", "b"),
        link("a", "b"),
        link("b", "a"),
        { ...link("a", "b"), type: "enemy" },
        link("b", "c"),
      ],
    );
    expect(graph.links).toHaveLength(4);
    // Reversed links measure from the other side: 40 up, straight, 40 down.
    expect([...graph.bends]).toEqual([-40, -0, 40, 0]);
    expect(pointOnEdge(graph, graph.start, 0, 0.5)).toEqual({ x: 50, y: -20 });
  });

  it("sizes nodes by the weight they are given", () => {
    const { radius } = buildLabGraph([{ ...at("a", 0, 0), weight: 12 }], []);
    expect([...radius]).toEqual([48]);
  });

  it("separates nodes that share a position", () => {
    const { start } = buildLabGraph([at("a", 3, 3), at("b", 3, 3)], []);
    expect([start[0], start[1]]).not.toEqual([start[2], start[3]]);
  });
});

describe("sampleGraph", () => {
  it("is repeatable and has the promised size", () => {
    const graph = sampleGraph(1600, ["npc", "location"]);
    expect(graph.nodes).toHaveLength(1600);
    // Repeated links are merged, so slightly fewer than three each.
    expect(graph.links.length / 1600).toBeCloseTo(3, 1);
    expect(sampleGraph(1600, ["npc", "location"]).edges).toEqual(graph.edges);
  });

  it.each([0, 1, 2, 41])("finishes for %i nodes", (count) => {
    expect(sampleGraph(count, []).nodes).toHaveLength(count);
  });
});

describe("viewport", () => {
  const camera = { x: 50, y: -20, zoom: 0.5 };

  it("converts between screen and world", () => {
    const point = { x: 123, y: 456 };
    expect(toScreen(camera, size, toWorld(camera, size, point))).toEqual(point);
  });

  it("zooms around the pointer and respects the limit", () => {
    const pointer = { x: 700, y: 100 };
    const before = toWorld(camera, size, pointer);
    const zoomed = zoomAt(camera, size, pointer, 1000);
    expect(zoomed.zoom).toBe(MAX_ZOOM);
    expect(toWorld(zoomed, size, pointer).x).toBeCloseTo(before.x);
    expect(toWorld(zoomed, size, pointer).y).toBeCloseTo(before.y);
  });

  it("fits every node, and copes with none", () => {
    const graph = buildLabGraph([at("a", -4000, 0), at("b", 4000, 900)], []);
    const fitted = fitCamera(graph, graph.start, size);
    for (const node of graph.nodes) {
      const { x, y } = toScreen(fitted, size, node.position!);
      // Half a label still fits beside the outermost node.
      expect(x).toBeGreaterThan(60);
      expect(x).toBeLessThan(size.width - 60);
      expect(y > 0 && y < size.height).toBe(true);
    }
    const empty = buildLabGraph([], []);
    expect(fitCamera(empty, empty.start, size).zoom).toBe(1);
  });

  it("finds the node or edge under a point", () => {
    const graph = buildLabGraph(
      [at("a", 0, 0), at("b", 400, 0)],
      [link("a", "b")],
    );
    expect(pickNode(graph, graph.start, { x: 395, y: 5 })).toBe(1);
    expect(pickNode(graph, graph.start, { x: 200, y: 0 })).toBe(-1);
    expect(pickEdge(graph, graph.start, { x: 200, y: 3 }, 5)).toBe(0);
    expect(pickEdge(graph, graph.start, { x: 200, y: 9 }, 5)).toBe(-1);
    expect(pickEdge(graph, graph.start, { x: 500, y: 0 }, 5)).toBe(-1);
  });

  it("tells links between the same two nodes apart", () => {
    const graph = buildLabGraph(
      [at("a", 0, 0), at("b", 400, 0)],
      [link("a", "b"), link("b", "a")],
    );
    const middles = [0, 1].map((e) => pointOnEdge(graph, graph.start, e, 0.5));
    expect(middles.map(({ y }) => y)).toEqual([-10, 10]);
    expect(middles.map((m) => pickEdge(graph, graph.start, m, 5))).toEqual([
      0, 1,
    ]);
    expect(pickEdge(graph, graph.start, { x: 200, y: 0 }, 5)).toBe(-1);
  });

  it("labels the highest rank first, without overlap, and only on screen", () => {
    const names = ["left", "overlaps", "chosen", "right", "far"];
    const places = [0, 30, 50, 200, 9000];
    const graph = buildLabGraph(
      names.map((id, i) => at(id, places[i], 0)),
      [link("left", "right")],
    );
    const pick = (ranks: Record<string, number>) =>
      pickLabels(
        graph,
        { x: 0, y: 0, zoom: 1 },
        size,
        (i) => ranks[names[i]] ?? 0,
        (i) =>
          names[i] === "right"
            ? null
            : { x: places[i], y: 8, width: 60, height: 10 },
      ).map((i) => names[i]);
    expect(pick({})).toEqual(["left"]);
    expect(pick({ overlaps: 1 })).toEqual(["overlaps"]);
    expect(pick({ overlaps: 3, chosen: 4 })).toEqual(["chosen", "overlaps"]);
  });
});
