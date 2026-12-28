import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSE_UP } from "../graph-lab/three-shaders";
import { NODE_NUMBERS, NODE_PICTURE, type GraphElement } from "./element-look";
import { GraphDrawing } from "./graph-drawing";
import type { GraphScene } from "./graph-scene";
import type { OverlayLayer } from "./overlay-layer";
import type { PictureStore } from "./picture-store";

/** A node with a picture, styled just enough to be read. */
function node(url: string, x: number): GraphElement {
  const values: Record<string, unknown> = {
    "background-image": [url],
    "background-fit": ["cover"],
    "border-width": 2,
    "underlay-padding": 0,
    "underlay-opacity": 0,
    "overlay-opacity": 0,
    "text-opacity": 0,
  };
  return {
    _private: { rscratch: {} },
    pstyle(name) {
      const value =
        values[name] ?? (name.endsWith("-color") ? [0, 0, 0] : "none");
      return { value, pfValue: value, strValue: String(value) };
    },
    isNode: () => true,
    removed: () => false,
    visible: () => true,
    effectiveOpacity: () => 1,
    position: () => ({ x, y: 0 }),
    width: () => 40,
    height: () => 40,
  };
}

function setup() {
  let time = 0;
  const numbers = new Float32Array(NODE_NUMBERS * 4);
  const copies = { room: () => numbers, show: vi.fn() };
  const store = (side: number) => ({
    side,
    want: vi.fn(),
    layerOf: vi.fn(() => (side > 200 ? 3 : 5)),
    upload: () => false,
    destroy: vi.fn(),
  });
  const stores: ReturnType<typeof store>[] = [];
  const redraw = vi.fn();
  const drawing = new GraphDrawing({
    scene: {
      nodes: copies,
      lines: copies,
      arrows: copies,
      mostPictures: 100,
      setShapes: vi.fn(),
      setPictures: vi.fn(),
      resize: vi.fn(),
      render: vi.fn(),
      destroy: vi.fn(),
    } as unknown as GraphScene,
    overlay: {
      canvas: document.createElement("canvas"),
      draw: vi.fn(),
      resize: vi.fn(),
    } as unknown as OverlayLayer,
    labels: { getLabelText: () => "" },
    redraw,
    prepare: vi.fn(),
    now: () => time,
    createStore: (side) => {
      stores.push(store(side));
      return stores.at(-1) as unknown as PictureStore;
    },
  });
  drawing.resize(800, 600, 1);
  const order = [node("near.png", 0), node("far.png", 5000)];
  const draw = (zoom: number, x = 400) => {
    time += 1000;
    drawing.draw(
      order,
      { zoom, pan: { x, y: 300 } },
      { selection: null, background: null },
      {} as never,
    );
  };
  const wanted = (i: number) =>
    stores[i].want.mock.lastCall![0].map(({ url }: { url: string }) => url);
  const layer = (i: number) => numbers[i * NODE_NUMBERS + NODE_PICTURE];
  return { drawing, draw, stores, wanted, layer, redraw, order };
}

describe("GraphDrawing", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("asks for the pictures in view, and larger ones close up", () => {
    const { draw, wanted, layer } = setup();
    draw(1);
    expect(wanted(0)).toEqual(["near.png"]);
    expect(wanted(1)).toEqual([]);
    expect(layer(0)).toBe(5);
    draw(6);
    expect(wanted(1)).toEqual(["near.png"]);
    expect(layer(0)).toBe(CLOSE_UP + 3);
    draw(1, -4700);
    expect(wanted(0)).toEqual(["far.png"]);
  });

  it("looks again after a quick movement, but not during it", () => {
    const { drawing, draw, stores, redraw, order } = setup();
    draw(1);
    const before = stores[0].want.mock.calls.length;
    const view = (x: number) =>
      drawing.draw(
        order,
        { zoom: 1, pan: { x, y: 300 } },
        { selection: null, background: null },
        {} as never,
      );
    view(300);
    view(200);
    expect(stores[0].want.mock.calls.length).toBe(before);
    vi.runAllTimers();
    expect(redraw).toHaveBeenCalledOnce();
  });

  it("asks for nothing more once it is gone", () => {
    const { drawing, draw, stores, redraw, order } = setup();
    draw(1);
    drawing.draw(
      order,
      { zoom: 1, pan: { x: 0, y: 0 } },
      { selection: null, background: null },
      {} as never,
    );
    drawing.destroy();
    vi.runAllTimers();
    expect(redraw).not.toHaveBeenCalled();
    expect(stores.every(({ destroy }) => destroy.mock.calls.length === 1)).toBe(
      true,
    );
  });
});
