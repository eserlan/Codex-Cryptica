import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import type { Edge, Node } from "@xyflow/svelte";
import type { AdventureNode } from "generator-engine";
import { useAdventureNodeHydration } from "./use-adventure-node-hydration.svelte.js";
import { preserveHydratedNodeLinks } from "./adventure-canvas-expansion-helpers.js";
import { useAdventureCanvasExpansion } from "./use-adventure-canvas-expansion.svelte.js";
import type { HydrationVaultPort } from "#lib/services/adventure/adventure-node-hydration-contracts.js";

function makeNode(
  id: string,
  data: Partial<AdventureNode["data"]> & {
    type: AdventureNode["data"]["type"];
    title: string;
  },
): Node {
  return {
    id,
    type: "adventure",
    position: { x: 0, y: 0 },
    data: {
      description: `${data.title} details`,
      act: 1,
      detailState: "detailed",
      ...data,
    },
  };
}

function createMockHarness(initialNodes: Node[], initialEdges: Edge[] = []) {
  let activeVaultId: string | null = "vault-a";
  let isGuest = false;
  const entities: Record<string, any> = {};
  const canvas: Canvas = {
    id: "canvas-adv-1",
    name: "Adv Canvas",
    createdAt: 1,
    updatedAt: 1,
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: initialNodes as any,
    edges: initialEdges as any,
  };
  const canvases: Record<string, Canvas> = { [canvas.id]: canvas };
  const logic = {
    nodes: initialNodes,
    edges: initialEdges,
  };
  const vault: HydrationVaultPort & {
    setVaultId: (id: string | null) => void;
    setGuest: (guest: boolean) => void;
  } = {
    get isGuest() {
      return isGuest;
    },
    get activeVaultId() {
      return activeVaultId;
    },
    get entities() {
      return entities;
    },
    get canvases() {
      return canvases;
    },
    setVaultId(id) {
      activeVaultId = id;
    },
    setGuest(g) {
      isGuest = g;
    },
    async createEntity(type, title, initialData = {}) {
      const id = `${type}-${Object.keys(entities).length + 1}`;
      entities[id] = { id, type, title, ...initialData };
      return id;
    },
    async saveCanvas() {
      return true;
    },
    async addConnection() {
      return true;
    },
    async setConnectionHidden() {
      return true;
    },
  };

  return { vault, canvas, canvases, logic, entities };
}

