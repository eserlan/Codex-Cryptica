import { describe, expect, it } from "bun:test";
import {
  analyzeVaultGraph,
  MAX_GRAPH_ANALYSIS_EDGES,
  MAX_GRAPH_ANALYSIS_ENTITIES,
  MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
  MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
  VaultGraphAnalysisLimitError,
  type AuditableEntity,
  type GraphAnalyzableEntity,
} from "./index";

function node(
  id: string,
  overrides: Partial<GraphAnalyzableEntity> = {},
): GraphAnalyzableEntity {
  return {
    id,
    title: `Title ${id}`,
    type: "character",
    status: "active",
    labels: [],
    connections: [],
    ...overrides,
  };
}

describe("analyzeVaultGraph safety, scale, and isolation", () => {
  it("handles a 10,000-node deep path without call-stack overflow", () => {
    const count = 10_000;
    const entities: GraphAnalyzableEntity[] = new Array(count);
    for (let i = 0; i < count; i++) {
      const id = `n${String(i).padStart(5, "0")}`;
      entities[i] = node(id, {
        connections:
          i + 1 < count
            ? [{ target: `n${String(i + 1).padStart(5, "0")}`, type: "next" }]
            : [],
      });
    }

    const res = analyzeVaultGraph(entities, {
      reachabilityFrom: "n00000",
    });
    expect(res.snapshotEntityCount).toBe(count);
    expect(res.edgeCount).toBe(count - 1);
    expect(res.bridges?.total).toBe(count - 1);
    expect(res.articulationPoints?.total).toBe(count - 2);
    expect(res.disconnectedComponents).toMatchObject({
      componentCount: 1,
      clusterCount: 1,
      isolatedNodeCount: 0,
      largestComponentSize: count,
      isConnected: true,
    });
    expect(res.directedStats?.reachability).toEqual({
      originId: "n00000",
      existsInSnapshot: true,
      directedReachableCount: count,
      undirectedReachableCount: count,
      directedUnreachableCount: 0,
      maxDirectedDistance: count - 1,
      maxUndirectedDistance: count - 1,
    });
  });

  it("enforces MAX_GRAPH_ANALYSIS_ENTITIES and MAX_GRAPH_ANALYSIS_EDGES caps", () => {
    const tooManyEntities: AuditableEntity[] = new Array(
      MAX_GRAPH_ANALYSIS_ENTITIES + 1,
    );
    for (let i = 0; i < tooManyEntities.length; i++) {
      tooManyEntities[i] = { id: `e${i}` };
    }
    expect(() => analyzeVaultGraph(tooManyEntities)).toThrow(
      VaultGraphAnalysisLimitError,
    );
    try {
      analyzeVaultGraph(tooManyEntities);
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect((err as VaultGraphAnalysisLimitError).errorCode).toBe(
        "vault_too_large",
      );
      expect((err as VaultGraphAnalysisLimitError).resource).toBe("entities");
      expect((err as VaultGraphAnalysisLimitError).limit).toBe(
        MAX_GRAPH_ANALYSIS_ENTITIES,
      );
    }

    const edges = Array.from({ length: MAX_GRAPH_ANALYSIS_EDGES + 1 }, () => ({
      target: "b",
      type: "link",
    }));
    const tooManyEdges: AuditableEntity[] = [
      { id: "a", connections: edges },
      { id: "b" },
    ];
    try {
      analyzeVaultGraph(tooManyEdges);
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect((err as VaultGraphAnalysisLimitError).errorCode).toBe(
        "vault_too_large",
      );
      expect((err as VaultGraphAnalysisLimitError).resource).toBe("edges");
      expect((err as VaultGraphAnalysisLimitError).limit).toBe(
        MAX_GRAPH_ANALYSIS_EDGES,
      );
    }
  });

  it("terminates edge collection early at MAX_GRAPH_ANALYSIS_EDGES + 1 without counting filtered edges", () => {
    const target = node("target");
    const excludedDraft = node("draft-node", {
      status: "draft",
      connections: [{ target: "target", type: "draft_link" }],
    });
    const hiddenNode = node("hidden-node", {
      visibility: "hidden",
      connections: [{ target: "target", type: "hidden_entity_link" }],
    });

    const source1Connections: {
      target: string;
      type?: string;
      hidden?: boolean;
    }[] = [];
    for (let i = 0; i < 100; i++) {
      source1Connections.push({ target: "missing", type: "dangling" });
      source1Connections.push({ target: "draft-node", type: "to_draft" });
      source1Connections.push({
        target: "hidden-node",
        type: "to_hidden_entity",
      });
      source1Connections.push({
        target: "target",
        type: "secret",
        hidden: true,
      });
    }
    for (let i = 0; i < MAX_GRAPH_ANALYSIS_EDGES; i++) {
      source1Connections.push({ target: "target", type: "link" });
    }
    const source1 = node("s1", { connections: source1Connections });

    const atCap = analyzeVaultGraph(
      [target, excludedDraft, hiddenNode, source1],
      {
        visibility: { sharedMode: true, defaultVisibility: "visible" },
        includeHiddenConnections: false,
        sections: ["relationshipDistribution"],
      },
    );
    expect(atCap.edgeCount).toBe(MAX_GRAPH_ANALYSIS_EDGES);

    let laterConnectionsAccessed = false;
    let laterParentAccessed = false;
    const laterTrap: GraphAnalyzableEntity = {
      id: "later-trap",
      title: "Later Trap",
      type: "character",
      status: "active",
    };
    Object.defineProperty(laterTrap, "connections", {
      enumerable: true,
      get() {
        laterConnectionsAccessed = true;
        return [{ target: "target", type: "should_not_read" }];
      },
    });
    Object.defineProperty(laterTrap, "parent", {
      enumerable: true,
      get() {
        laterParentAccessed = true;
        return "target";
      },
    });

    const source2 = node("s2", {
      connections: [{ target: "target", type: "overflow" }],
    });

    try {
      analyzeVaultGraph(
        [target, excludedDraft, hiddenNode, source1, source2, laterTrap],
        {
          visibility: { sharedMode: true, defaultVisibility: "visible" },
          includeHiddenConnections: false,
          includeContainment: true,
        },
      );
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect((err as VaultGraphAnalysisLimitError).errorCode).toBe(
        "vault_too_large",
      );
      expect((err as VaultGraphAnalysisLimitError).resource).toBe("edges");
      expect((err as VaultGraphAnalysisLimitError).actual).toBe(
        MAX_GRAPH_ANALYSIS_EDGES + 1,
      );
      expect((err as VaultGraphAnalysisLimitError).limit).toBe(
        MAX_GRAPH_ANALYSIS_EDGES,
      );
    }
    expect(laterConnectionsAccessed).toBe(false);
    expect(laterParentAccessed).toBe(false);
  });

  it("terminates edge collection early at MAX_GRAPH_ANALYSIS_EXAMINED_EDGES + 1 even when all connections are dangling", () => {
    const danglingConnections = Array.from(
      { length: MAX_GRAPH_ANALYSIS_EXAMINED_EDGES + 1 },
      () => ({ target: "missing", type: "dangling" }),
    );
    const source = node("s1", { connections: danglingConnections });

    let laterConnectionsAccessed = false;
    let laterParentAccessed = false;
    const laterTrap: GraphAnalyzableEntity = {
      id: "later-trap",
      title: "Later Trap",
      type: "character",
      status: "active",
    };
    Object.defineProperty(laterTrap, "connections", {
      enumerable: true,
      get() {
        laterConnectionsAccessed = true;
        return [{ target: "s1", type: "should_not_read" }];
      },
    });
    Object.defineProperty(laterTrap, "parent", {
      enumerable: true,
      get() {
        laterParentAccessed = true;
        return "s1";
      },
    });

    try {
      analyzeVaultGraph([source, laterTrap], {
        includeContainment: true,
      });
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect((err as VaultGraphAnalysisLimitError).errorCode).toBe(
        "vault_too_large",
      );
      expect((err as VaultGraphAnalysisLimitError).resource).toBe("edges");
      expect((err as VaultGraphAnalysisLimitError).actual).toBe(
        MAX_GRAPH_ANALYSIS_EXAMINED_EDGES + 1,
      );
      expect((err as VaultGraphAnalysisLimitError).limit).toBe(
        MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
      );
    }
    expect(laterConnectionsAccessed).toBe(false);
    expect(laterParentAccessed).toBe(false);
  });

  it("terminates entity projection early at MAX_GRAPH_ANALYSIS_ENTITIES + 1 without counting filtered entities", () => {
    const filtered: GraphAnalyzableEntity[] = [
      node("draft-a", { status: "draft" }),
      node("hidden-a", { visibility: "hidden" }),
      node("tagged-hidden-a", { labels: ["hidden"] }),
    ];
    const matching: GraphAnalyzableEntity[] = new Array(
      MAX_GRAPH_ANALYSIS_ENTITIES,
    );
    for (let i = 0; i < MAX_GRAPH_ANALYSIS_ENTITIES; i++) {
      matching[i] = node(`e${i}`);
    }

    const atCap = analyzeVaultGraph([...filtered, ...matching], {
      visibility: { sharedMode: true, defaultVisibility: "visible" },
      sections: ["orphans"],
    });
    expect(atCap.snapshotEntityCount).toBe(MAX_GRAPH_ANALYSIS_ENTITIES);

    let laterEntityAccessed = false;
    const entities: GraphAnalyzableEntity[] = [
      ...filtered,
      ...matching,
      node("overflow"),
    ];
    const trapIndex = entities.length;
    entities.length += 1;
    Object.defineProperty(entities, trapIndex, {
      enumerable: true,
      get() {
        laterEntityAccessed = true;
        return node("later-trap");
      },
    });

    try {
      analyzeVaultGraph(entities, {
        visibility: { sharedMode: true, defaultVisibility: "visible" },
      });
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect((err as VaultGraphAnalysisLimitError).errorCode).toBe(
        "vault_too_large",
      );
      expect((err as VaultGraphAnalysisLimitError).resource).toBe("entities");
      expect((err as VaultGraphAnalysisLimitError).actual).toBe(
        MAX_GRAPH_ANALYSIS_ENTITIES + 1,
      );
      expect((err as VaultGraphAnalysisLimitError).limit).toBe(
        MAX_GRAPH_ANALYSIS_ENTITIES,
      );
    }
    expect(laterEntityAccessed).toBe(false);
  });

  it("terminates entity projection early at MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1 for all-draft and visibility-filtered snapshots", () => {
    const buildTrappedList = (
      makeItem: (i: number) => GraphAnalyzableEntity,
    ) => {
      const items: GraphAnalyzableEntity[] = new Array(
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
      );
      for (let i = 0; i < MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES; i++) {
        items[i] = makeItem(i);
      }
      let trapAccessed = false;
      const trapIndex = items.length;
      items.length += 1;
      Object.defineProperty(items, trapIndex, {
        enumerable: true,
        get() {
          trapAccessed = true;
          return makeItem(trapIndex);
        },
      });
      return { items, wasTrapAccessed: () => trapAccessed };
    };

    const allDraftsAtCap: GraphAnalyzableEntity[] = new Array(
      MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
    );
    for (let i = 0; i < MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES; i++) {
      allDraftsAtCap[i] = node(`d${i}`, { status: "draft" });
    }
    expect(
      analyzeVaultGraph(allDraftsAtCap, { sections: ["orphans"] })
        .snapshotEntityCount,
    ).toBe(0);

    const draftTrap = buildTrappedList((i) =>
      node(`draft-${i}`, { status: "draft" }),
    );
    try {
      analyzeVaultGraph(draftTrap.items);
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect((err as VaultGraphAnalysisLimitError).errorCode).toBe(
        "vault_too_large",
      );
      expect((err as VaultGraphAnalysisLimitError).resource).toBe("entities");
      expect((err as VaultGraphAnalysisLimitError).actual).toBe(
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1,
      );
      expect((err as VaultGraphAnalysisLimitError).limit).toBe(
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
      );
    }
    expect(draftTrap.wasTrapAccessed()).toBe(false);

    const hiddenTrap = buildTrappedList((i) =>
      node(`hidden-${i}`, { visibility: "hidden" }),
    );
    try {
      analyzeVaultGraph(hiddenTrap.items, {
        visibility: { sharedMode: true, defaultVisibility: "visible" },
      });
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect((err as VaultGraphAnalysisLimitError).errorCode).toBe(
        "vault_too_large",
      );
      expect((err as VaultGraphAnalysisLimitError).resource).toBe("entities");
      expect((err as VaultGraphAnalysisLimitError).actual).toBe(
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1,
      );
      expect((err as VaultGraphAnalysisLimitError).limit).toBe(
        MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
      );
    }
    expect(hiddenTrap.wasTrapAccessed()).toBe(false);
  });

  it("is immune to __proto__, constructor, and toString entity IDs and edge types", () => {
    const entities = [
      node("__proto__", {
        title: "Proto",
        connections: [{ target: "constructor", type: "__proto__" }],
      }),
      node("constructor", {
        title: "Ctor",
        connections: [{ target: "toString", type: "constructor" }],
      }),
      node("toString", { title: "ToStr" }),
    ];

    const res = analyzeVaultGraph(entities, {
      reachabilityFrom: "__proto__",
    });
    expect(res.snapshotEntityCount).toBe(3);
    expect(res.bridges?.total).toBe(2);
    expect(res.articulationPoints?.items.map((n) => n.id)).toEqual([
      "constructor",
    ]);
    expect(res.relationshipDistribution?.items).toEqual([
      { type: "__proto__", count: 1 },
      { type: "constructor", count: 1 },
    ]);
    expect(res.directedStats?.reachability).toMatchObject({
      originId: "__proto__",
      existsInSnapshot: true,
      directedReachableCount: 3,
      maxDirectedDistance: 2,
    });
  });

  it("isolates hidden entities, drafts, dangling targets, and never leaks content/lore/image fields", () => {
    const entities = [
      node("hero", {
        title: "Hero",
        content: "SECRET_CONTENT_DO_NOT_LEAK",
        summary: "SECRET_SUMMARY",
        contentPreview: "SECRET_PREVIEW",
        lore: "SECRET_LORE",
        image: "images/secret.webp",
        connections: [
          { target: "gm-secret", type: "secret_link" },
          { target: "dangling-id", type: "broken" },
          { target: "town", type: "lives_in", hidden: true },
        ],
      }),
      node("town", { title: "Town", type: "location" }),
      node("gm-secret", {
        title: "Secret Villain",
        visibility: "hidden",
        connections: [{ target: "town", type: "controls" }],
      }),
      node("tagged-hidden", {
        title: "Hidden Cult",
        labels: ["hidden"],
        parent: "town",
      }),
      node("draft-npc", {
        title: "Draft NPC",
        status: "draft",
        connections: [{ target: "hero", type: "knows" }],
      }),
    ];

    const playerView = analyzeVaultGraph(entities, {
      visibility: { sharedMode: true, defaultVisibility: "visible" },
      includeContainment: true,
      includeHiddenConnections: false,
      reachabilityFrom: "gm-secret",
    });
    expect(playerView.snapshotEntityCount).toBe(2);
    expect(playerView.edgeCount).toBe(0);
    expect(playerView.orphans?.items.map((n) => n.id)).toEqual([
      "hero",
      "town",
    ]);
    expect(playerView.directedStats?.reachability?.existsInSnapshot).toBe(
      false,
    );

    const gmView = analyzeVaultGraph(entities, { includeContainment: true });
    expect(gmView.snapshotEntityCount).toBe(4);
    expect(gmView.edgeCount).toBe(4);
    expect(
      gmView.hubs?.items.find((n) => n.id === "gm-secret")?.hiddenFromPlayers,
    ).toBe(true);
    expect(
      gmView.hubs?.items.find((n) => n.id === "tagged-hidden")
        ?.hiddenFromPlayers,
    ).toBe(true);
    expect(gmView.bridges?.items).toEqual([
      {
        sourceId: "tagged-hidden",
        sourceTitle: "Hidden Cult",
        targetId: "town",
        targetTitle: "Town",
        type: "parent",
        kind: "containment",
        hiddenFromPlayers: true,
      },
    ]);

    const serialized = JSON.stringify(gmView);
    expect(serialized).not.toContain("SECRET_CONTENT_DO_NOT_LEAK");
    expect(serialized).not.toContain("SECRET_SUMMARY");
    expect(serialized).not.toContain("SECRET_PREVIEW");
    expect(serialized).not.toContain("SECRET_LORE");
    expect(serialized).not.toContain("images/secret.webp");
    expect(serialized).not.toContain("dangling-id");
    expect(serialized).not.toContain("draft-npc");
  });

  it("supports section subset filtering", () => {
    const res = analyzeVaultGraph([node("a"), node("b")], {
      sections: ["orphans", "degreeDistribution"],
    });
    expect(res.orphans?.total).toBe(2);
    expect(res.degreeDistribution?.zeroCount).toBe(2);
    expect(res.disconnectedComponents).toBeUndefined();
    expect(res.hubs).toBeUndefined();
    expect(res.relationshipDistribution).toBeUndefined();
    expect(res.underconnected).toBeUndefined();
    expect(res.bridges).toBeUndefined();
    expect(res.articulationPoints).toBeUndefined();
    expect(res.directedStats).toBeUndefined();
  });
});
