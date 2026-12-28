import { describe, it, expect } from "vitest";
import type { Core } from "cytoscape";
import {
  initGraph,
  preloadGraphCore,
  applyLargeGraphRenderHints,
  isLargeGraphSize,
  LARGE_GRAPH_EDGE_THRESHOLD,
  LARGE_GRAPH_NODE_THRESHOLD,
} from "./index";

describe("preloadGraphCore", () => {
  it("loads the library once and hands the same instance to initGraph", async () => {
    const first = preloadGraphCore();
    expect(preloadGraphCore()).toBe(first);
    const cytoscape = await first;
    expect(typeof cytoscape).toBe("function");
    const cy = await initGraph({ headless: true, elements: [] });
    expect(cy.nodes().length).toBe(0);
    cy.destroy();
  });
});

describe("initGraph renderer", () => {
  const rendererOf = (cy: Core) =>
    (cy as unknown as { options(): { renderer: object } }).options().renderer;

  it("passes the chosen renderer on, and leaves the choice open by default", async () => {
    const renderer = { name: "null", chosenHere: true };
    const cy = await initGraph({ headless: true, renderer });
    expect(rendererOf(cy)).toEqual(renderer);
    cy.destroy();
    const plain = await initGraph({ headless: true });
    expect(rendererOf(plain)).not.toHaveProperty("chosenHere");
    plain.destroy();
  });
});

describe("initGraph adaptive zoom", () => {
  it("should calculate higher minZoom for small graphs", async () => {
    const cy = await initGraph({
      headless: true,
      elements: [
        { group: "nodes", data: { id: "1" } },
        { group: "nodes", data: { id: "2" } },
      ],
    });

    // nodeCount = 2
    // minZoom = max(0.05, 0.3 - 2 * 0.0005) = 0.299
    expect(cy.minZoom()).toBeCloseTo(0.299, 3);
  });

  it("should calculate lower minZoom for large graphs", async () => {
    const manyNodes = Array.from({ length: 1000 }, (_, i) => ({
      group: "nodes",
      data: { id: i.toString() },
    }));

    const cy = await initGraph({
      headless: true,
      elements: manyNodes as any,
    });

    // nodeCount = 1000
    // minZoom = max(0.01, 0.3 - 1000 * 0.0005) = max(0.01, -0.2) = 0.01
    expect(cy.minZoom()).toBe(0.01);
  });

  it("should use a constant maxZoom of 9.0", async () => {
    const manyNodes = Array.from({ length: 1000 }, (_, i) => ({
      group: "nodes",
      data: { id: i.toString() },
    }));

    const cy = await initGraph({
      headless: true,
      elements: manyNodes as any,
    });

    // maxZoom is now constant 9.0
    expect(cy.maxZoom()).toBe(9.0);
  });

  it("should configure wheelSensitivity to 1.0 for smoother scrolling", async () => {
    const cy = await initGraph({
      headless: true,
      elements: [],
    });

    expect((cy as any)._private?.options?.wheelSensitivity).toBe(1.0);
  });

  it("should enable large-graph viewport render shortcuts", async () => {
    // Nodes, not edges: a few thousand real parallel edges make Cytoscape take
    // tens of seconds to build, and the edge limit is covered by
    // `isLargeGraphSize` on its own.
    const manyNodes = Array.from(
      { length: LARGE_GRAPH_NODE_THRESHOLD + 1 },
      (_, i) => ({ group: "nodes", data: { id: `node-${i}` } }),
    );

    const cy = await initGraph({
      headless: true,
      elements: manyNodes as any,
    });

    expect((cy as any)._private?.options?.hideEdgesOnViewport).toBe(true);
    expect((cy as any)._private?.options?.motionBlur).toBe(true);
  });

  it("leaves a graph under the limits alone (negative)", async () => {
    const cy = await initGraph({
      headless: true,
      elements: Array.from({ length: 1625 }, (_, i) => ({
        group: "nodes",
        data: { id: `node-${i}` },
      })) as any,
    });

    expect((cy as any)._private?.options?.hideEdgesOnViewport).toBeFalsy();
    expect((cy as any)._private?.options?.motionBlur).toBeFalsy();
  });
});

