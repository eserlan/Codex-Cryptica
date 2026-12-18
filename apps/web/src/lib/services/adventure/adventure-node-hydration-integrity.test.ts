/** @vitest-environment jsdom */

import { describe, it, expect, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import {
  hydrateAdventureNodeDraft,
  type AdventureNodeHydrationContext,
  type HydrateAdventureNodeOptions,
} from "generator-engine/adventure";
import { AdventureNodeArtworkResolver } from "./adventure-node-artwork.js";
import { AdventureNodeHydrationService } from "./adventure-node-hydration-service.js";
import type {
  CanvasLikeNode,
  HydrationVaultPort,
  LiveCanvasGraph,
} from "./adventure-node-hydration-contracts.js";

const CANVAS_ID = "adv-integrity-canvas";

function npcNode(id: string, title: string): CanvasLikeNode {
  return {
    id,
    type: "adventure",
    position: { x: 0, y: 0 },
    data: {
      type: "npc",
      title,
      description: `${title} keeps watch.`,
      act: 1,
      detailState: "detailed",
    },
  };
}

function makeCanvas(): Canvas {
  return {
    id: CANVAS_ID,
    name: "Integrity Canvas",
    createdAt: 1,
    updatedAt: 1,
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [npcNode("npc-a", "Warden Ilsa"), npcNode("npc-b", "Ferryman Oro")],
    edges: [],
  } as unknown as Canvas;
}

function makePort(hooks: { onCreate?: () => void } = {}) {
  const entities: Record<string, { id: string; title: string }> = {};
  const canvases: Record<string, Canvas> = { [CANVAS_ID]: makeCanvas() };
  let counter = 0;
  const port: HydrationVaultPort = {
    isGuest: false,
    activeVaultId: "vault-integrity",
    entities: entities as unknown as HydrationVaultPort["entities"],
    canvases,
    async createEntity(_type, title) {
      hooks.onCreate?.();
      const id = `ent-${++counter}`;
      entities[id] = { id, title };
      return id;
    },
    async saveCanvas() {
      return true;
    },
    async deleteEntity(id) {
      delete entities[id];
    },
  };
  return { port, entities, canvases };
}

const localDraft = (
  context: AdventureNodeHydrationContext,
  options: HydrateAdventureNodeOptions,
) =>
  hydrateAdventureNodeDraft(context, {
    ...options,
    useAI: false,
    aiDisabled: true,
  });

function makeService(
  port: HydrationVaultPort,
  overrides: {
    onDraft?: () => void;
    catalogueGet?: () => Promise<[]>;
    aiAllowed?: boolean;
  } = {},
) {
  return new AdventureNodeHydrationService({
    vault: port,
    canvasRegistry: { canvases: {} },
    artworkResolver: new AdventureNodeArtworkResolver({
      get: overrides.catalogueGet ?? (async () => []),
    }),
    isAIAllowed: () => overrides.aiAllowed ?? false,
    hydrateDraft: async (context, options) => {
      overrides.onDraft?.();
      return localDraft(context, options);
    },
  });
}

function nodeData(graph: { nodes?: readonly CanvasLikeNode[] }, id: string) {
  return (graph.nodes?.find((n) => n.id === id)?.data ?? {}) as Record<
    string,
    unknown
  >;
}

describe("AdventureNodeHydrationService data integrity (#6047)", () => {
  it("merges the link onto the live graph, keeping edits made elsewhere during hydration", async () => {
    const { port, canvases } = makePort();
    const live: LiveCanvasGraph = { nodes: makeCanvas().nodes, edges: [] };
    const service = makeService(port, {
      onDraft: () => {
        live.nodes = live.nodes.map((n) =>
          n.id === "npc-b"
            ? { ...n, data: { ...(n.data as object), description: "EDITED" } }
            : n,
        );
      },
    });

    const result = await service.hydrateNode({
      canvasId: CANVAS_ID,
      nodeId: "npc-a",
      nodes: live.nodes,
      getLiveGraph: () => live,
    });

    expect(result.ok).toBe(true);
    const saved = canvases[CANVAS_ID];
    expect(nodeData(saved, "npc-b").description).toBe("EDITED");
    expect(nodeData(saved, "npc-a").entityId).toBe("ent-1");
  });

  it("removes the new entry and keeps the edit when the target node changes during hydration", async () => {
    const { port, entities, canvases } = makePort();
    const live: LiveCanvasGraph = { nodes: makeCanvas().nodes, edges: [] };
    const service = makeService(port, {
      onDraft: () => {
        live.nodes = live.nodes.map((n) =>
          n.id === "npc-a"
            ? {
                ...n,
                data: { ...(n.data as object), description: "REWRITTEN" },
              }
            : n,
        );
      },
    });

    const result = await service.hydrateNode({
      canvasId: CANVAS_ID,
      nodeId: "npc-a",
      nodes: live.nodes,
      getLiveGraph: () => live,
    });

    if (result.ok) throw new Error("expected the hydration to be rejected");
    expect(result.reason).toBe("node_changed");
    expect(result.error).toMatch(/changed while it was being hydrated/);
    expect(Object.keys(entities)).toHaveLength(0);
    expect(nodeData(canvases[CANVAS_ID], "npc-a").entityId).toBeUndefined();
    expect(nodeData(live, "npc-a").description).toBe("REWRITTEN");
  });

  it("rolls back an entity whose creation finished after cancel, and stays cancelled", async () => {
    const controller = new AbortController();
    const { port, entities, canvases } = makePort({
      onCreate: () => controller.abort(),
    });
    const service = makeService(port);

    await expect(
      service.hydrateNode({
        canvasId: CANVAS_ID,
        nodeId: "npc-a",
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(Object.keys(entities)).toHaveLength(0);
    expect(nodeData(canvases[CANVAS_ID], "npc-a").entityId).toBeUndefined();
  });

  it("never contacts the artwork catalogue for local hydration, single or batch", async () => {
    const catalogueGet = vi.fn(async () => [] as []);
    const { port } = makePort();
    const service = makeService(port, { catalogueGet, aiAllowed: true });

    const single = await service.hydrateNode({
      canvasId: CANVAS_ID,
      nodeId: "npc-a",
      useAI: false,
    });
    expect(single.ok).toBe(true);
    const batch = await service.materializeActOne({
      canvasId: CANVAS_ID,
      useAI: false,
    });
    expect(batch.hydratedCount).toBe(1);
    expect(catalogueGet).not.toHaveBeenCalled();
  });

  it("loads the artwork catalogue when AI hydration is chosen and allowed", async () => {
    const catalogueGet = vi.fn(async () => [] as []);
    const { port } = makePort();
    const service = makeService(port, { catalogueGet, aiAllowed: true });

    await service.hydrateNode({
      canvasId: CANVAS_ID,
      nodeId: "npc-a",
      useAI: true,
    });
    expect(catalogueGet).toHaveBeenCalledTimes(1);
  });
});
