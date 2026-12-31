import { describe, expect, it } from "bun:test";
import {
  analyzeVaultGraph,
  MAX_GRAPH_NODE_TITLE_CHARS,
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

describe("analyzeVaultGraph core topology & distributions", () => {
  it("handles an empty vault cleanly", () => {
    const res = analyzeVaultGraph([]);
    expect(res.snapshotEntityCount).toBe(0);
    expect(res.edgeCount).toBe(0);
    expect(res.draftPolicy).toBe("exclude");
    expect(res.includeContainment).toBe(false);
    expect(res.countMode).toBe("edges");
    expect(res.orphans).toEqual({ total: 0, items: [] });
    expect(res.disconnectedComponents).toEqual({
      componentCount: 0,
      isolatedNodeCount: 0,
      clusterCount: 0,
      largestComponentSize: 0,
      isConnected: false,
      componentSort: "largest",
      includeIsolatedComponents: false,
      totalListed: 0,
      items: [],
    });
    expect(res.hubs).toEqual({ total: 0, items: [] });
    expect(res.degreeDistribution).toEqual({
      min: 0,
      max: 0,
      mean: 0,
      median: 0,
      p90: 0,
      zeroCount: 0,
      totalDegreeSum: 0,
      buckets: [
        { label: "0", min: 0, max: 0, count: 0 },
        { label: "1", min: 1, max: 1, count: 0 },
        { label: "2-3", min: 2, max: 3, count: 0 },
        { label: "4-6", min: 4, max: 6, count: 0 },
        { label: "7-12", min: 7, max: 12, count: 0 },
        { label: "13+", min: 13, max: null, count: 0 },
      ],
    });
    expect(res.relationshipDistribution).toEqual({
      totalTypes: 0,
      totalEdges: 0,
      hiddenEdgeCount: 0,
      containmentEdgeCount: 0,
      items: [],
    });
    expect(res.underconnected).toEqual({ maxDegree: 1, total: 0, items: [] });
    expect(res.bridges).toEqual({ total: 0, items: [] });
    expect(res.articulationPoints).toEqual({ total: 0, items: [] });
    expect(res.directedStats).toEqual({
      directedEdgeCount: 0,
      sourceCount: 0,
      sinkCount: 0,
      reciprocalPairCount: 0,
      selfLoopEdgeCount: 0,
      selfLoopNodeCount: 0,
      selfLoopOnlyNodeCount: 0,
      sources: [],
      sinks: [],
    });
  });

  it("handles a single node and distinguishes orphans from self-loop-only nodes", () => {
    const single = analyzeVaultGraph([node("solo")]);
    expect(single.snapshotEntityCount).toBe(1);
    expect(single.orphans?.total).toBe(1);
    expect(single.disconnectedComponents).toMatchObject({
      componentCount: 1,
      isolatedNodeCount: 1,
      clusterCount: 0,
      largestComponentSize: 1,
      isConnected: true,
      totalListed: 0,
      items: [],
    });

    const entities = [
      node("orphan"),
      node("self-only", {
        connections: [
          { target: "self-only", type: "reflects" },
          { target: "self-only", type: "mirrors" },
        ],
      }),
      node("peer-a", {
        connections: [
          { target: "peer-a", type: "loop" },
          { target: "peer-b", type: "knows" },
        ],
      }),
      node("peer-b"),
    ];

    const res = analyzeVaultGraph(entities);
    expect(res.orphans?.items.map((n) => n.id)).toEqual(["orphan"]);
    expect(res.directedStats).toMatchObject({
      selfLoopEdgeCount: 3,
      selfLoopNodeCount: 2,
      selfLoopOnlyNodeCount: 1,
    });
    expect(res.disconnectedComponents?.isolatedNodeCount).toBe(
      (res.orphans?.total ?? 0) +
        (res.directedStats?.selfLoopOnlyNodeCount ?? 0),
    );
    expect(res.disconnectedComponents?.clusterCount).toBe(1);
    expect(res.disconnectedComponents?.componentCount).toBe(3);

    const withIsolated = analyzeVaultGraph(entities, {
      includeIsolatedComponents: true,
      componentSort: "smallest",
    });
    expect(withIsolated.disconnectedComponents?.totalListed).toBe(3);
    expect(
      withIsolated.disconnectedComponents?.items.map((c) => c.size),
    ).toEqual([1, 1, 2]);
    expect(
      withIsolated.disconnectedComponents?.items.map((c) => c.edgeCount),
    ).toEqual([0, 2, 2]);
  });

  it("distinguishes disconnected clusters and sorts largest vs smallest cleanly", () => {
    const entities = [
      node("c3-a", { connections: [{ target: "c3-b" }] }),
      node("c3-b", { connections: [{ target: "c3-c" }] }),
      node("c3-c"),
      node("c2-a", { connections: [{ target: "c2-b" }] }),
      node("c2-b"),
      node("c6-1", {
        connections: [
          { target: "c6-2" },
          { target: "c6-3" },
          { target: "c6-4" },
          { target: "c6-5" },
          { target: "c6-6" },
        ],
      }),
      node("c6-2"),
      node("c6-3"),
      node("c6-4"),
      node("c6-5"),
      node("c6-6"),
      node("iso"),
    ];

    const largest = analyzeVaultGraph(entities, { componentSort: "largest" });
    expect(largest.disconnectedComponents).toMatchObject({
      componentCount: 4,
      isolatedNodeCount: 1,
      clusterCount: 3,
      largestComponentSize: 6,
      isConnected: false,
      componentSort: "largest",
      totalListed: 3,
    });
    expect(largest.disconnectedComponents?.items.map((c) => c.size)).toEqual([
      6, 3, 2,
    ]);
    expect(largest.disconnectedComponents?.items[0].sampleMembers).toHaveLength(
      5,
    );
    expect(largest.disconnectedComponents?.items[0].truncatedMembers).toBe(
      true,
    );
    expect(largest.disconnectedComponents?.items[1].truncatedMembers).toBe(
      false,
    );

    const smallest = analyzeVaultGraph(entities, { componentSort: "smallest" });
    expect(smallest.disconnectedComponents?.items.map((c) => c.size)).toEqual([
      2, 3, 6,
    ]);
  });

  it("identifies articulation points and strict multigraph bridges across topologies", () => {
    const star = analyzeVaultGraph([
      node("hub", {
        connections: [{ target: "s1" }, { target: "s2" }, { target: "s3" }],
      }),
      node("s1"),
      node("s2"),
      node("s3"),
    ]);
    expect(star.articulationPoints?.items.map((n) => n.id)).toEqual(["hub"]);
    expect(star.bridges?.total).toBe(3);

    const triangle = analyzeVaultGraph([
      node("t1", { connections: [{ target: "t2" }] }),
      node("t2", { connections: [{ target: "t3" }] }),
      node("t3", { connections: [{ target: "t1" }] }),
    ]);
    expect(triangle.bridges?.total).toBe(0);
    expect(triangle.articulationPoints?.total).toBe(0);

    const bowtie = analyzeVaultGraph([
      node("a1", { connections: [{ target: "a2" }, { target: "center" }] }),
      node("a2", { connections: [{ target: "center" }] }),
      node("center", { connections: [{ target: "b1" }, { target: "b2" }] }),
      node("b1", { connections: [{ target: "b2" }] }),
      node("b2"),
    ]);
    expect(bowtie.bridges?.total).toBe(0);
    expect(bowtie.articulationPoints?.items.map((n) => n.id)).toEqual([
      "center",
    ]);

    const barbell = analyzeVaultGraph([
      node("l1", { connections: [{ target: "l2" }, { target: "c1" }] }),
      node("l2", { connections: [{ target: "c1" }] }),
      node("c1", { connections: [{ target: "c2", type: "crosses" }] }),
      node("c2", { connections: [{ target: "r1" }, { target: "r2" }] }),
      node("r1", { connections: [{ target: "r2" }] }),
      node("r2"),
    ]);
    expect(barbell.bridges?.items).toEqual([
      {
        sourceId: "c1",
        sourceTitle: "Title c1",
        targetId: "c2",
        targetTitle: "Title c2",
        type: "crosses",
        kind: "connection",
      },
    ]);
    expect(barbell.articulationPoints?.items.map((n) => n.id).sort()).toEqual([
      "c1",
      "c2",
    ]);

    // Parallel edges & reciprocal edges must NOT be flagged as bridges
    const multigraph = analyzeVaultGraph([
      node("p1", {
        connections: [
          { target: "p2", type: "ally" },
          { target: "p2", type: "rival" },
          { target: "single-end", type: "only_link" },
        ],
      }),
      node("p2"),
      node("single-end"),
      node("r1", { connections: [{ target: "r2", type: "knows" }] }),
      node("r2", { connections: [{ target: "r1", type: "knows" }] }),
    ]);
    expect(multigraph.bridges?.total).toBe(1);
    expect(multigraph.bridges?.items[0]).toMatchObject({
      sourceId: "p1",
      targetId: "single-end",
      type: "only_link",
    });
    expect(multigraph.articulationPoints?.items.map((n) => n.id)).toEqual([
      "p1",
    ]);
    expect(multigraph.directedStats?.reciprocalPairCount).toBe(1);
  });

  it("computes hubs, underconnected, degreeDistribution, and relationshipDistribution accurately", () => {
    const leaves = Array.from({ length: 13 }, (_, i) => node(`leaf-${i}`));
    const entities: GraphAnalyzableEntity[] = [
      node("mega-hub", {
        title: "X".repeat(150),
        connections: leaves.map((l) => ({ target: l.id, type: "Ally " })),
      }),
      ...leaves,
      node("mid-a", {
        connections: [
          { target: "mid-b", type: "knows" },
          { target: "mid-b", type: "rivals", hidden: true },
        ],
      }),
      node("mid-b", { parent: "mega-hub" }),
      node("orphan"),
    ];

    const res = analyzeVaultGraph(entities, {
      includeContainment: true,
      underconnectedMaxDegree: 2,
      countMode: "edges",
    });

    expect(res.hubs?.items[0]).toMatchObject({
      id: "mega-hub",
      title: "X".repeat(MAX_GRAPH_NODE_TITLE_CHARS),
      degree: 14,
      inbound: 1,
      outbound: 13,
    });
    expect(res.underconnected?.maxDegree).toBe(2);
    expect(res.underconnected?.total).toBe(14);
    expect(res.underconnected?.items[0].degree).toBe(1);
    expect(
      res.underconnected?.items[res.underconnected.items.length - 1],
    ).toMatchObject({ id: "mid-a", degree: 2 });

    expect(res.degreeDistribution).toEqual({
      min: 0,
      max: 14,
      mean: 1.88,
      median: 1,
      p90: 3,
      zeroCount: 1,
      totalDegreeSum: 32,
      buckets: [
        { label: "0", min: 0, max: 0, count: 1 },
        { label: "1", min: 1, max: 1, count: 13 },
        { label: "2-3", min: 2, max: 3, count: 2 },
        { label: "4-6", min: 4, max: 6, count: 0 },
        { label: "7-12", min: 7, max: 12, count: 0 },
        { label: "13+", min: 13, max: null, count: 1 },
      ],
    });

    expect(res.relationshipDistribution).toEqual({
      totalTypes: 4,
      totalEdges: 16,
      hiddenEdgeCount: 1,
      containmentEdgeCount: 1,
      items: [
        { type: "ally", count: 13 },
        { type: "knows", count: 1 },
        { type: "parent", count: 1, containmentCount: 1 },
        { type: "rivals", count: 1, hiddenCount: 1 },
      ],
    });

    const neighborMode = analyzeVaultGraph(entities, {
      includeContainment: true,
      countMode: "neighbors",
    });
    expect(neighborMode.hubs?.items.find((n) => n.id === "mid-a")?.degree).toBe(
      1,
    );
  });

  it("computes directedStats sources, sinks, and reachability without an existence oracle", () => {
    const entities = [
      node("src", { connections: [{ target: "mid" }] }),
      node("mid", { connections: [{ target: "sink" }] }),
      node("sink"),
      node("other-a", { connections: [{ target: "other-b" }] }),
      node("other-b"),
      node("draft-secret", {
        status: "draft",
        connections: [{ target: "src" }],
      }),
    ];

    const fromMid = analyzeVaultGraph(entities, { reachabilityFrom: "mid" });
    expect(fromMid.directedStats).toMatchObject({
      directedEdgeCount: 3,
      sourceCount: 2,
      sinkCount: 2,
      reciprocalPairCount: 0,
      selfLoopEdgeCount: 0,
      selfLoopNodeCount: 0,
      selfLoopOnlyNodeCount: 0,
      reachability: {
        originId: "mid",
        existsInSnapshot: true,
        directedReachableCount: 2,
        undirectedReachableCount: 3,
        directedUnreachableCount: 3,
        maxDirectedDistance: 1,
        maxUndirectedDistance: 1,
      },
    });
    expect(fromMid.directedStats?.sources.map((s) => s.id)).toEqual([
      "other-a",
      "src",
    ]);
    expect(fromMid.directedStats?.sinks.map((s) => s.id)).toEqual([
      "other-b",
      "sink",
    ]);

    for (const missingId of ["does-not-exist", "draft-secret"]) {
      const res = analyzeVaultGraph(entities, { reachabilityFrom: missingId });
      expect(res.directedStats?.reachability).toEqual({
        originId: missingId,
        existsInSnapshot: false,
        directedReachableCount: 0,
        undirectedReachableCount: 0,
        directedUnreachableCount: 0,
        maxDirectedDistance: 0,
        maxUndirectedDistance: 0,
      });
    }
  });
});
