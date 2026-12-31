import type { VaultGraphEdge } from "./vault-audit-types";
import type { GraphReachabilitySummary } from "./vault-graph-analysis-types";

export interface IndexedGraphTopology {
  n: number;
  ids: string[];
  idToIdx: Map<string, number>;
  adj: number[][];
  outAdj: number[][] | null;
  edgeMult: Map<number, number>;
  singleEdgeByPair: Map<number, VaultGraphEdge>;
  reciprocalPairCount: number;
  selfLoopEdgeCount: number;
  selfLoopNodeCount: number;
  selfLoopOnlyNodeCount: number;
}

export interface WeakComponentsResult {
  componentOf: Int32Array;
  componentMembers: number[][];
  componentEdgeCounts: number[];
}

export interface TarjanResult {
  articulationIndices: number[];
  bridgeEdges: VaultGraphEdge[];
}

export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function pairKey(u: number, v: number, n: number): number {
  return u < v ? u * n + v : v * n + u;
}

function buildIdIndex(entityIds: ReadonlySet<string>): {
  ids: string[];
  idToIdx: Map<string, number>;
} {
  const ids = [...entityIds].sort(compareCodeUnits);
  const idToIdx = new Map<string, number>();
  for (let i = 0; i < ids.length; i++) {
    idToIdx.set(ids[i], i);
  }
  return { ids, idToIdx };
}

function recordUndirectedEdge(
  u: number,
  v: number,
  n: number,
  edge: VaultGraphEdge,
  adj: number[][],
  edgeMult: Map<number, number>,
  singleEdgeByPair: Map<number, VaultGraphEdge>,
  dirMask: Map<number, number>,
): void {
  const a = u < v ? u : v;
  const b = u < v ? v : u;
  const key = a * n + b;
  const prev = edgeMult.get(key) ?? 0;
  edgeMult.set(key, prev + 1);
  if (prev === 0) {
    adj[a].push(b);
    adj[b].push(a);
    singleEdgeByPair.set(key, edge);
  } else if (prev === 1) {
    singleEdgeByPair.delete(key);
  }
  const bit = u < v ? 1 : 2;
  dirMask.set(key, (dirMask.get(key) ?? 0) | bit);
}

function countReciprocalPairs(dirMask: ReadonlyMap<number, number>): number {
  let count = 0;
  for (const mask of dirMask.values()) {
    if (mask === 3) count++;
  }
  return count;
}

function countSelfLoopNodes(
  n: number,
  hasSelfLoop: Uint8Array,
  hasNonSelfLoop: Uint8Array,
): { selfLoopNodeCount: number; selfLoopOnlyNodeCount: number } {
  let selfLoopNodeCount = 0;
  let selfLoopOnlyNodeCount = 0;
  for (let u = 0; u < n; u++) {
    if (hasSelfLoop[u] !== 1) continue;
    selfLoopNodeCount++;
    if (hasNonSelfLoop[u] === 0) selfLoopOnlyNodeCount++;
  }
  return { selfLoopNodeCount, selfLoopOnlyNodeCount };
}

/**
 * Builds a prototype-safe integer-indexed graph representation over `0..n-1`
 * from projected entity IDs and edges (`ignoreDanglingTargets: true`).
 */
export function buildIndexedGraphTopology(
  entityIds: ReadonlySet<string>,
  edges: readonly VaultGraphEdge[],
  includeDirectedOutAdj: boolean,
): IndexedGraphTopology {
  const { ids, idToIdx } = buildIdIndex(entityIds);
  const n = ids.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  const outAdj: number[][] | null = includeDirectedOutAdj
    ? Array.from({ length: n }, () => [])
    : null;
  const edgeMult = new Map<number, number>();
  const singleEdgeByPair = new Map<number, VaultGraphEdge>();
  const dirMask = new Map<number, number>();
  const hasSelfLoop = new Uint8Array(n);
  const hasNonSelfLoop = new Uint8Array(n);
  let selfLoopEdgeCount = 0;

  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    const u = idToIdx.get(edge.sourceId);
    const v = idToIdx.get(edge.targetId);
    if (u === undefined || v === undefined) continue;
    if (u === v) {
      selfLoopEdgeCount++;
      hasSelfLoop[u] = 1;
      continue;
    }
    hasNonSelfLoop[u] = 1;
    hasNonSelfLoop[v] = 1;
    if (outAdj) outAdj[u].push(v);
    recordUndirectedEdge(
      u,
      v,
      n,
      edge,
      adj,
      edgeMult,
      singleEdgeByPair,
      dirMask,
    );
  }

  return {
    n,
    ids,
    idToIdx,
    adj,
    outAdj,
    edgeMult,
    singleEdgeByPair,
    reciprocalPairCount: countReciprocalPairs(dirMask),
    selfLoopEdgeCount,
    ...countSelfLoopNodes(n, hasSelfLoop, hasNonSelfLoop),
  };
}

