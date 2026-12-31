import { describe, it, expect, vi } from "vitest";
import type {
  AdventureMaterialisationPlan,
  PlannedConnectionEdge,
  PlannedEntityNode,
  ReusedEntityPlan,
} from "@codex/adventure-engine/materialiser";
import {
  AdventureGraphMaterialiser,
  IncompleteMaterialisationRollbackError,
  adventureGraphMaterialiser,
  applyAdventureMaterialisationPlan,
  type AdventureMaterialiserVaultGateway,
  type MaterialiserEntitySnapshot,
} from "./adventure-graph-materialiser";

const LBL = "adventure:the-sunken-keep";
const EMPTY: string[] = [];
const SRC = {
  packageId: "pkg-1",
  packageVersion: "1.0.0",
  packageHash: "hash-1",
  actorIds: EMPTY,
  encounterIds: EMPTY,
  sourceTitle: "Keep",
  sourceFormat: "adventure-json/v1" as const,
  adventureLabel: LBL,
};

const mkEntity = (
  id: string,
  title: string,
  labels: string[],
  extra: Partial<MaterialiserEntitySnapshot> = {},
): MaterialiserEntitySnapshot => ({
  id,
  type: "character",
  title,
  labels,
  ...extra,
});

function mkNode(
  nodeKey: string,
  title: string,
  extra: Partial<PlannedEntityNode> = {},
): PlannedEntityNode {
  const [rawRole, sourceId = nodeKey] = nodeKey.split(":");
  const role = rawRole as PlannedEntityNode["role"];
  return {
    nodeKey,
    sourceId,
    role,
    type: extra.type ?? (role === "location" ? "location" : "note"),
    title,
    content: "Body",
    lore: "",
    labels: [LBL],
    aliases: EMPTY,
    visibility: "visible",
    adventureSource: { ...SRC, sourceId, sourceRole: role },
    ...extra,
  };
}

const mkEdge = (
  sourceNodeKey: string,
  targetNodeKey: string,
  type: PlannedConnectionEdge["type"],
  label: string,
  hidden = false,
  targetEntityId?: string,
): PlannedConnectionEdge => ({
  sourceNodeKey,
  targetNodeKey,
  targetSourceId: targetNodeKey.split(":")[1] ?? targetNodeKey,
  ...(targetEntityId ? { targetEntityId } : {}),
  type,
  label,
  hidden,
  dedupeKey: `${targetNodeKey}::${type}::${label}`,
});

const mkReused = (
  entityId: string,
  sourceId: string,
  title: string,
): ReusedEntityPlan => ({
  sourceId,
  nodeKey: `actor:${sourceId}`,
  role: "actor",
  entityId,
  title,
  type: "character",
  matchStatus: "reuse-confirmed",
  needsAdventureLabel: true,
  labelsToAdd: [LBL],
  isHidden: false,
});

const BASE_NODES: PlannedEntityNode[] = [
  mkNode("root:root", "Keep", {
    kind: "adventure",
    lore: "GM",
    labels: [LBL, "hidden"],
    visibility: "hidden",
  }),
  mkNode("scene:s1", "Gate", {
    kind: "scene",
    parentNodeKey: "root:root",
    labels: [LBL, "hidden"],
    visibility: "hidden",
  }),
  mkNode("location:in", "Inner", { parentNodeKey: "location:out" }),
  mkNode("location:out", "Outer", { parentNodeKey: "root:root" }),
];
const BASE_EDGES: PlannedConnectionEdge[] = [
  mkEdge("root:root", "scene:s1", "related_to", "starts with", true),
  mkEdge("scene:s1", "location:in", "located_in", "set in", false),
];
const BASE_SUMMARY = {
  createdCount: 4,
  reusedCount: 0,
  edgeCount: 2,
  ambiguityCount: 0,
  warningCount: 0,
  hiddenCount: 2,
};

const makePlan = (
  ov: Partial<AdventureMaterialisationPlan> = {},
): AdventureMaterialisationPlan => ({
  ...SRC,
  rootNodeKey: "root:root",
  snapshotMode: "embedded",
  nodes: BASE_NODES,
  edges: BASE_EDGES,
  reusedEntities: [],
  matchDecisions: [],
  ambiguities: [],
  warnings: [],
  summary: BASE_SUMMARY,
  ...ov,
});

