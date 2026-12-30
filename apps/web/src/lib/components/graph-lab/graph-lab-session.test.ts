import { describe, expect, it, vi, type Mock } from "vitest";
import { buildLabGraph, TypeScriptKernel } from "graph-lab-engine";
import {
  GraphLabSession,
  type SessionDependencies,
} from "./graph-lab-session.svelte";
import type { LabRenderer } from "./lab-renderer";

const size = { width: 800, height: 600 };
const middle = { x: 400, y: 300 };

const graphOf = (...ids: string[]) =>
  buildLabGraph(
    ids.map((id, i) => ({
      id,
      label: id,
      type: "note",
      position: { x: i * 300, y: 0 },
    })),
    ids.slice(1).map((id) => ({ source: ids[0], target: id, type: "ally" })),
  );

function setup(overrides: Partial<SessionDependencies> = {}) {
  const pending = new Map<number, (now: number) => void>();
  const views: Record<keyof LabRenderer, Mock>[] = [];
  let time = 0;
  let ids = 0;
  const deps: SessionDependencies = {
    createKernel: vi.fn(async (_engine, graph) => new TypeScriptKernel(graph)),
    createRenderer: vi.fn(async () => {
      const view = {
        draw: vi.fn(),
        resize: vi.fn(),
        setFocus: vi.fn(),
        setArt: vi.fn(),
        destroy: vi.fn(),
      };
      views.push(view);
      return view;
    }),
    loadArt: vi.fn(async () => {}),
    requestFrame: (run) => {
      pending.set(++ids, run);
      return ids;
    },
    cancelFrame: (id) => void pending.delete(id),
    now: () => time,
    ...overrides,
  };
  const session = new GraphLabSession(deps);
  session.resize(size);
  const frames = (count: number, ms = 16) => {
    for (let i = 0; i < count; i++) {
      time += ms;
      const runs = [...pending.values()];
      pending.clear();
      for (const run of runs) run(time);
    }
  };
  return { session, deps, views, frames, pending };
}

