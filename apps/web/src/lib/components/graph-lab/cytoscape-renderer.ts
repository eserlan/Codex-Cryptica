import type { Core, NodeSingular } from "cytoscape";
import { initGraph } from "graph-engine";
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
    ...nodes.map(({ id, label, type }, i) => ({
      group: "nodes" as const,
      data: { id, label, type, weight: degree[i] },
      position: { x: xy[i * 2], y: xy[i * 2 + 1] },
    })),
    ...links.map(({ source, target, type }, e) => ({
      group: "edges" as const,
      data: { id: `edge-${e}`, source, target, connectionType: type },
    })),
  ];
}

/**
 * The library and styling the main graph uses, driven by the same positions
 * and camera, for comparison.
 */
export class CytoscapeRenderer implements LabRenderer {
  private readonly nodes: NodeSingular[];

  private constructor(
    private readonly cy: Core,
    private readonly element: HTMLElement,
    private readonly xy: Float32Array,
    private size: Size,
  ) {
    this.nodes = cy.nodes().toArray() as NodeSingular[];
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

  setFocus({ nodes }: Focus): void {
    this.cy.batch(() => {
      this.nodes.forEach((node, i) => {
        const selected = nodes[i] === EMPHASIS.strong;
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
    this.cy.destroy();
    this.element.remove();
  }
}