function createVault(
  initialVaultId: string | null = "vault-a",
  initialEntities: Record<string, MaterialiserEntitySnapshot> = {},
) {
  let activeVaultId = initialVaultId;
  const vaults: Record<string, Record<string, MaterialiserEntitySnapshot>> = {
    [initialVaultId ?? "default"]: { ...initialEntities },
  };
  let seq = 0;
  const ensure = (id: string | null) => (vaults[id ?? "default"] ??= {});
  const spies = {
    createEntity: vi.fn(async (type, title, d = {}) => {
      const id = `created-${++seq}-${type}`;
      ensure(activeVaultId)[id] = {
        ...d,
        id,
        type,
        title,
        labels: [...(d.labels ?? [])],
        aliases: [...(d.aliases ?? [])],
        connections: [],
        _path: [`folder/${id}.md`],
      };
      return id;
    }),
    addConnection: vi.fn(
      async (sId, tId, type, label, _s, opts?: { hidden?: boolean }) => {
        const src = ensure(activeVaultId)[sId];
        if (!src) return false;
        const edge = {
          target: tId,
          type,
          label,
          ...(opts?.hidden ? { hidden: true } : {}),
        };
        src.connections = [...(src.connections ?? []), edge];
        return true;
      },
    ),
    bulkDelete: vi.fn(async (ids: string[]) => {
      const store = ensure(activeVaultId);
      for (const id of ids) delete store[id];
      return { failedIds: [], cancelledIds: [] };
    }),
    updateEntity: vi.fn(async (id: string, updates: { labels?: string[] }) => {
      const store = ensure(activeVaultId);
      if (!store[id]) return false;
      store[id] = { ...store[id], ...updates };
      return true;
    }),
    flushPendingSaves: vi.fn(async () => {}),
  };
  const gateway: AdventureMaterialiserVaultGateway = {
    get activeVaultId() {
      return activeVaultId;
    },
    get entities() {
      return ensure(activeVaultId);
    },
    ...spies,
  };
  const setVault = (next: string | null) => {
    activeVaultId = next;
    ensure(next);
  };
  const enableDeleteInVault = () => {
    const fn = vi.fn(async (vaultId: string, ids: string[]) => {
      for (const id of ids) delete vaults[vaultId]?.[id];
      return { failedIds: [], cancelledIds: [] };
    });
    gateway.deleteInVault = fn;
    return fn;
  };
  const enableConditionalCommit = () => {
    type CommitFn = NonNullable<
      AdventureMaterialiserVaultGateway["commitEntityConditionally"]
    >;
    const fn = vi.fn<CommitFn>(async (params) => {
      const res = await params.prepare(ensure(activeVaultId)[params.entityId]);
      if (!res.ok) return { status: "aborted", reason: res.reason };
      ensure(activeVaultId)[params.entityId] = res.next;
      return { status: "saved", entity: res.next };
    });
    gateway.getSpecificVaultHandle = vi.fn(
      async () => ({}) as FileSystemDirectoryHandle,
    );
    gateway.commitEntityConditionally = fn;
    return fn;
  };
  const interceptSecondCreate = (afterSecond: () => void) => {
    const orig = spies.createEntity.getMockImplementation()!;
    spies.createEntity
      .mockImplementationOnce(orig)
      .mockImplementationOnce(async (t, title, d) => {
        const id = await orig(t, title, d);
        afterSecond();
        return id;
      });
  };
  const setupOneLabelThen = (onSecond: () => boolean) => {
    spies.updateEntity
      .mockImplementationOnce(async (id, updates) => {
        vaults["vault-a"]![id] = { ...vaults["vault-a"]![id], ...updates };
        return true;
      })
      .mockImplementationOnce(async () => onSecond());
  };
  return {
    gateway,
    vaults,
    setVault,
    enableDeleteInVault,
    enableConditionalCommit,
    interceptSecondCreate,
    setupOneLabelThen,
    spies,
  };
}

const makeReusedPlan = (nCount: number, eCount: number, extraReused = true) =>
  makePlan({
    nodes: BASE_NODES.slice(0, nCount),
    edges: BASE_EDGES.slice(0, eCount),
    reusedEntities: extraReused
      ? [mkReused("r1", "n1", "Mara"), mkReused("r2", "l1", "Dock")]
      : [mkReused("r1", "n1", "Mara")],
  });

const apply = (
  plan: AdventureMaterialisationPlan,
  v: ReturnType<typeof createVault>,
  signal?: AbortSignal,
) => applyAdventureMaterialisationPlan(plan, { vault: v.gateway, signal });

