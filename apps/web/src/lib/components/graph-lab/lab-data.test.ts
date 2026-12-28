import { describe, expect, it, vi } from "vitest";
import { buildLabGraph } from "graph-lab-engine";
import type { Entity } from "schema";
import { ArtTexture, MAX_ART } from "./art-texture";
import { FrameStats } from "./frame-stats";
import { loadArt } from "./lab-art";
import { vaultToLabGraph } from "./vault-graph";

const entity = (id: string, extra: object = {}) =>
  ({
    id,
    title: id,
    type: "npc",
    connections: [],
    ...extra,
  }) as unknown as Entity;

describe("vaultToLabGraph", () => {
  const entities = [
    entity("a", {
      image: "images/a.png",
      connections: [
        { target: "b", type: "ally" },
        { target: "secret", type: "knows" },
      ],
    }),
    entity("b"),
    entity("secret"),
  ];

  it("keeps names, pictures and connections", () => {
    const graph = vaultToLabGraph(entities, () => true);
    expect(graph.nodes[0]).toMatchObject({
      id: "a",
      label: "a",
      type: "npc",
      image: "images/a.png",
    });
    expect(graph.links).toHaveLength(2);
  });

  it("leaves out hidden entities and every link to them", () => {
    const graph = vaultToLabGraph(entities, ({ id }) => id !== "secret");
    expect(JSON.stringify([graph.nodes, graph.links])).not.toContain("secret");
    expect(graph.links).toEqual([{ source: "a", target: "b", type: "ally" }]);
  });
});

describe("loadArt", () => {
  const graph = buildLabGraph(
    ["a", "b", "c"].map((id) => ({ id, label: id, type: "npc" })),
    [],
  );
  const art = (id: string) => ({ url: id, silhouette: false });

  it("carries on when one picture fails", async () => {
    const show = vi.fn();
    await loadArt(
      graph,
      async ({ id }) => {
        if (id === "b") throw new Error("missing");
        return art(id);
      },
      show,
      new AbortController().signal,
    );
    expect(show.mock.calls.map(([node]) => node)).toEqual([0, 2]);
  });

  it("shows nothing after it is aborted", async () => {
    const show = vi.fn();
    const controller = new AbortController();
    const loading = loadArt(
      graph,
      async () => art("x"),
      show,
      controller.signal,
    );
    controller.abort();
    await loading;
    expect(show).not.toHaveBeenCalled();
  });
});

describe("ArtTexture", () => {
  const pixels = () => Promise.resolve(new Uint8Array(128 * 128 * 4).fill(9));
  const picture = (url: string) => ({ url, silhouette: false });

  it("shares a layer between equal pictures and uploads in batches", async () => {
    const load = vi.fn(pixels);
    const art = new ArtTexture(3, load);
    expect(await art.layerFor(picture("x"))).toBe(0);
    expect(await art.layerFor(picture("x"))).toBe(0);
    expect(load).toHaveBeenCalledOnce();
    expect(art.upload(0)).toBe(false);
    expect(await art.layerFor(picture("y"))).toBe(1);
    expect(art.upload(100)).toBe(true);
    expect(art.upload(300)).toBe(false);
  });

  it("turns pictures away when it is full", async () => {
    const art = new ArtTexture(1, pixels);
    await art.layerFor(picture("x"));
    expect(await art.layerFor(picture("y"))).toBe(-1);
    expect(new ArtTexture(10_000, pixels).texture.image.depth).toBe(MAX_ART);
  });
});

describe("FrameStats", () => {
  it("reports averages and slow frames, then starts over", () => {
    const stats = new FrameStats();
    for (let i = 0; i < 90; i++) stats.add(10, 2, i % 2 ? 4 : null);
    for (let i = 0; i < 10; i++) stats.add(110, null, null);
    expect(stats.take()).toEqual({
      fps: 50,
      slowFrameMs: 110,
      layoutMs: 2,
      drawMs: 4,
    });
    expect(stats.take()).toEqual({
      fps: 0,
      slowFrameMs: 0,
      layoutMs: 0,
      drawMs: 0,
    });
  });
});
