import { describe, expect, it } from "vitest";
import {
  buildLabGraph,
  fitCamera,
  pickEdge,
  pickLabels,
  pickNode,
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

  it("separates nodes that share a position", () => {
    const { start } = buildLabGraph([at("a", 3, 3), at("b", 3, 3)], []);
    expect([start[0], start[1]]).not.toEqual([start[2], start[3]]);
  });
});

describe("sampleGraph", () => {
  it("is repeatable and has the promised size", () => {
    const graph = sampleGraph(1600, ["npc", "location"]);
    expect(graph.nodes).toHaveLength(1600);
    expect(graph.links).toHaveLength(1600 * 5.6);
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

  it("labels hubs first, without overlap, and only on screen", () => {
    const hub = at("hub", 0, 0);
    const crowd = Array.from({ length: 12 }, (_, i) => at(`n${i}`, i, 0));
    const graph = buildLabGraph(
      [...crowd, hub, at("far", 9000, 0)],
      crowd.map(({ id }) => link("hub", id)),
    );
    const view = { x: 0, y: 0, zoom: 1 };
    const labels = pickLabels(graph, graph.start, view, size, 50);
    expect(labels[0]).toBe(graph.indexById.get("hub"));
    expect(labels).not.toContain(graph.indexById.get("far"));
    expect(labels.length).toBeLessThan(5);
    const tiny = { ...view, zoom: 0.05 };
    expect(pickLabels(graph, graph.start, tiny, size, 50)).toEqual([]);
  });
});
