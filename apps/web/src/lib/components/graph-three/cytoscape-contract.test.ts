import cytoscape, { type Core } from "cytoscape";
import { getGraphStyles } from "graph-engine";
import { DEFAULT_CATEGORIES, THEMES, type StylingTemplate } from "schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ARROW_NUMBERS, LINE_NUMBERS, NODE_NUMBERS } from "./element-look";
import { ThreeGraphRenderer } from "./three-graph-renderer";

/** Stands in for the graphics card, and keeps the numbers it was given. */
const { FakeScene } = vi.hoisted(() => {
  class FakeCopies {
    numbers = new Float32Array();
    count = 0;
    constructor(private readonly stride: number) {}
    room(count: number) {
      const size = count * this.stride;
      if (size > this.numbers.length) this.numbers = new Float32Array(size);
      return this.numbers;
    }
    show(count: number) {
      this.count = count;
    }
    rows() {
      return Array.from({ length: this.count }, (_, i) =>
        Array.from(
          this.numbers.subarray(i * this.stride, (i + 1) * this.stride),
        ),
      );
    }
  }
  class FakeScene {
    static latest: FakeScene;
    canvas = document.createElement("canvas");
    lines = new FakeCopies(22);
    arrows = new FakeCopies(8);
    nodes = new FakeCopies(21);
    mostPictures = 256;
    destroyed = false;
    views: unknown[] = [];
    shapes: boolean[] = [];
    constructor() {
      FakeScene.latest = this;
    }
    setShapes(...shapes: boolean[]) {
      this.shapes = shapes;
    }
    setPictures() {}
    resize() {}
    render(view: unknown) {
      this.views.push(view);
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { FakeScene };
});
vi.mock("./graph-scene", () => ({ GraphScene: FakeScene }));

const text = {
  drawn: [] as string[],
  measureText: (value: string) => ({ width: value.length * 6 }),
  fillText(value: string) {
    this.drawn.push(value.trim());
  },
};
/** Accepts every other drawing call without doing anything. */
const context = new Proxy(text as Record<string, any>, {
  get: (target, name: string) => target[name] ?? (() => {}),
});

let cy: Core;
let container: HTMLElement;

function graph(theme: StylingTemplate = THEMES.workspace) {
  cytoscape("renderer", "three" as never, ThreeGraphRenderer as never);
  return cytoscape({
    container,
    renderer: { name: "three" },
    style: getGraphStyles(
      theme,
      DEFAULT_CATEGORIES,
      false,
      false,
      true,
      false,
      false,
    ),
    layout: { name: "preset" },
    elements: [
      {
        data: { id: "a", label: "Ada", type: "character", weight: 1 },
        position: { x: 0, y: 0 },
      },
      {
        data: { id: "b", label: "Bree", type: "location", weight: 5 },
        position: { x: 200, y: 0 },
      },
      {
        data: { id: "c", label: "Cairn", type: "note", weight: 1 },
        position: { x: 0, y: 200 },
      },
      { data: { id: "ab", source: "a", target: "b", label: "knows" } },
      { data: { id: "ba", source: "b", target: "a", label: "fears" } },
      { data: { id: "ac", source: "a", target: "c", label: "holds" } },
    ],
  } as never);
}

const scene = () => FakeScene.latest;
const frame = () =>
  new Promise<void>((done) => {
    text.drawn = [];
    cy.one("render", () => done());
    cy.forceRender();
  });
const nodeAt = (x: number, y: number) =>
  scene()
    .nodes.rows()
    .find((row) => row[0] === x && row[1] === y);

beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as never,
  );
  container = document.createElement("div");
  Object.defineProperties(container, {
    clientWidth: { value: 800 },
    clientHeight: { value: 600 },
  });
  container.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  document.body.append(container);
  cy = graph();
  await frame();
});

afterEach(() => {
  if (!cy.destroyed()) cy.destroy();
  container.remove();
  vi.restoreAllMocks();
});