function bfsSingleComponent(
  start: number,
  compId: number,
  adj: readonly (readonly number[])[],
  componentOf: Int32Array,
  queue: Int32Array,
): number[] {
  const members: number[] = [];
  let head = 0;
  let tail = 0;
  componentOf[start] = compId;
  queue[tail++] = start;

  while (head < tail) {
    const u = queue[head++];
    members.push(u);
    const neighbors = adj[u];
    for (let i = 0; i < neighbors.length; i++) {
      const v = neighbors[i];
      if (componentOf[v] !== -1) continue;
      componentOf[v] = compId;
      queue[tail++] = v;
    }
  }
  return members;
}

function countEdgesPerComponent(
  componentCount: number,
  componentOf: Int32Array,
  edges: readonly VaultGraphEdge[],
  idToIdx: ReadonlyMap<string, number>,
): number[] {
  const counts = new Array<number>(componentCount).fill(0);
  for (let i = 0; i < edges.length; i++) {
    const u = idToIdx.get(edges[i].sourceId);
    if (u === undefined) continue;
    const compId = componentOf[u];
    if (compId >= 0) counts[compId]++;
  }
  return counts;
}

/** Iterative BFS for weakly connected components and per-component edge counts. */
export function computeWeakComponents(
  n: number,
  adj: readonly (readonly number[])[],
  edges: readonly VaultGraphEdge[],
  idToIdx: ReadonlyMap<string, number>,
): WeakComponentsResult {
  const componentOf = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  const componentMembers: number[][] = [];

  for (let start = 0; start < n; start++) {
    if (componentOf[start] !== -1) continue;
    componentMembers.push(
      bfsSingleComponent(
        start,
        componentMembers.length,
        adj,
        componentOf,
        queue,
      ),
    );
  }

  return {
    componentOf,
    componentMembers,
    componentEdgeCounts: countEdgesPerComponent(
      componentMembers.length,
      componentOf,
      edges,
      idToIdx,
    ),
  };
}

interface TarjanContext {
  n: number;
  adj: readonly (readonly number[])[];
  edgeMult: ReadonlyMap<number, number>;
  singleEdgeByPair: ReadonlyMap<number, VaultGraphEdge>;
  disc: Int32Array;
  low: Int32Array;
  parentOf: Int32Array;
  rootChildren: Int32Array;
  isAp: Uint8Array;
  stackU: Int32Array;
  stackI: Int32Array;
  time: number;
  bridgeEdges: VaultGraphEdge[];
}

function backtrackTarjanVertex(ctx: TarjanContext, u: number): void {
  const p = ctx.parentOf[u];
  if (p === -1) {
    if (ctx.rootChildren[u] > 1) ctx.isAp[u] = 1;
    return;
  }
  if (ctx.low[u] < ctx.low[p]) {
    ctx.low[p] = ctx.low[u];
  }
  if (ctx.parentOf[p] !== -1 && ctx.low[u] >= ctx.disc[p]) {
    ctx.isAp[p] = 1;
  }
  if (ctx.low[u] > ctx.disc[p]) {
    const key = pairKey(p, u, ctx.n);
    if (ctx.edgeMult.get(key) === 1) {
      const edge = ctx.singleEdgeByPair.get(key);
      if (edge) ctx.bridgeEdges.push(edge);
    }
  }
}

