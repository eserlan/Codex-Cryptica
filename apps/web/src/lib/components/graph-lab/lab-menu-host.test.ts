import { describe, expect, it, vi } from "vitest";
import { GraphContextMenuController } from "#lib/components/graph/graph-context-menu-controller.svelte.js";
import { LabMenuHost } from "./lab-menu-host";

vi.mock("#lib/features/shelf/index.js", () => ({ shelf: {} }));

function setup(selected: string[]) {
  let time = 1000;
  const host = new LabMenuHost(() => selected);
  // The real menu controller, so a change to what it needs shows up here.
  const controller = new GraphContextMenuController(() => host.core, {
    vault: { entities: {} },
    clock: { now: () => time },
  } as any);
  const stop = controller.setupEvents();
  return { host, controller, stop, wait: (ms: number) => (time += ms) };
}

describe("LabMenuHost with the graph's context menu", () => {
  it("opens for one node, or for the selection it belongs to", () => {
    const { host, controller } = setup(["a", "b"]);
    host.openNode("c", { x: 5, y: 6 });
    expect(controller.contextMenuOpen).toBe(true);
    expect(controller.position).toEqual({ x: 5, y: 6 });
    expect(controller.selectedNodes).toEqual(["c"]);

    host.openNode("a", { x: 0, y: 0 });
    expect(controller.selectedNodes).toEqual(["a", "b"]);
  });

  it("opens for an edge and for the background", () => {
    const { host, controller } = setup([]);
    host.openEdge({ source: "a", target: "b", type: "ally" }, { x: 0, y: 0 });
    expect(controller.targetEdge).toEqual({
      source: "a",
      target: "b",
      type: "ally",
    });
    host.openBackground({ x: 0, y: 0 });
    expect(controller.targetEdge).toBeNull();
    expect(controller.targetId).toBeNull();
    expect(controller.contextMenuOpen).toBe(true);
  });

  it("closes on the next press, and stops listening", () => {
    const { host, controller, stop, wait } = setup([]);
    host.openNode("a", { x: 0, y: 0 });
    wait(1000);
    host.press();
    expect(controller.contextMenuOpen).toBe(false);

    stop();
    host.openNode("a", { x: 0, y: 0 });
    expect(controller.contextMenuOpen).toBe(false);
  });
});
