import { describe, expect, it, vi } from "vitest";
import { buildLabGraph, type LabGraph } from "graph-lab-engine";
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
    entity("b", {
      labels: ["Important", "past", "revealed"],
      status: "draft",
      guestChatConfig: { isEnabled: true },
      image: "images/b.png",
      imageFocus: "top",
    }),
    entity("secret"),
  ];

  it("carries over what sets an entry apart", () => {
    expect(vaultToLabGraph(entities, () => true, false).nodes[1]).toMatchObject(
      {
        isImportant: true,
        isPast: true,
        isRevealed: true,
        isChatEnabled: true,
        status: "draft",
        imageFocus: "top",
        weight: 1,
      },
    );
  });

  it("keeps names, pictures and connections", () => {
    const graph = vaultToLabGraph(entities, () => true, false);
    expect(graph.nodes[0]).toMatchObject({
      id: "a",
      label: "a",
      type: "npc",
      image: "images/a.png",
    });
    expect(graph.links).toHaveLength(2);
  });

  it("shows GM-only links to the GM and not to players", () => {
    const pair = [
      entity("a", {
        connections: [
          { target: "b", type: "ally" },
          { target: "b", type: "spy", label: "informs on", gmOnly: true },
        ],
      }),
      entity("b"),
    ];
    const types = (forPlayers: boolean) =>
      vaultToLabGraph(pair, () => true, forPlayers).links.map((l) => l.type);
    expect(types(false)).toEqual(["ally", "spy"]);
    expect(types(true)).toEqual(["ally"]);
  });

  it("leaves out hidden entities and every link to them", () => {
    const graph = vaultToLabGraph(entities, ({ id }) => id !== "secret", true);
    expect(JSON.stringify([graph.nodes, graph.links])).not.toContain("secret");
    expect(graph.links).toEqual([
      { source: "a", target: "b", type: "ally", label: "ally" },
    ]);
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

  it("asks for library pictures together, but reads files in turns", async () => {
    const many = (image?: string) =>
      buildLabGraph(
        Array.from({ length: 50 }, (_, i) => ({
          id: `${i}`,
          label: "",
          type: "npc",
          image,
        })),
        [],
      );
    const mostAtOnce = async (graph: LabGraph) => {
      let open = 0;
      let most = 0;
      const show = vi.fn();
      const resolve = async () => {
        most = Math.max(most, ++open);
        await Promise.resolve();
        open--;
        return art("x");
      };
      await loadArt(graph, resolve, show, new AbortController().signal);
      expect(show).toHaveBeenCalledTimes(50);
      return most;
    };
    expect(await mostAtOnce(many())).toBe(50);
    expect(await mostAtOnce(many("a.png"))).toBe(12);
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
  const picture = (url: string, focus?: string) => ({
    url,
    silhouette: false,
    focus,
  });
  const box = { size: 0.72, top: 0.5 };

  it("shares a layer between equal pictures and uploads in batches", async () => {
    const load = vi.fn(pixels);
    const art = new ArtTexture(3, box, load);
    expect(await art.layerFor(picture("x"))).toBe(0);
    expect(await art.layerFor(picture("x"))).toBe(0);
    expect(load).toHaveBeenCalledOnce();
    expect(art.upload(0)).toBe(false);
    expect(await art.layerFor(picture("y"))).toBe(1);
    expect(art.upload(100)).toBe(true);
    expect(art.upload(300)).toBe(false);
    // The same picture cropped differently is a different picture.
    expect(await art.layerFor(picture("x", "top"))).toBe(2);
  });

  it("turns pictures away when it is full", async () => {
    const art = new ArtTexture(1, box, pixels);
    await art.layerFor(picture("x"));
    expect(await art.layerFor(picture("y"))).toBe(-1);
    const depth = (deviceLimit?: number) =>
      new ArtTexture(10_000, box, pixels, deviceLimit).texture.image.depth;
    expect(depth()).toBe(MAX_ART);
    expect(depth(256)).toBe(256);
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