function runTarjanFromRoot(ctx: TarjanContext, start: number): void {
  let sp = 0;
  ctx.stackU[sp] = start;
  ctx.stackI[sp] = 0;
  ctx.disc[start] = ctx.time;
  ctx.low[start] = ctx.time;
  ctx.time++;
  sp++;

  while (sp > 0) {
    const top = sp - 1;
    const u = ctx.stackU[top];
    const neighbors = ctx.adj[u];
    const idx = ctx.stackI[top];

    if (idx < neighbors.length) {
      ctx.stackI[top] = idx + 1;
      const v = neighbors[idx];
      if (ctx.disc[v] === -1) {
        ctx.parentOf[v] = u;
        if (u === start) ctx.rootChildren[u]++;
        ctx.disc[v] = ctx.time;
        ctx.low[v] = ctx.time;
        ctx.time++;
        ctx.stackU[sp] = v;
        ctx.stackI[sp] = 0;
        sp++;
      } else if (v !== ctx.parentOf[u] && ctx.disc[v] < ctx.low[u]) {
        ctx.low[u] = ctx.disc[v];
      }
    } else {
      sp--;
      backtrackTarjanVertex(ctx, u);
    }
  }
}

/** Iterative Tarjan DFS (zero recursion) for articulation points and strict multigraph bridges. */
export function computeTarjanBridgesAndAps(
  n: number,
  adj: readonly (readonly number[])[],
  edgeMult: ReadonlyMap<number, number>,
  singleEdgeByPair: ReadonlyMap<number, VaultGraphEdge>,
): TarjanResult {
  const ctx: TarjanContext = {
    n,
    adj,
    edgeMult,
    singleEdgeByPair,
    disc: new Int32Array(n).fill(-1),
    low: new Int32Array(n),
    parentOf: new Int32Array(n).fill(-1),
    rootChildren: new Int32Array(n),
    isAp: new Uint8Array(n),
    stackU: new Int32Array(n),
    stackI: new Int32Array(n),
    time: 0,
    bridgeEdges: [],
  };

  for (let start = 0; start < n; start++) {
    if (ctx.disc[start] === -1) {
      runTarjanFromRoot(ctx, start);
    }
  }

  const articulationIndices: number[] = [];
  for (let u = 0; u < n; u++) {
    if (ctx.isAp[u] === 1) articulationIndices.push(u);
  }
  return { articulationIndices, bridgeEdges: ctx.bridgeEdges };
}

function bfsReachableFromOrigin(
  n: number,
  originIdx: number,
  graphAdj: readonly (readonly number[])[],
): { reachableCount: number; maxDistance: number } {
  const dist = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  dist[originIdx] = 0;
  queue[tail++] = originIdx;
  let reachableCount = 1;
  let maxDistance = 0;

  while (head < tail) {
    const u = queue[head++];
    const nextDist = dist[u] + 1;
    const neighbors = graphAdj[u];
    for (let i = 0; i < neighbors.length; i++) {
      const v = neighbors[i];
      if (dist[v] !== -1) continue;
      dist[v] = nextDist;
      queue[tail++] = v;
      reachableCount++;
      if (nextDist > maxDistance) maxDistance = nextDist;
    }
  }

  return { reachableCount, maxDistance };
}

/** Computes directed and undirected BFS reachability from an optional origin entity. */
export function computeReachabilitySummary(
  originId: string,
  topology: IndexedGraphTopology,
): GraphReachabilitySummary {
  const originIdx = topology.idToIdx.get(originId);
  if (originIdx === undefined || !topology.outAdj) {
    return {
      originId,
      existsInSnapshot: false,
      directedReachableCount: 0,
      undirectedReachableCount: 0,
      directedUnreachableCount: 0,
      maxDirectedDistance: 0,
      maxUndirectedDistance: 0,
    };
  }

  const directed = bfsReachableFromOrigin(
    topology.n,
    originIdx,
    topology.outAdj,
  );
  const undirected = bfsReachableFromOrigin(
    topology.n,
    originIdx,
    topology.adj,
  );
  return {
    originId,
    existsInSnapshot: true,
    directedReachableCount: directed.reachableCount,
    undirectedReachableCount: undirected.reachableCount,
    directedUnreachableCount: topology.n - directed.reachableCount,
    maxDirectedDistance: directed.maxDistance,
    maxUndirectedDistance: undirected.maxDistance,
  };
}
