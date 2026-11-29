import { afterEach, describe, expect, it, vi } from "vitest";
import cytoscape from "cytoscape";
import { NodeHighlight } from "./node-highlight";

function graph() {
  return cytoscape({
    headless: true,
    elements: Array.from({ length: 50 }, (_, i) => ({ data: { id: `n${i}` } })),
  });
}

/** Records the ids each collection method is called on. */
function spyOnCollection(cy: cytoscape.Core, method: "removeStyle" | "stop") {
  const calls: string[][] = [];
  const proto = Object.getPrototypeOf(cy.nodes());
  const original = proto[method];
  vi.spyOn(proto, method).mockImplementation(function (this: any, ...args) {
    calls.push(this.map((ele: any) => ele.id()));
    return original.apply(this, args);
  });
  return calls;
}

afterEach(() => vi.restoreAllMocks());

describe("NodeHighlight", () => {
  it.each([
    { padding: 12, opacity: 0.2 },
    { padding: "12px", opacity: "0.2" },
    { padding: undefined, opacity: undefined },
    { padding: 0, opacity: 0 },
    { padding: null, opacity: null },
  ])(
    "restores the original underlay and removes pulse overrides: %j",
    ({ padding, opacity }) => {
      const animate = vi.fn();
      const removeStyle = vi.fn();
      const node: any = {
        animate,
        removeStyle,
        style: (name: string) =>
          name === "underlay-padding" ? padding : opacity,
      };
      const cy = graph();
      const highlight = new NodeHighlight();
      highlight.pulse(cy, node, "n3");

      expect(animate).toHaveBeenCalledWith(
        { style: { "underlay-padding": 24, "underlay-opacity": 0.5 } },
        expect.objectContaining({ duration: 250, easing: "ease-out" }),
      );
      animate.mock.calls[0][1].complete();
      expect(animate).toHaveBeenLastCalledWith(
        {
          style: {
            "underlay-padding": padding === undefined ? 8 : padding,
            "underlay-opacity": opacity === undefined ? 0.3 : opacity,
          },
        },
        expect.objectContaining({ duration: 250, easing: "ease-in" }),
      );
      expect(removeStyle).not.toHaveBeenCalled();
      animate.mock.calls[1][1].complete();
      expect(removeStyle).toHaveBeenCalledOnce();
    },
  );

  it("clears style bypasses from the highlighted node only", () => {
    const cy = graph();
    const removed = spyOnCollection(cy, "removeStyle");
    const highlight = new NodeHighlight();
    highlight.mark("n3");

    highlight.clear(cy);

    // Previously every rendered node: a full style recompute per selection.
    expect(removed).toEqual([["n3"]]);
  });

  it("stops only running animations and the highlighted node", () => {
    const cy = graph();
    const stopped = spyOnCollection(cy, "stop");
    const highlight = new NodeHighlight();
    highlight.mark("n3");

    highlight.clear(cy);

    // Nothing is animating in a headless graph, so only the pulse node.
    expect(stopped.flat()).toEqual(["n3"]);
  });

  it("forgets the node once cleared", () => {
    const cy = graph();
    const removed = spyOnCollection(cy, "removeStyle");
    const highlight = new NodeHighlight();
    highlight.mark("n3");
    highlight.clear(cy);

    highlight.clear(cy);

    expect(removed).toEqual([["n3"]]);
  });

  it("is safe with nothing highlighted or a node that has gone", () => {
    const cy = graph();
    const removed = spyOnCollection(cy, "removeStyle");
    const highlight = new NodeHighlight();
    expect(() => highlight.clear(cy)).not.toThrow();

    highlight.mark("gone");
    expect(() => highlight.clear(cy)).not.toThrow();
    expect(removed).toEqual([]);
  });
});
