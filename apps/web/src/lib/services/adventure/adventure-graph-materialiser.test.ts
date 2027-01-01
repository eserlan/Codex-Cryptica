import { describe, it, expect, vi } from "vitest";
import {
  AdventureGraphMaterialiser,
  IncompleteMaterialisationRollbackError,
  adventureGraphMaterialiser,
  createDefaultVaultGateway,
} from "./adventure-graph-materialiser";
import {
  LBL,
  apply,
  createVault,
  deferred,
  makePlan,
  makeReusedPlan,
  mkEdge,
  mkEntity,
  startDeferredHandleCase,
} from "./adventure-graph-materialiser.fixtures";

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

  it("batches edges by source via addConnectionsForSource (once per source) and rolls back on false", async () => {
    const v = createVault("vault-a");
    const addConnectionsForSource = vi.fn(async () => true);
    v.gateway.addConnectionsForSource = addConnectionsForSource;

    const multiEdgePlan = makePlan({
      edges: [
        mkEdge("root:root", "scene:s1", "related_to", "starts with", true),
        mkEdge("root:root", "location:out", "located_in", "set at", false),
        mkEdge("root:root", "location:in", "part_of", "contains", true),
        mkEdge("root:root", "location:in", "part_of", "contains", true),
        mkEdge("scene:s1", "location:in", "located_in", "set in", false),
      ],
    });

    const res = await apply(multiEdgePlan, v);
    expect([res.edgesCreated, res.edgesSkipped]).toEqual([4, 1]);
    expect(v.spies.addConnection).not.toHaveBeenCalled();
    expect(addConnectionsForSource).toHaveBeenCalledTimes(2);
    expect(addConnectionsForSource).toHaveBeenNthCalledWith(
      1,
      "created-1-note",
      [
        {
          targetId: "created-2-note",
          type: "related_to",
          label: "starts with",
          hidden: true,
        },
        { targetId: "created-3-location", type: "located_in", label: "set at" },
        {
          targetId: "created-4-location",
          type: "part_of",
          label: "contains",
          hidden: true,
        },
      ],
    );
    expect(addConnectionsForSource).toHaveBeenNthCalledWith(
      2,
      "created-2-note",
      [{ targetId: "created-4-location", type: "located_in", label: "set in" }],
    );

    const failing = createVault("vault-a");
    failing.gateway.addConnectionsForSource = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    await expect(apply(multiEdgePlan, failing)).rejects.toThrow(
      /Failed to add 1 connection\(s\) for source/,
    );
    expect(failing.spies.bulkDelete).toHaveBeenCalledTimes(1);
    expect(Object.keys(failing.vaults["vault-a"]!)).toHaveLength(0);
  });

  it("createDefaultVaultGateway validates source/targets and merges connections in one updateEntity call", async () => {
    const v = createVault("vault-a", {
      s1: mkEntity("s1", "Scene", [LBL], {
        connections: [
          { target: "t1", type: "located_in", label: "set in", strength: 1 },
        ],
      }),
      t1: mkEntity("t1", "Dock", [LBL]),
      t2: mkEntity("t2", "Keep", [LBL]),
    });
    const gw = createDefaultVaultGateway(
      v.gateway as Parameters<typeof createDefaultVaultGateway>[0],
    );

    expect(
      await gw.addConnectionsForSource!("missing-src", [
        { targetId: "t1", type: "related_to", label: "link" },
      ]),
    ).toBe(false);
    expect(
      await gw.addConnectionsForSource!("s1", [
        { targetId: "t2", type: "related_to", label: "leads to" },
        { targetId: "missing-target", type: "part_of", label: "broken" },
      ]),
    ).toBe(false);
    expect(v.spies.updateEntity).not.toHaveBeenCalled();

    const ok = await gw.addConnectionsForSource!("s1", [
      { targetId: "t1", type: "located_in", label: "set in" },
      { targetId: "t2", type: "related_to", label: "leads to", hidden: true },
      { targetId: "t2", type: "related_to", label: "leads to", hidden: true },
      { targetId: "t2", type: "part_of", label: "within" },
    ]);
    expect(ok).toBe(true);
    expect(v.spies.updateEntity).toHaveBeenCalledTimes(1);
    expect(v.spies.updateEntity).toHaveBeenCalledWith("s1", {
      connections: [
        { target: "t1", type: "located_in", label: "set in", strength: 1 },
        {
          target: "t2",
          type: "related_to",
          label: "leads to",
          strength: 1,
          hidden: true,
        },
        { target: "t2", type: "part_of", label: "within", strength: 1 },
      ],
    });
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

  it("does not fall back to updateEntity on Vault B when getSpecificVaultHandle returns null after mid-await vault switch", async () => {
    const v = createVault("vault-a", {
      r1: mkEntity("r1", "Mara", ["ally"]),
      r2: mkEntity("r2", "Dock", ["port"], { type: "location" }),
    });
    v.vaults["vault-b"] = {
      r1: mkEntity("r1", "Vault B Mara", ["keep-b", LBL]),
    };
    v.enableDeleteInVault();
    const commitFn = v.enableConditionalCommit();
    const origCommit = commitFn.getMockImplementation()!;
    commitFn
      .mockImplementationOnce(origCommit)
      .mockImplementationOnce(async () => ({
        status: "write-failed" as const,
      }));

    // Calls 1 & 2 are for attaching r1 & r2 labels; call 3 is rollback for r1.
    v.gateway.getSpecificVaultHandle = vi
      .fn()
      .mockResolvedValueOnce({} as FileSystemDirectoryHandle)
      .mockResolvedValueOnce({} as FileSystemDirectoryHandle)
      .mockImplementationOnce(async () => {
        v.setVault("vault-b");
        return null as unknown as FileSystemDirectoryHandle;
      });

    await expect(apply(makeReusedPlan(1, 0), v)).rejects.toMatchObject({
      name: IncompleteMaterialisationRollbackError.name,
      expectedVaultId: "vault-a",
      unrevertedLabelEntityIds: ["r1"],
    });
    expect(v.spies.updateEntity).not.toHaveBeenCalled();
    expect(v.vaults["vault-b"]!.r1!.labels).toEqual(["keep-b", LBL]);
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

  it("aborts materialise() when active vault switches during async planning without requestVaultId", async () => {
    const v = createVault("vault-a");
    v.vaults["vault-b"] = {};
    const planGate = deferred<{
      ok: true;
      plan: ReturnType<typeof makePlan>;
    }>();
    const createAdventureMaterialisationPlan = vi.fn(() => planGate.promise);
    const materialiser = new AdventureGraphMaterialiser({
      vault: v.gateway,
      loadMaterialiser: async () =>
        ({
          createAdventureMaterialisationPlan,
        }) as unknown as typeof import("@codex/adventure-engine/materialiser"),
    });

    const pending = materialiser.materialise({
      kind: "adventure-json-v1",
      data: {},
    });
    await vi.waitFor(() =>
      expect(createAdventureMaterialisationPlan).toHaveBeenCalledTimes(1),
    );
    v.setVault("vault-b");
    planGate.resolve({ ok: true, plan: makePlan() });

    await expect(pending).rejects.toThrow(/Active vault changed/);
    expect(v.spies.createEntity).not.toHaveBeenCalled();
    expect(Object.keys(v.vaults["vault-b"]!)).toHaveLength(0);
    expect(Object.keys(v.vaults["vault-a"]!)).toHaveLength(0);
  });

  it("rereads current labels and preserves concurrent additions when getSpecificVaultHandle resolves null", async () => {
    const first = await startDeferredHandleCase(["ally", "user-added"]);
    first.resolve(null as unknown as FileSystemDirectoryHandle);
    const res = await first.pending;
    expect(res.addedLabels).toEqual([{ entityId: "r1", labels: [LBL] }]);
    expect(first.v.vaults["vault-a"]!.r1!.labels).toEqual([
      "ally",
      "user-added",
      LBL,
    ]);
    expect(first.v.spies.updateEntity).toHaveBeenCalledTimes(1);

    // When the adventure label was also added concurrently, updateEntity is skipped.
    const second = await startDeferredHandleCase(["ally", "user-added", LBL]);
    second.resolve(undefined);
    const res2 = await second.pending;
    expect(res2.addedLabels).toEqual([]);
    expect(second.v.spies.updateEntity).not.toHaveBeenCalled();
    expect(second.v.vaults["vault-a"]!.r1!.labels).toEqual([
      "ally",
      "user-added",
      LBL,
    ]);
  });

  it("requires requestVaultId for async gateway resolution and aborts if vault switches before resolution", async () => {
    const v = createVault("vault-a");
    v.vaults["vault-b"] = {};
    const getDefaultVault = vi.fn(async () => v.gateway);
    const materialiser = new AdventureGraphMaterialiser({ getDefaultVault });
    await expect(materialiser.applyPlan(makePlan())).rejects.toThrow(
      /requestVaultId is required/,
    );
    await expect(
      materialiser.materialise({ kind: "adventure-json-v1", data: {} }),
    ).rejects.toThrow(/requestVaultId is required/);
    expect(getDefaultVault).not.toHaveBeenCalled();

    const gwGate = deferred<typeof v.gateway>();
    const deferredGetVault = vi.fn(() => gwGate.promise);
    const deferredMaterialiser = new AdventureGraphMaterialiser({
      getDefaultVault: deferredGetVault,
    });
    const pending = deferredMaterialiser.applyPlan(makePlan(), {
      requestVaultId: "vault-a",
    });
    await vi.waitFor(() => expect(deferredGetVault).toHaveBeenCalledTimes(1));
    v.setVault("vault-b");
    gwGate.resolve(v.gateway);

    await expect(pending).rejects.toThrow(/Active vault changed/);
    expect(v.spies.createEntity).not.toHaveBeenCalled();
    expect(Object.keys(v.vaults["vault-b"]!)).toHaveLength(0);
  });

  it("rolls back fallback label when updateEntity mutates in-memory labels before rejecting", async () => {
    const conns = [{ target: "keep", type: "friendly", label: "ally" }];
    const v = createVault("vault-a", {
      r1: mkEntity("r1", "Mara", ["ally", "npc"], {
        parent: "world",
        connections: conns,
      }),
    });
    v.spies.updateEntity.mockImplementationOnce(async (id, updates) => {
      v.vaults["vault-a"]![id] = { ...v.vaults["vault-a"]![id], ...updates };
      throw new Error("scheduleSave failed");
    });

    await expect(apply(makeReusedPlan(1, 0, false), v)).rejects.toThrow(
      "scheduleSave failed",
    );
    expect(Object.keys(v.vaults["vault-a"]!)).toEqual(["r1"]);
    expect(v.vaults["vault-a"]!.r1).toMatchObject({
      labels: ["ally", "npc"],
      parent: "world",
      connections: conns,
    });
  });

  it("rolls back cleanly without IncompleteMaterialisationRollbackError if reused entity disappears", async () => {
    const v = createVault("vault-a", {});
    await expect(apply(makeReusedPlan(1, 0, false), v)).rejects.toThrow(
      /no longer exists/,
    );
    expect(v.spies.updateEntity).not.toHaveBeenCalled();
    expect(Object.keys(v.vaults["vault-a"]!)).toHaveLength(0);
  });
});
