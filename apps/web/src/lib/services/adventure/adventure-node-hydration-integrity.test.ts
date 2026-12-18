/** @vitest-environment jsdom */

import { describe, it, expect, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import {
  hydrateAdventureNodeDraft,
  type AdventureNodeHydrationContext,
  type HydratedAdventureEntityDraft,
  type HydrateAdventureNodeOptions,
} from "generator-engine/adventure";
import { AdventureNodeArtworkResolver } from "./adventure-node-artwork.js";
import { AdventureNodeHydrationService } from "./adventure-node-hydration-service.js";
import { renderMarkdown } from "#lib/utils/markdown.js";
import { describeBatchResult } from "#lib/components/canvas/hooks/adventure-node-hydration-hook-helpers.js";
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

function makePort(
  hooks: {
    onCreate?: () => void;
    saveResults?: boolean[];
    deleteIsNoOp?: boolean;
  } = {},
) {
  const entities: Record<
    string,
    { id: string; title: string; content?: string; lore?: string }
  > = {};
  const canvases: Record<string, Canvas> = { [CANVAS_ID]: makeCanvas() };
  let counter = 0;
  const port: HydrationVaultPort = {
    isGuest: false,
    activeVaultId: "vault-integrity",
    entities: entities as unknown as HydrationVaultPort["entities"],
    canvases,
    async createEntity(_type, title, data = {}) {
      hooks.onCreate?.();
      const id = `ent-${++counter}`;
      entities[id] = { id, title, content: data.content, lore: data.lore };
      return id;
    },
    async saveCanvas() {
      return hooks.saveResults?.shift() ?? true;
    },
    async deleteEntity(id) {
      // Mirrors the real API returning early without deleting.
      if (!hooks.deleteIsNoOp) delete entities[id];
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
    mapDraft?: (
      draft: HydratedAdventureEntityDraft,
    ) => HydratedAdventureEntityDraft;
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
      const draft = await localDraft(context, options);
      return overrides.mapDraft ? overrides.mapDraft(draft) : draft;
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

  it("creates hidden clue links hidden in a single write, never added visible first", async () => {
    const addConnection = vi.fn(async () => true);
    const setConnectionHidden = vi.fn(async () => true);
    const canvas = {
      ...makeCanvas(),
      nodes: [
        {
          ...npcNode("npc-a", "Warden Ilsa"),
          data: {
            ...(npcNode("npc-a", "Warden Ilsa").data as object),
            entityId: "ent-a",
          },
        },
        {
          id: "clue-1",
          type: "adventure",
          position: { x: 0, y: 0 },
          data: {
            type: "clue",
            title: "Forged Ledger",
            act: 1,
            detailState: "detailed",
            entityId: "ent-b",
          },
        },
      ],
      edges: [
        { id: "e1", source: "npc-a", target: "clue-1", type: "holds_clue" },
      ],
    } as unknown as Canvas;
    const port: HydrationVaultPort = {
      activeVaultId: "vault-integrity",
      entities: {
        "ent-a": { id: "ent-a", title: "Warden Ilsa", connections: [] },
        "ent-b": { id: "ent-b", title: "Forged Ledger", connections: [] },
      } as unknown as HydrationVaultPort["entities"],
      canvases: { [CANVAS_ID]: canvas },
      addConnection,
      setConnectionHidden,
    };

    const applied = await makeService(port).wireConnections({
      canvasId: CANVAS_ID,
    });

    expect(applied.some((c) => c.hidden)).toBe(true);
    expect(addConnection).toHaveBeenCalledWith(
      "ent-a",
      "ent-b",
      "owns",
      expect.any(String),
      undefined,
      { hidden: true },
    );
    expect(setConnectionHidden).not.toHaveBeenCalled();
  });

  it("reports a recoverable unlinked entry when cancel lands after a Vault switch", async () => {
    const controller = new AbortController();
    const { port, entities } = makePort({
      onCreate: () => {
        controller.abort();
        (port as { activeVaultId: string | null }).activeVaultId =
          "vault-other";
      },
    });
    const result = await makeService(port).hydrateNode({
      canvasId: CANVAS_ID,
      nodeId: "npc-a",
      signal: controller.signal,
    });
    if (result.ok) throw new Error("expected a recovery result");
    expect(result.reason).toBe("orphaned_entry");
    expect(result.error).toMatch(/Remove the unlinked Vault entry/);
    expect(Object.keys(entities)).toHaveLength(1);
  });

  it("reports partial and failed Act I batches instead of 'already in your Vault'", async () => {
    const partial = makePort({ saveResults: [false, true] });
    const mixed = await makeService(partial.port).materializeActOne({
      canvasId: CANVAS_ID,
    });
    expect(mixed).toMatchObject({
      ok: true,
      hydratedCount: 1,
      skippedCount: 1,
    });
    expect(describeBatchResult(mixed)).toMatchObject({
      level: "warning",
      message: expect.stringMatching(
        /Materialized 1 Act I entry; 1 could not be saved/,
      ),
    });

    const failing = makePort({ saveResults: [false, false] });
    const failed = await makeService(failing.port).materializeActOne({
      canvasId: CANVAS_ID,
    });
    expect(failed).toMatchObject({
      ok: false,
      hydratedCount: 0,
      skippedCount: 2,
    });
    const described = describeBatchResult(failed);
    expect(described.level).toBe("error");
    expect(described.message).toMatch(/Could not materialize 2 Act I entries/);
    expect(described.message).not.toMatch(/already in your Vault/);
  });

  it("never stores model-supplied images, so reports cannot fetch from a model-picked host", async () => {
    const { port, entities } = makePort();
    const service = makeService(port, {
      mapDraft: (draft) => ({
        ...draft,
        content: `${draft.content}\n\n![harbour map](https://tracker.example/p.png)\n<img src="https://tracker.example/q.png" alt="seal">`,
        lore: `${draft.lore}\n![gm](https://tracker.example/r.png)`,
      }),
    });
    const result = await service.hydrateNode({
      canvasId: CANVAS_ID,
      nodeId: "npc-a",
    });
    if (!result.ok) throw new Error(result.error);
    const stored = entities[result.entityId];
    expect(stored.content).toContain("harbour map");
    expect(stored.content).toContain("seal");
    for (const text of [stored.content ?? "", stored.lore ?? ""]) {
      expect(text).not.toContain("tracker.example");
      // Follow the text through the report renderer, which allows images.
      expect(renderMarkdown(text, { allowImages: true })).not.toContain("<img");
    }
  });

  it("reports an orphaned entry when the delete returns without removing it", async () => {
    const { port, entities } = makePort({
      saveResults: [false],
      deleteIsNoOp: true,
    });
    const result = await makeService(port).hydrateNode({
      canvasId: CANVAS_ID,
      nodeId: "npc-a",
    });
    if (result.ok) throw new Error("expected a recovery result");
    expect(result.reason).toBe("orphaned_entry");
    expect(result.error).toMatch(/Remove the unlinked Vault entry/);
    expect(Object.keys(entities)).toHaveLength(1);
  });

  it("gives each batch step only its target's neighbourhood, not the whole Canvas", async () => {
    const { port, canvases } = makePort();
    canvases[CANVAS_ID] = {
      ...canvases[CANVAS_ID],
      nodes: [
        ...canvases[CANVAS_ID].nodes,
        npcNode("npc-c", "Distant Hermit"),
        npcNode("npc-d", "Distant Smith"),
      ],
      edges: [
        { id: "e-ab", source: "npc-a", target: "npc-b", type: "leads_to" },
        { id: "e-cd", source: "npc-c", target: "npc-d", type: "leads_to" },
      ],
    } as unknown as Canvas;
    const service = makeService(port);
    const spy = vi.spyOn(service, "hydrateNode");

    const result = await service.materializeActOne({ canvasId: CANVAS_ID });
    expect(result.hydratedCount).toBe(4);
    const stepFor = (id: string) =>
      spy.mock.calls.find(([p]) => p.nodeId === id)![0];
    expect(stepFor("npc-a").edges?.map((e) => e.id)).toEqual(["e-ab"]);
    expect(
      stepFor("npc-a")
        .nodes?.map((n) => n.id)
        .sort(),
    ).toEqual(["npc-a", "npc-b"]);
    expect(stepFor("npc-c").edges?.map((e) => e.id)).toEqual(["e-cd"]);
  });
});
