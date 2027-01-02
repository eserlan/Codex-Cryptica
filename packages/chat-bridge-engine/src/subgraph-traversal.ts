import type {
  ConnectionDirection,
  ConnectionSummary,
  VaultConnectionIndex,
  VaultGraphEdge,
} from "schema";
import { compareByTitleAndId } from "./search";
import type { GetSubgraphRequest } from "./subgraph-parser";
import type { VaultNoteSummary } from "./types";

export const MAX_SUBGRAPH_TRAVERSAL_NODES = 1_000;
export const MAX_SUBGRAPH_TRAVERSAL_EDGES = 5_000;

export type SubgraphEdgeKind = "containment" | "relationship";

export type SubgraphTruncationReason =
  | "maxDepth"
  | "maxNodes"
  | "maxEdges"
  | "maxBytes"
  | "traversalNodeCap"
  | "traversalEdgeCap";

export interface SubgraphEdge {
  sourceId: string;
  targetId: string;
  type: string;
  kind: SubgraphEdgeKind;
  hiddenFromPlayers?: true;
}

export interface SubgraphBoundaryRef {
  id: string;
  depth: number;
  reason: "maxDepth" | "traversalNodeCap";
  edgeKind: SubgraphEdgeKind;
  direction: "outgoing" | "incoming";
}

export interface SubgraphTraversedNode {
  summary: VaultNoteSummary;
  depth: number;
  connectionCount: ConnectionSummary;
}