describe("The Three.js drawing inside Cytoscape", () => {
  it("draws every element with the look its style gives it", () => {
    expect(scene().nodes.count).toBe(3);
    expect(scene().arrows.count).toBe(3);
    const node = nodeAt(200, 0)!;
    expect(node).toHaveLength(NODE_NUMBERS);
    expect(node[14]).toBe(cy.$id("b").width() / 2);
    expect(node[15]).toBe(cy.$id("b").numericStyle("border-width"));
    expect(node[17]).toBe(1);
    expect(text.drawn).toEqual(["Ada", "Bree", "Cairn"]);
  });

  it("bends connections that share both ends, and stops them at the arrow", () => {
    const lines = scene().lines.rows();
    expect(lines[0]).toHaveLength(LINE_NUMBERS);
    const arrows = scene().arrows.rows();
    expect(arrows[0]).toHaveLength(ARROW_NUMBERS);
    // "ab" and "ba" bend away from each other; "ac" runs straight down.
    expect(Math.abs(lines[0][3])).toBeGreaterThan(5);
    expect(lines[2][0]).toBeCloseTo(0);
    expect(lines[2][2]).toBeCloseTo(0);
    expect(lines[2][5]).toBeCloseTo(arrows[2][1] - arrows[2][3] * 0.3);
  });

  it("follows a node that moves, and draws a dragged one on top", async () => {
    cy.$id("a").position({ x: 50, y: 60 });
    await frame();
    expect(nodeAt(50, 60)).toBeDefined();
    expect(scene().lines.rows()[2][0]).toBeGreaterThan(5);
    expect(scene().nodes.rows()[0].slice(0, 2)).toEqual([50, 60]);
    // What Cytoscape itself does when a drag starts.
    const renderer = (cy as any).renderer();
    (cy.$id("a") as any)[0]._private.grabbed = true;
    renderer.updateCachedGrabbedEles();
    await frame();
    expect(scene().nodes.rows()[2].slice(0, 2)).toEqual([50, 60]);
  });

  it("leaves out what is filtered or removed", async () => {
    cy.$id("c").addClass("category-filtered-out");
    await frame();
    expect(scene().nodes.count).toBe(2);
    expect(scene().lines.count).toBe(2);
    cy.$id("b").remove();
    await frame();
    expect(scene().nodes.count).toBe(1);
    expect(scene().lines.count).toBe(0);
    expect(text.drawn).toEqual(["Ada"]);
  });

  it("fades and labels elements by their classes", async () => {
    cy.$id("c").addClass("dimmed");
    cy.$id("ab").addClass("neighborhood");
    await frame();
    expect(nodeAt(0, 200)![17]).toBeCloseTo(0.08);
    expect(text.drawn).toEqual(["knows", "Ada", "Bree"]);
  });

  it("draws elements added later", async () => {
    cy.add({ data: { id: "d", label: "Dun" }, position: { x: 90, y: 90 } });
    await frame();
    expect(nodeAt(90, 90)).toBeDefined();
    expect(text.drawn).toContain("Dun");
  });

  it("only moves the camera when the view moves", async () => {
    const before = scene().nodes.numbers.slice();
    const shapes = vi.spyOn(scene(), "setShapes");
    cy.viewport({ zoom: 1.5, pan: { x: 10, y: 20 } });
    await frame();
    expect(scene().views.at(-1)).toEqual({ zoom: 1.5, pan: { x: 10, y: 20 } });
    expect(shapes).not.toHaveBeenCalled();
    expect(scene().nodes.numbers).toEqual(before);
  });

  it("knows the Fantasy theme's shields", async () => {
    expect(scene().shapes[0]).toBe(false);
    cy.destroy();
    cy = graph(THEMES.fantasy);
    await frame();
    expect(scene().shapes[0]).toBe(true);
  });

  it("frees the graphics card when the graph closes", () => {
    cy.destroy();
    expect(scene().destroyed).toBe(true);
    expect(container.querySelector("canvas")).toBeNull();
  });
});
