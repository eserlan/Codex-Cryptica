import type { Core } from "cytoscape";
import type { GraphElement, LabelSource } from "./element-look";
import { GraphDrawing, type DrawingOrder } from "./graph-drawing";
import { GraphScene } from "./graph-scene";
import { OverlayLayer, type OverlayColours } from "./overlay-layer";

const MAX_PIXEL_RATIO = 2;

/**
 * What Cytoscape gives every renderer registered with it: input handling, hit
 * testing, geometry and the frame loop. Only the drawing is ours.
 */
interface BaseRenderer extends LabelSource {
  cy: Core;
  container: HTMLElement;
  /** Cytoscape's input handling keeps where the background is pressed here. */
  data: { bgActivePosistion?: { x: number; y: number } };
  selection: [number, number, number, number, number];
  hoverData: { selecting?: boolean };
  touchData: { selecting?: boolean };
  redraw(): void;
  getCachedZSortedEles(): { nondrag: GraphElement[]; drag: GraphElement[] };
  onUpdateEleCalcs(
    changed: (willDraw: boolean, elements: ArrayLike<GraphElement>) => void,
  ): void;
  recalculateRenderedStyle(elements: ArrayLike<GraphElement>): void;
  findContainerClientCoords(): number[];
}

interface ThreeGraphRenderer extends BaseRenderer {
  drawing: GraphDrawing;
  drawingOrder: { drag: GraphElement[]; all: DrawingOrder } | undefined;
}

function coloursOf(cy: Core): OverlayColours {
  const style = cy.style() as unknown as {
    core(name: string): { value: any; pfValue: any };
  };
  const colour = (name: string) => `rgb(${style.core(name).value.join(",")})`;
  return {
    selection: colour("selection-box-color"),
    selectionBorder: colour("selection-box-border-color"),
    selectionOpacity: style.core("selection-box-opacity").value,
    selectionBorderWidth: style.core("selection-box-border-width").value,
    press: colour("active-bg-color"),
    pressOpacity: style.core("active-bg-opacity").value,
    pressSize: style.core("active-bg-size").pfValue,
  };
}

/**
 * A Cytoscape renderer that draws with Three.js. Cytoscape builds a subclass of
 * its base renderer from this function and its prototype, so it can't be a
 * class, and no name here may be one the base renderer already uses.
 */
export function ThreeGraphRenderer(this: ThreeGraphRenderer) {
  const { container, cy } = this;
  this.data = {};
  const scene = new GraphScene();
  const overlay = new OverlayLayer();
  const layers = document.createElement("div");
  layers.dataset.graphDrawing = "three";
  layers.style.cssText =
    "position:absolute;inset:0;overflow:hidden;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent";
  for (const canvas of [scene.canvas, overlay.canvas]) {
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    layers.append(canvas);
  }
  container.append(layers);

  this.drawing = new GraphDrawing({
    scene,
    overlay,
    labels: this,
    redraw: () => this.redraw(),
    prepare: (elements) => this.recalculateRenderedStyle(elements),
  });
  this.onUpdateEleCalcs((_willDraw, elements) =>
    this.drawing.invalidate(Array.from(elements)),
  );
  scene.canvas.addEventListener("webglcontextrestored", () => this.redraw());
  // The base renderer already has a `destroy` of its own.
  cy.one("destroy", () => {
    this.drawing.destroy();
    layers.remove();
  });
}

ThreeGraphRenderer.prototype = {
  /** Every frame draws everything, so there is nothing to keep track of. */
  redrawHint() {},
  /** Only the canvas renderer draws shapes one by one. */
  nodeShapeImpl() {},
  arrowShapeImpl() {},
  renderTo() {
    throw new Error("The Three.js drawing can't be exported as an image");
  },

  matchCanvasSize(this: ThreeGraphRenderer) {
    const [, , width, height] = this.findContainerClientCoords();
    const ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
    this.drawing.resize(width, height, ratio);
  },

  render(this: ThreeGraphRenderer) {
    const { cy, selection, data } = this;
    const selecting = this.hoverData.selecting || this.touchData.selecting;
    const [x1, y1, x2, y2, active] = selection;
    this.drawing.draw(
      orderOf(this),
      { zoom: cy.zoom(), pan: { ...cy.pan() } },
      {
        selection: selecting && active ? [x1, y1, x2, y2] : null,
        background: data.bgActivePosistion ?? null,
      },
      coloursOf(cy),
    );
    cy.emit("render");
  },
};

/** Dragged elements last, so they are on top. The same list until it changes. */
function orderOf(renderer: ThreeGraphRenderer): DrawingOrder {
  const { nondrag, drag } = renderer.getCachedZSortedEles();
  if (renderer.drawingOrder?.drag !== drag)
    renderer.drawingOrder = { drag, all: [...nondrag, ...drag] };
  return renderer.drawingOrder.all;
}