describe("useAdventureNodeHydration (#6026)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hydrates a single node, updates logic.nodes, and respects openOnComplete", async () => {
    const npc = makeNode("npc-1", { type: "npc", title: "Captain Sera" });
    const loc = makeNode("loc-1", { type: "location", title: "Beacon Tower" });
    const harness = createMockHarness([npc, loc]);
    const openEntity = vi.fn();
    const notify = vi.fn();

    const service = {
      hydrateNode: vi.fn(async ({ nodeId }) => ({
        ok: true as const,
        entityId: `ent-${nodeId}`,
        title: nodeId === "npc-1" ? "Captain Sera" : "Beacon Tower",
        entityType: (nodeId === "npc-1" ? "character" : "location") as
          | "character"
          | "location",
        reusedExisting: false,
        clearedStaleEntityId: false,
        aiFallback: true,
        warnings: [],
        createdConnections: [],
        updatedNodeData: {
          ...(harness.logic.nodes.find((n) => n.id === nodeId)!.data as any),
          entityId: `ent-${nodeId}`,
          entityCategory: nodeId === "npc-1" ? "character" : "location",
        },
      })),
      materializeActOne: vi.fn(),
      wireConnections: vi.fn(async () => []),
    };

    const hook = useAdventureNodeHydration({
      vault: harness.vault,
      canvasRegistry: { canvases: harness.canvases },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      openEntity,
      notify,
      service,
    });

    const id1 = await hook.viewOrHydrateNode("npc-1", npc.data as any, {
      openOnComplete: true,
    });
    expect(id1).toBe("ent-npc-1");
    expect(openEntity).toHaveBeenCalledWith("ent-npc-1");
    expect((harness.logic.nodes[0].data as any).entityId).toBe("ent-npc-1");

    // Dungeon launch uses openOnComplete: false — never triggers Zen Mode openEntity
    const id2 = await hook.viewOrHydrateNode("loc-1", loc.data as any, {
      openOnComplete: false,
    });
    expect(id2).toBe("ent-loc-1");
    expect(openEntity).toHaveBeenCalledTimes(1);
  });

  it("does not open a linked entry when the Vault changes while its links are re-wired", async () => {
    const npc = makeNode("npc-1", {
      type: "npc",
      title: "Archivist",
      entityId: "ent-npc-1",
    });
    const harness = createMockHarness([npc]);
    (harness.vault.entities as Record<string, unknown>)["ent-npc-1"] = {
      id: "ent-npc-1",
      title: "Archivist",
    };
    const openEntity = vi.fn();
    let finishWiring!: () => void;
    const service = {
      hydrateNode: vi.fn(),
      materializeActOne: vi.fn(),
      wireConnections: vi.fn(
        () =>
          new Promise<[]>((resolve) => {
            finishWiring = () => resolve([]);
          }),
      ),
    };
    const hook = useAdventureNodeHydration({
      vault: harness.vault,
      canvasRegistry: { canvases: harness.canvases },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      openEntity,
      notify: vi.fn(),
      service: service as any,
    });

    const pending = hook.viewOrHydrateNode("npc-1", npc.data as any, {
      openOnComplete: true,
    });
    await Promise.resolve();
    harness.vault.setVaultId("vault-b");
    finishWiring();
    expect(await pending).toBeNull();
    expect(openEntity).not.toHaveBeenCalled();
    expect(service.wireConnections).toHaveBeenCalledWith(
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("recovers stale entityId instead of opening missing entity and blocks Horizon or Guest nodes", async () => {
    const staleNpc = makeNode("npc-stale", {
      type: "npc",
      title: "Dangling Spy",
      entityId: "deleted-entity-123",
    });
    const horizonNode = makeNode("npc-horizon", {
      type: "npc",
      title: "Act II Envoy",
      act: 2,
      detailState: "horizon",
    });
    const harness = createMockHarness([staleNpc, horizonNode]);
    const openEntity = vi.fn();
    const notify = vi.fn();

    const service = {
      hydrateNode: vi.fn(async ({ nodeId }) => {
        if (nodeId === "npc-horizon") {
          return {
            ok: false as const,
            reason: "horizon" as const,
            error: "Expand this Horizon sketch first.",
          };
        }
        return {
          ok: true as const,
          entityId: "fresh-spy-1",
          title: "Dangling Spy",
          entityType: "character" as const,
          reusedExisting: false,
          clearedStaleEntityId: true,
          aiFallback: false,
          warnings: [],
          createdConnections: [],
          updatedNodeData: {
            ...(staleNpc.data as any),
            entityId: "fresh-spy-1",
          },
        };
      }),
      materializeActOne: vi.fn(),
      wireConnections: vi.fn(async () => []),
    };

    const hook = useAdventureNodeHydration({
      vault: harness.vault,
      canvasRegistry: { canvases: harness.canvases },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      openEntity,
      notify,
      service,
    });

    const recovered = await hook.viewOrHydrateNode(
      "npc-stale",
      staleNpc.data as any,
      { openOnComplete: true },
    );
    expect(recovered).toBe("fresh-spy-1");
    expect(openEntity).toHaveBeenCalledWith("fresh-spy-1");

    // Horizon guard
    const horizonRes = await hook.hydrateNode("npc-horizon");
    expect(horizonRes).toBeNull();
    expect(hook.lastError).toContain("Expand this Horizon sketch");

    // Guest guard
    harness.vault.setGuest(true);
    expect(hook.actOneSummary).toEqual({ totalCount: 0, remainingCount: 0 });
    const guestRes = await hook.hydrateNode("npc-stale");
    expect(guestRes).toBeNull();
    expect(hook.lastError).toMatch(/guest/i);
  });

  it("tracks batch Act I progress and aborts mid-run while preserving earlier hydrated nodes", async () => {
    const loc = makeNode("loc-1", { type: "location", title: "Dockyard" });
    const npc = makeNode("npc-1", { type: "npc", title: "Harbourmaster" });
    const harness = createMockHarness([loc, npc]);
    const notify = vi.fn();

    const abortCallbacks: Array<() => void> = [];
    const service = {
      hydrateNode: vi.fn(),
      materializeActOne: vi.fn(
        async ({ onProgress, onNodeDataPersisted, signal }) => {
          onProgress?.({ done: 0, total: 2, currentTitle: "Dockyard" });
          onNodeDataPersisted?.("loc-1", {
            ...(loc.data as any),
            entityId: "ent-loc-1",
          });
          onProgress?.({ done: 1, total: 2, currentTitle: "Harbourmaster" });
          abortCallbacks.forEach((fn) => fn());
          expect(signal.aborted).toBe(true);
          return {
            ok: false,
            aborted: true,
            hydratedCount: 1,
            skippedCount: 0,
            results: [],
            createdConnections: [],
          };
        },
      ),
      wireConnections: vi.fn(async () => []),
    };

    const hook = useAdventureNodeHydration({
      vault: harness.vault,
      canvasRegistry: { canvases: harness.canvases },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      notify,
      service,
    });
    abortCallbacks.push(() => hook.abort());

    expect(hook.actOneSummary).toEqual({ totalCount: 2, remainingCount: 2 });
    const batch = await hook.materializeActOne();
    expect(batch?.aborted).toBe(true);
    expect(hook.isBatchRunning).toBe(false);
    expect(hook.batchProgress).toBeNull();
    expect((harness.logic.nodes[0].data as any).entityId).toBe("ent-loc-1");
    expect((harness.logic.nodes[1].data as any).entityId).toBeUndefined();
  });

  it("applies both results when two single-node hydrations overlap, and drops them after abort", async () => {
    const npc = makeNode("npc-1", { type: "npc", title: "Warden" });
    const loc = makeNode("loc-1", { type: "location", title: "Gatehouse" });
    const harness = createMockHarness([npc, loc]);
    const resolvers = new Map<string, (val: any) => void>();
    const okResult = (nodeId: string) => ({
      ok: true,
      entityId: `ent-${nodeId}`,
      title: nodeId,
      entityType: "character",
      reusedExisting: false,
      clearedStaleEntityId: false,
      aiFallback: false,
      warnings: [],
      createdConnections: [],
      updatedNodeData: {
        ...(harness.logic.nodes.find((n) => n.id === nodeId)!.data as any),
        entityId: `ent-${nodeId}`,
      },
    });
    const service = {
      hydrateNode: vi.fn(
        ({ nodeId }: { nodeId: string }) =>
          new Promise((resolve) => {
            resolvers.set(nodeId, resolve);
          }),
      ),
      materializeActOne: vi.fn(),
      wireConnections: vi.fn(async () => []),
    };
    const hook = useAdventureNodeHydration({
      vault: harness.vault,
      canvasRegistry: { canvases: harness.canvases },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      openEntity: vi.fn(),
      notify: vi.fn(),
      service: service as any,
    });

    const first = hook.hydrateNode("npc-1", { openOnComplete: false });
    const second = hook.hydrateNode("loc-1", { openOnComplete: false });
    // The second start must not invalidate the first, whichever settles first.
    resolvers.get("loc-1")!(okResult("loc-1"));
    resolvers.get("npc-1")!(okResult("npc-1"));
    expect(await second).toBe("ent-loc-1");
    expect(await first).toBe("ent-npc-1");
    expect(service.hydrateNode).toHaveBeenLastCalledWith(
      expect.objectContaining({ useAI: false }),
    );

    // An explicit abort still makes in-flight results stale.
    harness.logic.nodes = [makeNode("npc-2", { type: "npc", title: "Envoy" })];
    const aborted = hook.hydrateNode("npc-2", { openOnComplete: false });
    hook.abort();
    resolvers.get("npc-2")!(okResult("npc-2"));
    expect(await aborted).toBeNull();
  });

  it("keeps node and batch reservations after cancel until the cancelled work unwinds", async () => {
    const npc = makeNode("npc-1", { type: "npc", title: "Gaoler" });
    const harness = createMockHarness([npc]);
    let finishNode!: () => void;
    let finishBatch!: () => void;
    const service = {
      hydrateNode: vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            finishNode = () =>
              reject(new DOMException("Aborted", "AbortError"));
          }),
      ),
      materializeActOne: vi.fn(
        () =>
          new Promise((resolve) => {
            finishBatch = () =>
              resolve({
                ok: false,
                aborted: true,
                hydratedCount: 0,
                skippedCount: 0,
                totalCount: 1,
                createdEntityIds: [],
                createdConnections: [],
                warnings: [],
              });
          }),
      ),
      wireConnections: vi.fn(async () => []),
    };
    const hook = useAdventureNodeHydration({
      vault: harness.vault,
      canvasRegistry: { canvases: harness.canvases },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      openEntity: vi.fn(),
      notify: vi.fn(),
      service: service as any,
    });

    const first = hook.hydrateNode("npc-1", { openOnComplete: false });
    hook.abort();
    expect(hook.isHydratingNode("npc-1")).toBe(true);
    // A retry on the same node is refused while the cancelled run unwinds.
    expect(await hook.hydrateNode("npc-1")).toBeNull();
    expect(service.hydrateNode).toHaveBeenCalledTimes(1);
    finishNode();
    expect(await first).toBeNull();
    expect(hook.isHydratingNode("npc-1")).toBe(false);

    const batch = hook.materializeActOne({ useAI: false });
    hook.abort();
    expect(hook.isBatchRunning).toBe(true);
    expect(await hook.materializeActOne({ useAI: false })).toBeNull();
    expect(service.materializeActOne).toHaveBeenCalledTimes(1);
    finishBatch();
    await batch;
    expect(hook.isBatchRunning).toBe(false);
  });

  it("does not share one Vault link between nodes with the same title", () => {
    const linked = (id: string, type: "npc" | "location", entityId: string) =>
      makeNode(id, { type, title: "Guard", entityId });
    // Two vanished "Guard" NPCs: ambiguous, so neither new node inherits.
    const ambiguous = preserveHydratedNodeLinks(
      [linked("old-1", "npc", "ent-1"), linked("old-2", "npc", "ent-2")],
      [
        makeNode("new-1", { type: "npc", title: "Guard" }),
        makeNode("new-2", { type: "npc", title: "Guard" }),
      ],
    );
    expect(ambiguous.map((n) => (n.data as any).entityId)).toEqual([
      undefined,
      undefined,
    ]);
    // Same title but a different node type never matches.
    const crossType = preserveHydratedNodeLinks(
      [linked("old-3", "npc", "ent-3")],
      [makeNode("new-3", { type: "location", title: "Guard" })],
    );
    expect((crossType[0].data as any).entityId).toBeUndefined();
    // One vanished and one new node of the same type and title still match.
    const unique = preserveHydratedNodeLinks(
      [linked("old-4", "npc", "ent-4")],
      [makeNode("new-4", { type: "npc", title: "guard " })],
    );
    expect((unique[0].data as any).entityId).toBe("ent-4");
  });

  it("still shows recovery steps for an unlinked entry after a Vault switch", async () => {
    const npc = makeNode("npc-1", { type: "npc", title: "Archivist" });
    const harness = createMockHarness([npc]);
    const notify = vi.fn();
    let settle!: (val: unknown) => void;
    const service = {
      hydrateNode: vi.fn(
        () =>
          new Promise((resolve) => {
            settle = resolve;
          }),
      ),
      materializeActOne: vi.fn(),
      wireConnections: vi.fn(async () => []),
    };
    const hook = useAdventureNodeHydration({
      vault: harness.vault,
      canvasRegistry: { canvases: harness.canvases },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      openEntity: vi.fn(),
      notify,
      service: service as any,
    });

    const pending = hook.hydrateNode("npc-1");
    harness.vault.setVaultId("vault-b");
    settle({
      ok: false,
      reason: "orphaned_entry",
      error: 'Remove the unlinked Vault entry "Archivist" before trying again.',
    });
    expect(await pending).toBeNull();
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("Remove the unlinked Vault entry"),
      "error",
    );
  });

  it("ignores stale hydration completions when activeVaultId switches mid-flight", async () => {
    const npc = makeNode("npc-1", { type: "npc", title: "Quartermaster" });
    const harness = createMockHarness([npc]);
    const openEntity = vi.fn();
    let resolvePending!: (val: any) => void;

    const service = {
      hydrateNode: vi.fn(
        () =>
          new Promise((resolve) => {
            resolvePending = resolve;
          }),
      ),
      materializeActOne: vi.fn(),
      wireConnections: vi.fn(async () => []),
    };

    const hook = useAdventureNodeHydration({
      vault: harness.vault,
      canvasRegistry: { canvases: harness.canvases },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      openEntity,
      notify: vi.fn(),
      service,
    });

    const pending = hook.hydrateNode("npc-1", { openOnComplete: true });
    harness.vault.setVaultId("vault-b");
    resolvePending({
      ok: true,
      entityId: "ent-late",
      title: "Quartermaster",
      entityType: "character",
      reusedExisting: false,
      clearedStaleEntityId: false,
      aiFallback: true,
      warnings: [],
      createdConnections: [],
      updatedNodeData: { ...(npc.data as any), entityId: "ent-late" },
    });

    const result = await pending;
    expect(result).toBeNull();
    expect(openEntity).not.toHaveBeenCalled();
    expect((harness.logic.nodes[0].data as any).entityId).toBeUndefined();
  });

  it("preserves hydrated entity links across Horizon expansion rebase and invokes onExpanded re-wiring", async () => {
    const prevNode = makeNode("node-loc", {
      type: "location",
      title: "Old Dock",
      entityId: "vault-loc-1",
      entityCategory: "location",
      hydrationKindOverride: "location",
      hydratedAt: 12345,
      hydratedVisibility: "visible",
    });
    const nextNode = makeNode("node-loc", {
      type: "location",
      title: "Old Dock",
    });
    const preserved = preserveHydratedNodeLinks([prevNode], [nextNode]);
    expect((preserved[0].data as any).entityId).toBe("vault-loc-1");
    expect((preserved[0].data as any).entityCategory).toBe("location");
    expect((preserved[0].data as any).hydratedAt).toBe(12345);

    const onExpanded = vi.fn(async () => {});
    const horizonNode: AdventureNode = {
      id: "horizon-2",
      type: "adventure",
      position: { x: 100, y: 0 },
      data: {
        type: "location",
        title: "Old Dock",
        description: "Act II horizon sketch",
        act: 2,
        detailState: "horizon",
        entityId: "vault-loc-1",
      },
    };
    const harness = createMockHarness([horizonNode as unknown as Node]);
    const expansion = useAdventureCanvasExpansion({
      vault: harness.vault as any,
      canvasRegistry: { canvases: harness.canvases as any },
      logic: harness.logic,
      getCanvas: () => harness.canvas,
      onExpanded,
      expandFn: vi.fn(async () => ({
        ok: true as const,
        aiFallback: true,
        output: {
          title: "Sunken Dock",
          genre: "fantasy",
          tone: "mystery",
          content: "Expanded",
          lore: "GM Lore",
          adventureGraph: {
            nodes: [
              {
                id: "horizon-2",
                type: "location" as const,
                title: "Old Dock",
                summary: "Expanded dock details",
                act: 2 as const,
                detailState: "detailed" as const,
              },
            ],
            edges: [],
          },
        },
      })),
    });

    const expanded = await expansion.expandNode(horizonNode, "", false);
    expect(expanded).toBe(true);
    expect(onExpanded).toHaveBeenCalledWith(harness.canvas.id);
    expect((harness.logic.nodes[0].data as any).entityId).toBe("vault-loc-1");
  });
});
