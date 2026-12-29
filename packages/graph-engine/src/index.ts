import type { Core } from "cytoscape";
import { nodeFitBounds } from "./fit-bounds";

export { applyFit, fitCamera, setFitBottomInset } from "./fit-bounds";
export * from "./transformer";
export * from "./layouts/timeline";
export * from "./layouts/orbit";
export * from "./renderer/overlays";
export * from "./renderer/community-hulls";
export * from "./communities";
export * from "./defaults";
export * from "./LayoutManager";
export * from "./GraphStyles";
export * from "./events/useGraphEvents";
export * from "./events/label-culling";
export * from "./sync/useGraphSync";
export * from "./sync/ImageManager";

export interface GraphOptions {
  container?: HTMLElement;
  elements?: any[];
  style?: any[];
  headless?: boolean;
  /** Cytoscape layout to run at construction. Defaults to "preset" — callers
   * that lay out elements themselves (the world graph via LayoutManager) rely
   * on this; a small, fixed-shape graph can pass e.g. `{ name: "concentric" }`
   * to skip that step. */
  layout?: any;
  /**
   * Render/interaction knobs tuned by default for a large, panning world
   * graph (labels hidden while moving, coarse wheel steps, zooming
   * out as far as anyone needs). A small, contained graph — a handful of nodes
   * in a fixed box — wants the opposite: labels always readable, gentler
   * zoom, and its own fixed bounds. All default to the existing world-graph
   * behavior, so omitting them changes nothing for existing callers.
   */
  hideLabelsOnViewport?: boolean;
  motionBlur?: boolean;
  minZoom?: number;
  maxZoom?: number;
  wheelSensitivity?: number;
  /** A renderer registered with Cytoscape, to draw instead of its own. */
  renderer?: { name: string };
}

/**
 * Above either limit the graph culls to a focus view and drops images, curved
 * edges and arrowheads. They were 700 and 1,800 before the graph got faster;
 * a vault of about 1,600 entities now renders in full. Edges are what cost the
 * most to draw, so that limit is lower relative to the node one.
 */
export const LARGE_GRAPH_NODE_THRESHOLD = 3000;
export const LARGE_GRAPH_EDGE_THRESHOLD = 6000;

/** Single source of truth for the large-graph perf-mode threshold. */
export const isLargeGraphSize = (nodeCount: number, edgeCount: number) =>
  nodeCount > LARGE_GRAPH_NODE_THRESHOLD ||
  edgeCount > LARGE_GRAPH_EDGE_THRESHOLD;

/**
 * Re-applies the large-graph viewport render hints to a *live* cy instance.
 *
 * `hideEdgesOnViewport` and `motionBlur` are renderer-level flags that
 * cytoscape only copies into the renderer once, at construction. On the normal
 * async-load path the graph is still empty when `initGraph` runs (the vault's
 * active id is set before its entities stream in), so those flags init to
 * `false` and never turn on as the graph grows large. The per-frame render path
 * reads the renderer properties directly, so patching them here makes the
 * optimisations actually engage without recreating the instance.
 *
 * No-op for headless graphs (no canvas renderer to tune). Returns whether the
 * hints were applied, for testability.
 */
export const applyLargeGraphRenderHints = (
  cy: Core,
  isLarge: boolean,
): boolean => {
  const withRenderer = cy as unknown as {
    renderer?: () =>
      | {
          hideEdgesOnViewport?: boolean;
          motionBlurEnabled?: boolean;
          motionBlur?: boolean;
        }
      | null
      | undefined;
    container?: () => unknown;
  };
  // Headless graphs use a null renderer that never paints — nothing to tune.
  if (withRenderer.container?.() == null) return false;
  const renderer = withRenderer.renderer?.();
  if (!renderer) return false;
  renderer.hideEdgesOnViewport = isLarge;
  renderer.motionBlurEnabled = isLarge;
  renderer.motionBlur = isLarge;
  return true;
};

// Cache the imported modules so we don't re-register plugins
let corePromise: Promise<any> | null = null;

/**
 * Starts fetching Cytoscape and its layout plugin without waiting for them.
 * The graph is otherwise only requested once the vault's data is in, so the
 * library download and parse would sit behind the vault load on every open.
 */
export const preloadGraphCore = (): Promise<any> => {
  if (!corePromise) {
    corePromise = (async () => {
      try {
        const [cytoscapeModule, fcoseModule] = await Promise.all([
          import("cytoscape"),
          import("cytoscape-fcose"),
        ]);

        const cytoscape = cytoscapeModule.default;
        const fcose = fcoseModule.default;

        cytoscape.use(fcose);
        return cytoscape;
      } catch (err) {
        corePromise = null;
        throw err;
      }
    })();
  }
  return corePromise;
};

/**
 * Far enough out to see any vault whole. It doesn't depend on the number of
 * entries: the world graph is created before the vault has loaded, so a limit
 * worked out here would always be the one for an empty graph.
 */
const MIN_ZOOM = 0.01;

export const initGraph = async (options: GraphOptions) => {
  const cytoscape = await preloadGraphCore();

  const nodeCount = (options.elements || []).filter(
    (el) => el.group === "nodes" || (!el.group && el.data && !el.data.source),
  ).length;
  const edgeCount = (options.elements || []).filter(
    (el) => el.group === "edges" || (!el.group && el.data?.source),
  ).length;
  const isLargeGraph = isLargeGraphSize(nodeCount, edgeCount);

  const cy = (cytoscape as unknown as (opt: any) => Core)({
    container: options.container,
    headless: options.headless,
    elements: options.elements || [],
    style: options.style || [
      {
        selector: "node",
        style: {
          "background-color": "#666",
          label: (node: any) =>
            node.data("isPast") ? `${node.data("label")}*` : node.data("label"),
        },
      },
      {
        selector: "edge",
        style: {
          width: 3,
          "line-color": "#ccc",
          "target-arrow-color": "#ccc",
          "target-arrow-shape": "triangle",
          "curve-style": "bezier",
        },
      },
    ],
    // Cytoscape's preset layout fits by default, measuring every label and
    // edge: 0.9 s warm and about 3 s on first load for a 1,625-node vault,
    // against 70 ms to construct without it. The view is fitted to the nodes'
    // own extent just below instead.
    layout: options.layout ?? {
      name: "preset",
      fit: false,
    },
    // Rendering Optimizations
    hideLabelsOnViewport: options.hideLabelsOnViewport ?? true,
    hideEdgesOnViewport: isLargeGraph,
    textureOnViewport: true,
    motionBlur: options.motionBlur ?? isLargeGraph,
    motionBlurOpacity: 0.08,
    // Cap DPR at 1.5 — on 2× retina "auto" rasterises at 4× pixel area,
    // which dominates GPU cost for large graphs. 1.5 is imperceptible to
    // users while halving rasterisation work on HiDPI displays.
    pixelRatio:
      typeof window !== "undefined"
        ? Math.min(window.devicePixelRatio || 1, 1.5)
        : 1,
    minZoom: options.minZoom ?? MIN_ZOOM,
    maxZoom: options.maxZoom ?? 9.0,
    wheelSensitivity: options.wheelSensitivity ?? 1.0,
    ...(options.renderer && { renderer: options.renderer }),
  });
  if (!options.layout && !options.headless && cy.nodes().length > 0) {
    cy.fit(nodeFitBounds(cy), 30);
  }
  return cy;
};