describe("AdventureGraphMaterialiser (#6807b)", () => {
  it("creates root first, orders nested locations parent-before-child, and wires typed edges", async () => {
    const v = createVault("vault-a");
    const res = await adventureGraphMaterialiser.applyPlan(makePlan(), {
      vault: v.gateway,
    });
    expect(res.rootEntityId).toBe("created-1-note");
    expect(res.createdEntityIds).toHaveLength(4);
    expect([res.edgesCreated, res.edgesSkipped]).toEqual([2, 0]);
    const store = v.vaults["vault-a"]!;
    expect(store["created-2-note"]?.parent).toBe("created-1-note");
    expect(store["created-3-location"]?.parent).toBe("created-1-note");
    expect(store["created-4-location"]?.parent).toBe("created-3-location");
    expect(v.spies.addConnection).toHaveBeenNthCalledWith(
      1,
      "created-1-note",
      "created-2-note",
      "related_to",
      "starts with",
      1,
      { hidden: true },
    );
    expect(v.spies.addConnection).toHaveBeenNthCalledWith(
      2,
      "created-2-note",
      "created-4-location",
      "located_in",
      "set in",
      1,
      undefined,
    );
  });

  it("attaches adventureLabel to reused entities non-destructively and skips existing labels", async () => {
    const conns = [{ target: "other-1", type: "friendly", label: "trusted" }];
    const v = createVault("vault-a", {
      r1: mkEntity("r1", "Mara", ["ally", "harbour"], {
        parent: "keep-folder",
        visibility: "visible",
        connections: conns,
      }),
      r2: mkEntity("r2", "Pier", [LBL.toUpperCase(), "dock"], {
        type: "location",
      }),
    });
    const plan = makePlan({
      ...makeReusedPlan(1, 0),
      edges: [
        mkEdge("root:root", "actor:n1", "related_to", "features", true, "r1"),
      ],
    });
    const res = await apply(plan, v);
    expect(res.addedLabels).toEqual([{ entityId: "r1", labels: [LBL] }]);
    expect(v.spies.updateEntity).toHaveBeenCalledTimes(1);
    expect(v.spies.flushPendingSaves).toHaveBeenCalledTimes(1);
    expect(v.vaults["vault-a"]!.r1).toMatchObject({
      labels: ["ally", "harbour", LBL],
      parent: "keep-folder",
      connections: conns,
    });
  });

  it("uses commitEntityConditionally when a vault handle is available", async () => {
    const v = createVault("vault-a", {
      r1: mkEntity("r1", "Mara", ["ally"], { parent: "orig-parent" }),
    });
    const commitFn = v.enableConditionalCommit();
    const res = await apply(makeReusedPlan(1, 0, false), v);
    expect(commitFn).toHaveBeenCalledTimes(1);
    expect(res.addedLabels).toHaveLength(1);
    expect(v.vaults["vault-a"]!.r1).toMatchObject({
      labels: ["ally", LBL],
      parent: "orig-parent",
    });
  });

  it("is idempotent on retry and creates zero duplicates when provenance matches", async () => {
    const v = createVault("vault-a");
    const plan = makePlan();
    await apply(plan, v);
    v.spies.createEntity.mockClear();
    v.spies.addConnection.mockClear();

    const retry = await apply(plan, v);
    expect(retry.createdEntityIds).toEqual([]);
    expect(retry.reusedEntityIds).toHaveLength(4);
    expect([retry.edgesCreated, retry.edgesSkipped]).toEqual([0, 2]);
    expect(v.spies.createEntity).not.toHaveBeenCalled();

    const copyLbl = `${LBL}-2`;
    const copyPlan = makePlan({
      adventureLabel: copyLbl,
      nodes: plan.nodes.map((n) => ({
        ...n,
        labels: [...n.labels.filter((l) => l !== LBL), copyLbl],
        adventureSource: { ...n.adventureSource, adventureLabel: copyLbl },
      })),
    });
    const copyRes = await apply(copyPlan, v);
    expect(copyRes.createdEntityIds).toHaveLength(4);
    expect(Object.keys(v.vaults["vault-a"]!)).toHaveLength(8);
  });

  it("rolls back all created entities when addConnection returns false", async () => {
    const v = createVault("vault-a");
    v.spies.addConnection
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    await expect(apply(makePlan(), v)).rejects.toThrow(
      /Failed to add connection/,
    );
    expect(v.spies.bulkDelete).toHaveBeenCalledTimes(1);
    expect(Object.keys(v.vaults["vault-a"]!)).toHaveLength(0);
  });

  it("rolls back created entities and reverts ONLY added labels on reused entities on failure", async () => {
    const conns = [{ target: "keep", type: "friendly", label: "ally" }];
    const v = createVault("vault-a", {
      r1: mkEntity("r1", "Mara", ["ally", "npc"], {
        parent: "world",
        connections: conns,
      }),
      r2: mkEntity("r2", "Dock", ["dock"], { type: "location" }),
    });
    v.setupOneLabelThen(() => false);
    await expect(apply(makeReusedPlan(2, 1), v)).rejects.toThrow(
      /Failed to attach adventure label/,
    );
    expect(Object.keys(v.vaults["vault-a"]!)).toEqual(["r1", "r2"]);
    expect(v.vaults["vault-a"]!.r1).toMatchObject({
      labels: ["ally", "npc"],
      parent: "world",
      connections: conns,
    });
  });

  it("handles mid-save vault switch via deleteInVault without touching the newly active vault", async () => {
    const v = createVault("vault-a");
    v.vaults["vault-b"] = {
      keepB: mkEntity("keepB", "B", [], { type: "note" }),
    };
    const deleteInVault = v.enableDeleteInVault();
    v.interceptSecondCreate(() => v.setVault("vault-b"));
    await expect(apply(makePlan(), v)).rejects.toThrow(/Active vault changed/);
    expect(deleteInVault).toHaveBeenCalledWith("vault-a", [
      "created-1-note",
      "created-2-note",
    ]);
    expect(v.spies.bulkDelete).not.toHaveBeenCalled();
    expect(Object.keys(v.vaults["vault-a"]!)).toHaveLength(0);
    expect(v.vaults["vault-b"]!.keepB).toBeDefined();
  });

  it("fails closed with IncompleteMaterialisationRollbackError when vault switches with unreverted labels", async () => {
    const v = createVault("vault-a", {
      r1: mkEntity("r1", "Mara", ["ally"]),
      r2: mkEntity("r2", "Dock", ["port"], { type: "location" }),
    });
    v.enableDeleteInVault();
    v.setupOneLabelThen(() => {
      v.setVault("vault-b");
      return true;
    });
    await expect(apply(makeReusedPlan(1, 0), v)).rejects.toMatchObject({
      name: IncompleteMaterialisationRollbackError.name,
      expectedVaultId: "vault-a",
      remainingCreatedIds: [],
      unrevertedLabelEntityIds: ["r1", "r2"],
    });
    expect(v.vaults["vault-b"]!.r1).toBeUndefined();
  });

  it("aborts cleanly before writes on pre-aborted signal, and rolls back on mid-flight abort", async () => {
    const v = createVault("vault-a");
    const pre = new AbortController();
    pre.abort(new Error("user cancelled"));
    await expect(apply(makePlan(), v, pre.signal)).rejects.toThrow(
      "user cancelled",
    );
    expect(v.spies.createEntity).not.toHaveBeenCalled();

    const mid = new AbortController();
    v.interceptSecondCreate(() => mid.abort(new Error("mid-flight abort")));
    await expect(apply(makePlan(), v, mid.signal)).rejects.toThrow(
      "mid-flight abort",
    );
    expect(Object.keys(v.vaults["vault-a"]!)).toHaveLength(0);
  });

  it("lazily imports @codex/adventure-engine/materialiser inside materialise()", async () => {
    const v = createVault("vault-a");
    const createAdventureMaterialisationPlan = vi.fn(async () => ({
      ok: true as const,
      plan: makePlan(),
    }));
    const loadMaterialiser = vi.fn(
      async () =>
        ({
          createAdventureMaterialisationPlan,
        }) as unknown as typeof import("@codex/adventure-engine/materialiser"),
    );
    const materialiser = new AdventureGraphMaterialiser({
      vault: v.gateway,
      loadMaterialiser,
    });
    expect(loadMaterialiser).not.toHaveBeenCalled();
    const result = await materialiser.materialise({
      kind: "adventure-json-v1",
      data: {},
    });
    expect(loadMaterialiser).toHaveBeenCalledTimes(1);
    expect(result.ok && result.applied.rootEntityId).toBe("created-1-note");
  });
});
