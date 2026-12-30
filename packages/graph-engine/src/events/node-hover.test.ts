import { describe, expect, it, vi } from "vitest";
import cytoscape from "cytoscape";
import { onNodeHover } from "./node-hover";

function setup() {
  const cy = cytoscape({
    headless: true,
    elements: [{ data: { id: "a" } }, { data: { id: "b" } }],
  });
  const log: string[] = [];
  const stop = onNodeHover(cy, {
    enter: (n) => log.push(`enter ${n.id()}`),
    leave: (n) => log.push(`leave ${n.id()}`),
  });
  /** An event as Cytoscape sends it for something the browser reported. */
  const send = (on: string | null, type: string, originalEvent = {}) =>
    (on ? cy.$id(on) : cy).emit({ type, originalEvent } as any);
  return { cy, log, stop, send };
}

describe("onNodeHover", () => {
  it("follows the mouse from node to node", () => {
    const { log, send } = setup();
    send("a", "mouseover");
    send("a", "mousemove");
    send("a", "mouseout");
    send("b", "mouseover");
    expect(log).toEqual(["enter a", "leave a", "enter b"]);
  });

  it.each([null, "a", "b"])("ends when the graph is touched (%s)", (on) => {
    const { log, send } = setup();
    send("a", "mouseover");
    send(on, "touchstart");
    expect(log).toEqual(["enter a", "leave a"]);
  });

  it("ends when the mouse leaves the graph, and starts again on return", () => {
    const { log, send } = setup();
    send("a", "mouseover");
    send(null, "mouseout", { relatedTarget: null });
    send("a", "mousemove", { buttons: 0 });
    expect(log).toEqual(["enter a", "leave a", "enter a"]);
  });

  it("keeps going when the mouse only crosses layers of the graph (negative)", () => {
    const { cy, log, send } = setup();
    const layer = {};
    vi.spyOn(cy, "container").mockReturnValue({
      contains: (el: unknown) => el === layer,
    } as any);
    send("a", "mouseover");
    send(null, "mouseout", { relatedTarget: layer });
    expect(log).toEqual(["enter a"]);
  });

  it("ignores made-up mouse events after a touch, and dragging (negative)", () => {
    const { log, send } = setup();
    const touch = { sourceCapabilities: { firesTouchEvents: true } };
    send("a", "mouseover", touch);
    send("a", "mousemove", touch);
    send("a", "mousemove", { buttons: 1 });
    expect(log).toEqual([]);
  });

  it("reports nothing once stopped (negative)", () => {
    const { log, send, stop } = setup();
    stop();
    send("a", "mouseover");
    expect(log).toEqual([]);
  });
});