describe("GraphLabSession", () => {
  it("lays out and draws a graph, then rests", async () => {
    const { session, views, frames } = setup();
    await session.show(graphOf("a", "b"));
    frames(40);
    expect(session.loading).toBe(false);
    expect(session.stats!.fps).toBeCloseTo(62.5);
    expect(views[0].draw).toHaveBeenCalledTimes(40);

    frames(600);
    views[0].draw.mockClear();
    frames(10);
    expect(views[0].draw).not.toHaveBeenCalled();
  });

  it("keeps places and selection when the graph changes", async () => {
    const { session, frames } = setup();
    await session.show(graphOf("a", "b"));
    frames(400);
    session.select("a");
    session.select("b", true);
    const next = graphOf("a", "c");
    await session.show(next);
    expect([...session.selected]).toEqual(["a"]);
    expect(next.start[0]).not.toBe(0);
  });

  it("drags a node while the layout is paused", async () => {
    const { session, views, frames } = setup();
    session.toggleRunning();
    await session.show(graphOf("a"));
    frames(1);
    expect(session.nodeAt(middle)).toBe("a");
    session.drag("a", { x: 700, y: 100 });
    frames(1);
    session.drop();
    expect(session.nodeAt({ x: 700, y: 100 })).toBe("a");
    expect(session.nodeAt(middle)).toBeNull();
    expect(views[0].draw).toHaveBeenLastCalledWith(expect.anything(), true);
  });

  it("finds an edge, and zooms around the pointer", async () => {
    const { session, frames } = setup();
    session.toggleRunning();
    await session.show(graphOf("a", "b"));
    frames(1);
    expect(session.edgeAt(middle)).toMatchObject({ source: "a", target: "b" });
    session.zoom(middle, 2);
    expect(session.edgeAt(middle)).not.toBeNull();
    session.pan(0, 200);
    expect(session.edgeAt(middle)).toBeNull();
  });

  it("measures with the layout still and records the result", async () => {
    const { session, views, frames } = setup();
    await session.show(graphOf("a", "b", "c"));
    frames(5);
    const [view] = views;
    view.setFocus.mockClear();
    session.measure();
    session.hover("a");
    expect(view.setFocus).not.toHaveBeenCalled();
    view.draw.mockClear();
    frames(200);
    expect(view.draw.mock.calls.some(([, moved]) => moved)).toBe(false);
    expect(session.measuring).toBe(true);
    frames(250);
    expect(session.measuring).toBe(false);
    expect(session.measurements).toEqual([
      expect.objectContaining({
        renderer: "three",
        nodes: 3,
        fps: 62.5,
        longestMs: 16,
        selectMs: 32,
      }),
    ]);
    // Three selections, each cleared, and then the user's own again.
    expect(view.setFocus).toHaveBeenCalledTimes(7);
    expect(view.setFocus.mock.lastCall![0].hovered).toBe(0);
  });

  it("forgets a measurement that is interrupted", async () => {
    const { session, frames } = setup();
    await session.show(graphOf("a", "b"));
    session.measure();
    frames(20);
    await session.use({ renderer: "cytoscape" });
    frames(600);
    expect(session.measuring).toBe(false);
    expect(session.measurements).toEqual([]);
  });

  it("explains when WebGL is missing and recovers with Cytoscape", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { session, deps, frames, views } = setup();
    vi.mocked(deps.createRenderer).mockRejectedValueOnce(new Error("no gl"));
    await session.show(graphOf("a"));
    expect(session.error).toContain("WebGL 2");
    expect(session.loading).toBe(false);

    await session.use({ renderer: "cytoscape" });
    frames(1);
    expect(session.error).toBeNull();
    expect(views[0].draw).toHaveBeenCalled();
    log.mockRestore();
  });

  it("keeps places when the graph changes again while loading", async () => {
    const { session, frames } = setup();
    await session.show(graphOf("a", "b"));
    frames(400);
    const first = graphOf("a", "b", "c");
    const second = graphOf("a", "b", "d");
    await Promise.all([session.show(first), session.show(second)]);
    expect(first.start[0]).not.toBe(0);
    expect(second.start.slice(0, 4)).toEqual(first.start.slice(0, 4));
  });

  it("blames the layout, not the drawing, when the layout is missing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { session, deps } = setup();
    vi.mocked(deps.createKernel).mockRejectedValueOnce(new Error("offline"));
    await session.show(graphOf("a"));
    expect(session.error).toContain("layout could not be loaded");
    log.mockRestore();
  });

  it("stops with a message when the layout fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { session, frames, pending, views } = setup({
      createKernel: async () => ({
        xy: new Float32Array(512),
        tick: () => {
          throw new Error("trap");
        },
      }),
    });
    await session.show(graphOf("a"));
    frames(1);
    expect(session.error).toContain("stopped");
    expect(pending.size).toBe(0);
    expect(views[0].destroy).toHaveBeenCalled();
    log.mockRestore();
  });

  it("drops a renderer that arrives after a newer one or after leaving", async () => {
    const { session, views } = setup();
    const first = session.show(graphOf("a"));
    const second = session.show(graphOf("b"));
    await Promise.all([first, second]);
    expect(views).toHaveLength(1);

    const third = session.show(graphOf("c"));
    session.destroy();
    await third;
    expect(views.every((view) => view.destroy.mock.calls.length)).toBe(true);
  });

  it("stops loading pictures when it is destroyed", async () => {
    let signal: AbortSignal | undefined;
    const { session } = setup({
      loadArt: async (_graph, _show, given) => {
        signal = given;
      },
    });
    await session.show(graphOf("a"));
    expect(signal!.aborted).toBe(false);
    session.destroy();
    expect(signal!.aborted).toBe(true);
  });
});
