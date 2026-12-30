import type { Core, EdgeSingular, NodeSingular } from "cytoscape";
import { initGraph, setupGraphEvents } from "graph-engine";
import {
  EMPHASIS,
  type Camera,
  type Focus,
  type LabGraph,
  type Size,
} from "graph-lab-engine";
import type { LabRenderer, NodeArt, RendererOptions } from "./lab-renderer";

function toElements({ nodes, links, degree }: LabGraph, xy: Float32Array) {
  return [
    ...nodes.map(({ image: _image, position: _position, ...data }, i) => ({
      group: "nodes" as const,
      data: { ...data, weight: data.weight ?? degree[i] },
      position: { x: xy[i * 2], y: xy[i * 2 + 1] },
    })),
    ...links.map(({ source, target, type, label = type }, e) => ({
      group: "edges" as const,
      data: { id: `edge-${e}`, source, target, label, connectionType: type },
    })),
  ];
}

/** How long after the last movement Cytoscape draws in full again. */
const SETTLE_MS = 150;

const FOCUS_CLASSES: Record<number, string> = {
  [EMPHASIS.faded]: "dimmed",
  [EMPHASIS.normal]: "",
  [EMPHASIS.second]: "secondary-neighborhood",
  [EMPHASIS.near]: "neighborhood",
  [EMPHASIS.selected]: "neighborhood",
};
const ALL_FOCUS_CLASSES = "dimmed neighborhood secondary-neighborhood";

/** The parts of Cytoscape's renderer that its own gestures use. */
interface GestureRenderer {
  data: { wheelZooming?: boolean };
  redrawHint(group: "eles", redraw: boolean): void;
  redraw(): void;
}

/**
 * The library and styling the main graph uses, driven by the same positions
 * and camera, for comparison.
 */
export class CytoscapeRenderer implements LabRenderer {
  private readonly nodes: NodeSingular[];
  private readonly edges: EdgeSingular[];
  private readonly stopEvents: () => void;
  private settling: ReturnType<typeof setTimeout> | undefined;

  private constructor(
    private readonly cy: Core,
    private readonly element: HTMLElement,
    private readonly xy: Float32Array,
    private size: Size,
  ) {
    this.nodes = cy.nodes().toArray() as NodeSingular[];
    this.edges = cy.edges().toArray() as EdgeSingular[];
    // Less detail when zoomed out, and names that do not overlap.
    this.stopEvents = setupGraphEvents(cy, {});
  }

  static async create(
    { host, graph, xy, size }: RendererOptions,
    style: any[],
  ): Promise<CytoscapeRenderer> {
    const element = document.createElement("div");
    // The page handles all input, so both renderers behave the same.
    element.style.cssText = "position:absolute;inset:0;pointer-events:none";
    host.append(element);
    try {
      const cy = await initGraph({
        container: element,
        elements: toElements(graph, xy) as any,
        style,
      });
      return new CytoscapeRenderer(cy, element, xy, size);
    } catch (error) {
      element.remove();
      throw error;
    }
  }

  draw(camera: Camera, moved: boolean): void {
    const { cy, nodes, xy, size } = this;
    if (moved) {
      cy.batch(() => {
        nodes.forEach((node, i) =>
          node.position({ x: xy[i * 2], y: xy[i * 2 + 1] }),
        );
      });
    } else {
      this.slide();
    }
    cy.viewport({
      zoom: camera.zoom,
      pan: {
        x: size.width / 2 - camera.x * camera.zoom,
        y: size.height / 2 - camera.y * camera.zoom,
      },
    });
  }

  resize(size: Size): void {
    this.size = size;
    this.cy.resize();
  }

  setFocus({ nodes, edges }: Focus): void {
    const { cy } = this;
    cy.batch(() => {
      const apply = (
        elements: (NodeSingular | EdgeSingular)[],
        emphasis: Uint8Array,
      ) =>
        elements.forEach((element, i) => {
          element.addClass(FOCUS_CLASSES[emphasis[i]]);
        });
      cy.elements().removeClass(ALL_FOCUS_CLASSES);
      apply(this.nodes, nodes);
      apply(this.edges, edges);
      this.nodes.forEach((node, i) => {
        const selected = nodes[i] === EMPHASIS.selected;
        if (node.selected() === selected) return;
        if (selected) node.select();
        else node.unselect();
      });
    });
  }

  setArt(node: number, { url, silhouette }: NodeArt): void {
    this.nodes[node]?.data({
      resolvedImage: url,
      ...(silhouette ? { isSilhouette: true } : {}),
    });
  }

  destroy(): void {
    clearTimeout(this.settling);
    this.stopEvents();
    this.cy.destroy();
    this.element.remove();
  }

  /**
   * While the main graph moves, Cytoscape slides a picture of it and draws it
   * properly afterwards. It only does so for its own gestures, so this marks
   * the page's gestures as one of those.
   */
  private slide(): void {
    const renderer = (
      this.cy as unknown as { renderer(): GestureRenderer }
    ).renderer();
    renderer.data.wheelZooming = true;
    clearTimeout(this.settling);
    this.settling = setTimeout(() => {
      renderer.data.wheelZooming = false;
      renderer.redrawHint("eles", true);
      renderer.redraw();
    }, SETTLE_MS);
  }
}
