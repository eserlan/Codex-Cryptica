import { describe, expect, it, vi } from "vitest";
import cytoscape from "cytoscape";
import {
  applyFit,
  fitCamera,
  nodeFitBounds,
  setFitBottomInset,
} from "./fit-bounds";
import { LayoutManager } from "./LayoutManager";
import { syncGraphElements } from "./sync/useGraphSync";

const labelledGraph = (size = { width: 800, height: 600 }) => {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: "preset" },
    style: [
      {
        selector: "node",
        style: {
          width: 20,
          height: 20,
          label: "data(label)",
          "font-size": 10,
          "text-valign": "bottom",
          "text-wrap": "wrap",
          "text-max-width": 80,
        },
      },
    ],
    elements: [
      { data: { id: "a", label: "Top" }, position: { x: 0, y: 0 } },
      { data: { id: "b", label: "Bottom" }, position: { x: 100, y: 100 } },
    ],
  });
  // Headless graphs have no size of their own.
  cy.width = () => size.width;
  cy.height = () => size.height;
  return cy;
};

/** Where the lowest name ends on screen under a camera. */
const lowestPoint = (cy: cytoscape.Core, camera: any) =>
  cy.nodes().boundingBox({ includeLabels: true }).y2 * camera.zoom +
  camera.pan.y;

describe("fitCamera (#5523)", () => {
  it("keeps node names above the toolbar strip", () => {
    const cy = labelledGraph();
    setFitBottomInset(cy, 56);
    const camera: any = fitCamera(cy, 20);
    expect(lowestPoint(cy, camera)).toBeLessThanOrEqual(600 - 56 - 20 + 0.5);
    cy.destroy();
  });

  it("allows for a name Cytoscape has not measured yet", () => {
    const cy = labelledGraph();
    cy.nodes().forEach((node) => {
      node.data("label", "");
    });
    setFitBottomInset(cy, 56);
    const camera: any = fitCamera(cy, 20);
    const nodeBottom =
      cy.nodes().boundingBox({ includeLabels: false }).y2 * camera.zoom +
      camera.pan.y;
    // One 10px line, at the fitted zoom, still fits above the strip.
    expect(nodeBottom + 15 * camera.zoom).toBeLessThanOrEqual(
      600 - 56 - 20 + 0.5,
    );
    cy.destroy();
  });

  it("fits wrapped names when a large graph is filtered down to a few nodes", () => {
    const cy = labelledGraph();
    cy.$("#b").data("label", "A long visible name ".repeat(6));
    cy.add(
      Array.from({ length: 400 }, (_, i) => ({
        group: "nodes" as const,
        data: { id: `hidden-${i}`, label: "Hidden" },
        position: { x: 0, y: 0 },
      })),
    );
    cy.$('[id ^= "hidden-"]').style("display", "none");
    setFitBottomInset(cy, 56);
    const nodesSpy = vi.spyOn(cy, "nodes");
    const camera: any = fitCamera(cy, 20);
    const visibleBounds = cy.$("#a, #b").boundingBox({ includeLabels: true });
    const labelBottom = visibleBounds.y2 * camera.zoom + camera.pan.y;
    expect(nodesSpy).toHaveBeenCalledWith(":visible");
    expect(labelBottom).toBeLessThanOrEqual(600 - 56 - 20 + 0.5);
    cy.destroy();
  });

  it("is used when a guest's graph first fits", async () => {
    const cy = labelledGraph();
    setFitBottomInset(cy, 56);
    const camera: any = fitCamera(cy, 20);
    cy.resize = () => cy;
    await new LayoutManager(cy).apply(
      { reason: "Initial", isInitial: true } as any,
      { isGuest: true } as any,
    );
    expect(cy.zoom()).toBeCloseTo(camera.zoom);
    expect(cy.pan().y).toBeCloseTo(camera.pan.y);
    cy.destroy();
  });

  it("is used when the first elements arrive", () => {
    const cy = cytoscape({ headless: true, styleEnabled: true });
    cy.width = () => 800;
    cy.height = () => 600;
    setFitBottomInset(cy, 56);
    syncGraphElements(cy, {
      elements: [
        { group: "nodes", data: { id: "a" }, position: { x: 0, y: 0 } },
        { group: "nodes", data: { id: "b" }, position: { x: 100, y: 100 } },
      ] as any,
      vaultStatus: "idle",
      initialLoaded: false,
      activeCategories: new Set(),
      activeLabels: new Set(),
      labelFilterMode: "OR",
    } as any);
    expect(cy.pan().y).toBeCloseTo((fitCamera(cy, 40) as any).pan.y);
    cy.destroy();
  });

  it("reserves the strip when fitting a given set of elements", () => {
    const cy = labelledGraph();
    setFitBottomInset(cy, 56);
    const camera: any = fitCamera(cy, 48, cy.elements());
    expect(lowestPoint(cy, camera)).toBeLessThanOrEqual(600 - 56 - 48 + 0.5);
    cy.destroy();
  });

  it("stays within the zoom limits", () => {
    const cy = labelledGraph();
    cy.maxZoom(1.5);
    setFitBottomInset(cy, 56);
    expect((fitCamera(cy, 20) as any).zoom).toBe(1.5);
    cy.destroy();
  });

  it("leaves the fit to Cytoscape when nothing lies over the graph", () => {
    const cy = labelledGraph();
    expect(fitCamera(cy, 20)).toEqual({
      fit: { eles: nodeFitBounds(cy), padding: 20 },
    });
    cy.destroy();
  });

  it("ignores the strip on a canvas too small to hold it (negative)", () => {
    const cy = labelledGraph({ width: 800, height: 90 });
    setFitBottomInset(cy, 56);
    expect(fitCamera(cy, 20)).toHaveProperty("fit");
    cy.destroy();
  });

  it("moves the view when applied", () => {
    const cy = labelledGraph();
    setFitBottomInset(cy, 56);
    const camera: any = fitCamera(cy, 20);
    applyFit(cy, 20);
    expect(cy.zoom()).toBeCloseTo(camera.zoom);
    expect(cy.pan().y).toBeCloseTo(camera.pan.y);
    cy.destroy();
  });
});

describe("nodeFitBounds", () => {
  it("covers every node's own box", () => {
    const cy = cytoscape({
      headless: true,
      styleEnabled: true,
      layout: { name: "preset" },
      style: [
        {
          selector: "node",
          style: { width: 20, height: 20, label: "data(label)" },
        },
      ],
      elements: [
        {
          data: { id: "a", label: "A very long label ".repeat(10) },
          position: { x: 0, y: 0 },
        },
        { data: { id: "b" }, position: { x: 100, y: 50 } },
        { data: { id: "ab", source: "a", target: "b" } },
      ],
    });
    const bb = nodeFitBounds(cy);
    // Node boxes: 20px plus a 1px border either side.
    expect(bb.x1).toBeCloseTo(-10, -0.5);
    expect(bb.x2).toBeCloseTo(110, -0.5);
    expect(bb.y2).toBeCloseTo(60, -0.5);
    cy.destroy();
  });

  it("falls back to fitting all elements when no node is displayed (negative)", () => {
    const cy = cytoscape({ headless: true, styleEnabled: true, elements: [] });
    const target = nodeFitBounds(cy);
    expect(typeof target.boundingBox).toBe("function");
    expect(target.length).toBe(0);
    cy.destroy();
  });
});