describe("initGraph overrides", () => {
  it("lets a caller override the render/interaction knobs the world graph hardcodes", async () => {
    const cy = await initGraph({
      headless: true,
      elements: [{ group: "nodes", data: { id: "1" } }] as any,
      hideLabelsOnViewport: false,
      motionBlur: true,
      minZoom: 0.2,
      maxZoom: 4,
      wheelSensitivity: 0.15,
    });

    expect((cy as any)._private?.options?.hideLabelsOnViewport).toBe(false);
    expect((cy as any)._private?.options?.motionBlur).toBe(true);
    expect(cy.minZoom()).toBe(0.2);
    expect(cy.maxZoom()).toBe(4);
    expect((cy as any)._private?.options?.wheelSensitivity).toBe(0.15);
  });

  it("runs a caller-supplied layout instead of the preset no-op", async () => {
    const cy = await initGraph({
      headless: true,
      elements: [
        { group: "nodes", data: { id: "centre" } },
        { group: "nodes", data: { id: "a" } },
        { group: "edges", data: { id: "e1", source: "centre", target: "a" } },
      ] as any,
      layout: { name: "concentric", fit: false },
    });

    // A concentric layout places nodes; the preset layout (the default)
    // would leave every node at its unset (0,0) position instead.
    const positions = cy.nodes().map((n) => n.position());
    expect(positions[0]).not.toEqual(positions[1]);
  });

  it("defaults every override to the existing world-graph behavior", async () => {
    const withDefaults = await initGraph({
      headless: true,
      elements: [{ group: "nodes", data: { id: "1" } }] as any,
    });

    expect((withDefaults as any)._private?.options?.hideLabelsOnViewport).toBe(
      true,
    );
    expect((withDefaults as any)._private?.options?.wheelSensitivity).toBe(1.0);
    expect(withDefaults.maxZoom()).toBe(9.0);
  });
});

describe("isLargeGraphSize", () => {
  it("flags graphs above the node threshold", () => {
    expect(isLargeGraphSize(LARGE_GRAPH_NODE_THRESHOLD + 1, 0)).toBe(true);
    expect(isLargeGraphSize(LARGE_GRAPH_NODE_THRESHOLD, 0)).toBe(false);
  });

  it("does not flag a vault of about 1,600 entities and a few thousand connections (negative)", () => {
    expect(isLargeGraphSize(1625, 4000)).toBe(false);
  });

  it("flags graphs above the edge threshold", () => {
    expect(isLargeGraphSize(0, LARGE_GRAPH_EDGE_THRESHOLD + 1)).toBe(true);
    expect(isLargeGraphSize(0, LARGE_GRAPH_EDGE_THRESHOLD)).toBe(false);
  });
});

describe("applyLargeGraphRenderHints", () => {
  const makeCy = (overrides: Record<string, unknown> = {}) => {
    const renderer = {
      hideEdgesOnViewport: false,
      motionBlurEnabled: false,
      motionBlur: false,
    };
    const cy = {
      container: () => ({}) as unknown,
      renderer: () => renderer,
      ...overrides,
    } as unknown as Core;
    return { cy, renderer };
  };

  it("patches the live renderer flags when the graph is large", () => {
    const { cy, renderer } = makeCy();

    const applied = applyLargeGraphRenderHints(cy, true);

    expect(applied).toBe(true);
    expect(renderer.hideEdgesOnViewport).toBe(true);
    expect(renderer.motionBlurEnabled).toBe(true);
    expect(renderer.motionBlur).toBe(true);
  });

  it("clears the flags when the graph is no longer large", () => {
    const { cy, renderer } = makeCy();
    renderer.hideEdgesOnViewport = true;
    renderer.motionBlurEnabled = true;
    renderer.motionBlur = true;

    applyLargeGraphRenderHints(cy, false);

    expect(renderer.hideEdgesOnViewport).toBe(false);
    expect(renderer.motionBlurEnabled).toBe(false);
    expect(renderer.motionBlur).toBe(false);
  });

  it("is a no-op for headless graphs without a container", () => {
    const { cy, renderer } = makeCy({ container: () => null });

    const applied = applyLargeGraphRenderHints(cy, true);

    expect(applied).toBe(false);
    expect(renderer.hideEdgesOnViewport).toBe(false);
  });
});