export interface SubgraphTraversalResult {
  nodes: SubgraphTraversedNode[];
  edges: SubgraphEdge[];
  boundary: SubgraphBoundaryRef[];
  unresolvedRoots: string[];
  truncationReasons: SubgraphTruncationReason[];
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toSubgraphEdgeKind(kind: VaultGraphEdge["kind"]): SubgraphEdgeKind {
  return kind === "containment" ? "containment" : "relationship";
}

function normalizeEdgeType(type: string): string {
  const trimmed = type.trim().toLowerCase();
  return trimmed || "neutral";
}

function edgeMatchesRequest(
  edge: VaultGraphEdge,
  req: Pick<GetSubgraphRequest, "includeContainment" | "includeRelationships">,
  allowedTypes: ReadonlySet<string> | null,
): boolean {
  if (edge.kind === "containment" && !req.includeContainment) return false;
  if (edge.kind !== "containment" && !req.includeRelationships) return false;
  if (allowedTypes && !allowedTypes.has(normalizeEdgeType(edge.type))) {
    return false;
  }
  return true;
}

function edgeKey(edge: SubgraphEdge): string {
  return `${edge.kind}\0${edge.sourceId}\0${edge.targetId}\0${edge.type}`;
}

function compareSubgraphEdges(a: SubgraphEdge, b: SubgraphEdge): number {
  return (
    compareCodeUnits(a.sourceId, b.sourceId) ||
    compareCodeUnits(a.targetId, b.targetId) ||
    compareCodeUnits(a.kind, b.kind) ||
    compareCodeUnits(a.type, b.type)
  );
}

function compareBoundaryRefs(
  a: SubgraphBoundaryRef,
  b: SubgraphBoundaryRef,
): number {
  return (
    a.depth - b.depth ||
    compareCodeUnits(a.id, b.id) ||
    compareCodeUnits(a.edgeKind, b.edgeKind) ||
    compareCodeUnits(a.direction, b.direction)
  );
}

function edgeCountForSummary(
  id: string,
  index: VaultConnectionIndex,
): ConnectionSummary {
  const inbound = index.inboundByEntity[id]?.length ?? 0;
  const outbound = index.outboundByEntity[id]?.length ?? 0;
  return { inbound, outbound, total: inbound + outbound };
}

function collectIncidentEdges(
  nodeId: string,
  index: VaultConnectionIndex,
  direction: ConnectionDirection,
): Array<{
  edge: VaultGraphEdge;
  neighborId: string;
  dir: "outgoing" | "incoming";
}> {
  const out: Array<{
    edge: VaultGraphEdge;
    neighborId: string;
    dir: "outgoing" | "incoming";
  }> = [];
  if (direction === "outgoing" || direction === "both") {
    const outgoing = index.outboundByEntity[nodeId] ?? [];
    for (const edge of outgoing) {
      out.push({ edge, neighborId: edge.targetId, dir: "outgoing" });
    }
  }
  if (direction === "incoming" || direction === "both") {
    const incoming = index.inboundByEntity[nodeId] ?? [];
    for (const edge of incoming) {
      out.push({ edge, neighborId: edge.sourceId, dir: "incoming" });
    }
  }
  return out;
}

function toSubgraphEdge(
  edge: VaultGraphEdge,
  entityById: ReadonlyMap<string, VaultNoteSummary>,
): SubgraphEdge {
  const sourceHidden = entityById.get(edge.sourceId)?.hidden === true;
  const targetHidden = entityById.get(edge.targetId)?.hidden === true;
  const hidden = edge.hidden || sourceHidden || targetHidden;
  return {
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    type: normalizeEdgeType(edge.type),
    kind: toSubgraphEdgeKind(edge.kind),
    ...(hidden ? { hiddenFromPlayers: true as const } : {}),
  };
}

/**
 * Deterministic, prototype-safe bounded BFS over a projected
 * `VaultConnectionIndex`. Caller must construct `index` with
 * `ignoreDanglingTargets: true` and the active visibility/draft projection.
 */
export function traverseSubgraph(
  index: VaultConnectionIndex,
  summaries: readonly VaultNoteSummary[],
  req: Pick<
    GetSubgraphRequest,
    | "roots"
    | "direction"
    | "connectionTypes"
    | "includeContainment"
    | "includeRelationships"
    | "maxDepth"
  >,
): SubgraphTraversalResult {
  const entityById = new Map<string, VaultNoteSummary>();
  for (const entity of summaries) {
    if (index.entityIds.has(entity.id)) {
      entityById.set(entity.id, entity);
    }
  }

  const allowedTypes = req.connectionTypes
    ? new Set(req.connectionTypes.map((t) => normalizeEdgeType(t)))
    : null;

  const depths = new Map<string, number>();
  const unresolvedRoots: string[] = [];
  const reasons = new Set<SubgraphTruncationReason>();
  const queue: string[] = [];

  for (const rootId of req.roots) {
    if (!entityById.has(rootId)) {
      unresolvedRoots.push(rootId);
      continue;
    }
    if (!depths.has(rootId)) {
      if (depths.size >= MAX_SUBGRAPH_TRAVERSAL_NODES) {
        reasons.add("traversalNodeCap");
        continue;
      }
      depths.set(rootId, 0);
      queue.push(rootId);
    }
  }

  const boundaryByKey = new Map<string, SubgraphBoundaryRef>();
  const recordBoundary = (
    id: string,
    depth: number,
    reason: SubgraphBoundaryRef["reason"],
    edgeKind: SubgraphEdgeKind,
    dir: "outgoing" | "incoming",
  ) => {
    const key = `${id}\0${edgeKind}\0${dir}`;
    if (!boundaryByKey.has(key)) {
      boundaryByKey.set(key, { id, depth, reason, edgeKind, direction: dir });
    }
    reasons.add(reason);
  };

  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head++];
    const currentDepth = depths.get(currentId)!;
    const incident = collectIncidentEdges(currentId, index, req.direction);
    for (const { edge, neighborId, dir } of incident) {
      if (!edgeMatchesRequest(edge, req, allowedTypes)) continue;
      if (!entityById.has(neighborId) || depths.has(neighborId)) continue;
      if (currentDepth >= req.maxDepth) {
        recordBoundary(
          neighborId,
          currentDepth + 1,
          "maxDepth",
          toSubgraphEdgeKind(edge.kind),
          dir,
        );
        continue;
      }
      if (depths.size >= MAX_SUBGRAPH_TRAVERSAL_NODES) {
        recordBoundary(
          neighborId,
          currentDepth + 1,
          "traversalNodeCap",
          toSubgraphEdgeKind(edge.kind),
          dir,
        );
        continue;
      }
      depths.set(neighborId, currentDepth + 1);
      queue.push(neighborId);
    }
  }

  const nodes: SubgraphTraversedNode[] = [];
  for (const [id, depth] of depths) {
    const summary = entityById.get(id)!;
    nodes.push({
      summary,
      depth,
      connectionCount: edgeCountForSummary(id, index),
    });
  }
  nodes.sort(
    (a, b) => a.depth - b.depth || compareByTitleAndId(a.summary, b.summary),
  );

  const edgeByKey = new Map<string, SubgraphEdge>();
  for (const node of nodes) {
    const outgoing = index.outboundByEntity[node.summary.id] ?? [];
    for (const edge of outgoing) {
      if (!depths.has(edge.targetId)) continue;
      if (!edgeMatchesRequest(edge, req, allowedTypes)) continue;
      const mapped = toSubgraphEdge(edge, entityById);
      const key = edgeKey(mapped);
      if (edgeByKey.has(key)) continue;
      if (edgeByKey.size >= MAX_SUBGRAPH_TRAVERSAL_EDGES) {
        reasons.add("traversalEdgeCap");
        break;
      }
      edgeByKey.set(key, mapped);
    }
  }

  const edges = [...edgeByKey.values()].sort(compareSubgraphEdges);
  const boundary = [...boundaryByKey.values()].sort(compareBoundaryRefs);

  return {
    nodes,
    edges,
    boundary,
    unresolvedRoots,
    truncationReasons: [...reasons].sort(compareCodeUnits),
  };
}

/**
 * Computes a deterministic 16-hex SHA-256 prefix over projected node metadata
 * and edges so clients can detect graph drift across paginated `get_subgraph`
 * calls without triggering spurious `invalid_cursor` errors on prose edits.
 */
export async function computeSubgraphSnapshotFingerprint(
  index: VaultConnectionIndex,
  summaries: readonly VaultNoteSummary[],
): Promise<string> {
  const nodeLines = summaries
    .filter((e) => index.entityIds.has(e.id))
    .map(
      (e) =>
        `${e.id}\0${e.type ?? ""}\0${e.hidden ? 1 : 0}\0${e.status ?? ""}\0${e.parent ?? ""}`,
    )
    .sort(compareCodeUnits);
  const edgeLines = index.edges
    .map(
      (e) =>
        `${e.sourceId}\0${e.targetId}\0${normalizeEdgeType(e.type)}\0${e.kind}\0${e.hidden ? 1 : 0}`,
    )
    .sort(compareCodeUnits);
  const input = `cc-subgraph-snap:\n${nodeLines.join("\n")}\n--\n${edgeLines.join("\n")}`;
  const bytes = new TextEncoder().encode(input);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest.subarray(0, 8), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
