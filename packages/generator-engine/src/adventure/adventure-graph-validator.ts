/**
 * Adventure Canvas Graph Validator Engine (Phase 1 Graph-Theoretic Checks).
 *
 * Computes contextual, non-blocking validation warnings for the Adventure
 * Canvas Spatial Graph Builder (#1881):
 * - Orphan nodes & unlinked clues
 * - BFS unreachable outcomes from `situation`
 * - Key-behind-lock cycles on `requires` edges
 * - Cut-vertex location bottlenecks
 */

import type {
  AdventureCanvasDocument,
  AdventureEdge,
  AdventureEdgeType,
  AdventureGraphValidationWarning,
  AdventureNode,
} from "./adventure-graph-types";

const PROGRESSION_EDGES = new Set<AdventureEdgeType | undefined>([
  undefined,
  "leads_to",
  "holds_clue",
  "resolves_to",
]);

function bfsReachable(
  startId: string,
  edges: readonly AdventureEdge[],
  skipNodeId?: string,
): Set<string> {
  const visited = new Set<string>();
  if (startId === skipNodeId) return visited;
  visited.add(startId);
  const queue = [startId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const edge of edges) {
      if (
        edge.source === cur &&
        PROGRESSION_EDGES.has(edge.type) &&
        edge.target !== skipNodeId &&
        !visited.has(edge.target)
      ) {
        visited.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return visited;
}

function checkSingleNodeWarnings(
  node: AdventureNode,
  inCount: number,
  outCount: number,
  reachableFromSit: Set<string> | null,
): AdventureGraphValidationWarning[] {
  const out: AdventureGraphValidationWarning[] = [];
  if (inCount === 0 && outCount === 0) {
    out.push({
      id: `warn-orphan-${node.id}`,
      nodeId: node.id,
      severity: "warning",
      message: `Orphan Node: '${node.data.title}' has no connected edges in the scenario graph.`,
    });
  }
  const unreachable =
    inCount === 0 ||
    (reachableFromSit !== null && !reachableFromSit.has(node.id));
  if (node.type === "outcome" && unreachable) {
    out.push({
      id: `warn-unreachable-outcome-${node.id}`,
      nodeId: node.id,
      severity: "warning",
      message: `Unreachable Outcome: '${node.data.title}' has no reachable path from the starting situation.`,
    });
  }
  if (node.type === "clue" && inCount === 0 && outCount === 0) {
    out.push({
      id: `warn-unlinked-clue-${node.id}`,
      nodeId: node.id,
      severity: "info",
      message: `Unlinked Clue: '${node.data.title}' is not connected to a location or NPC.`,
    });
  }
  return out;
}

function collectNodeWarnings(
  nodes: readonly AdventureNode[],
  incomingEdges: Map<string, string[]>,
  outgoingEdges: Map<string, string[]>,
  reachableFromSit: Set<string> | null,
): AdventureGraphValidationWarning[] {
  return nodes.flatMap((node) =>
    checkSingleNodeWarnings(
      node,
      (incomingEdges.get(node.id) ?? []).length,
      (outgoingEdges.get(node.id) ?? []).length,
      reachableFromSit,
    ),
  );
}

function collectKeyBehindLockWarnings(
  situationId: string | undefined,
  edges: readonly AdventureEdge[],
  nodeById: Map<string, AdventureNode>,
): AdventureGraphValidationWarning[] {
  if (!situationId) return [];
  const warnings: AdventureGraphValidationWarning[] = [];
  const requiresBySource = new Map<string, AdventureEdge[]>();
  for (const edge of edges) {
    if (edge.type !== "requires") continue;
    const list = requiresBySource.get(edge.source) ?? [];
    list.push(edge);
    requiresBySource.set(edge.source, list);
  }
  for (const [sourceId, reqEdges] of requiresBySource.entries()) {
    const lockedNode = nodeById.get(sourceId);
    if (!lockedNode) continue;
    const reachableWithoutLock = bfsReachable(
      situationId,
      edges,
      lockedNode.id,
    );
    const hasReachableKey = reqEdges.some(
      (e) => nodeById.has(e.target) && reachableWithoutLock.has(e.target),
    );
    if (hasReachableKey) continue;
    for (const edge of reqEdges) {
      const keyNode = nodeById.get(edge.target);
      if (!keyNode) continue;
      warnings.push({
        id: `warn-key-behind-lock-${edge.id}`,
        nodeId: lockedNode.id,
        edgeId: edge.id,
        severity: "warning",
        message: `Key-Behind-Lock Softlock: '${lockedNode.data.title}' requires '${keyNode.data.title}', which cannot be reached without entering '${lockedNode.data.title}'.`,
      });
    }
  }
  return warnings;
}

function collectBottleneckWarnings(
  nodes: readonly AdventureNode[],
  edges: readonly AdventureEdge[],
  situationId: string | undefined,
  reachableFromSit: Set<string> | null,
): AdventureGraphValidationWarning[] {
  if (!situationId || !reachableFromSit) return [];
  const locationNodes = nodes.filter((n) => n.type === "location");
  const reachableOutcomeIds = nodes
    .filter((n) => n.type === "outcome" && reachableFromSit.has(n.id))
    .map((n) => n.id);
  if (locationNodes.length === 0 || reachableOutcomeIds.length === 0) return [];
  const warnings: AdventureGraphValidationWarning[] = [];
  for (const loc of locationNodes) {
    const reachableWithoutLoc = bfsReachable(situationId, edges, loc.id);
    if (reachableOutcomeIds.some((oId) => reachableWithoutLoc.has(oId))) {
      continue;
    }
    warnings.push({
      id: `warn-bottleneck-${loc.id}`,
      nodeId: loc.id,
      severity: "info",
      message:
        locationNodes.length === 1
          ? `Single Bottleneck: '${loc.data.title}' is the only location connecting the situation to outcomes. Consider adding an alternate route.`
          : `Cut-Vertex Bottleneck: '${loc.data.title}' is a single point of failure separating the situation from all outcomes. Consider adding an alternate route.`,
    });
  }
  return warnings;
}

/**
 * Validate an AdventureCanvasDocument and return non-blocking graph warnings.
 */
export function validateAdventureGraph(
  document: AdventureCanvasDocument,
): AdventureGraphValidationWarning[] {
  const { nodes, edges } = document;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const incomingEdges = new Map<string, string[]>();
  const outgoingEdges = new Map<string, string[]>();

  for (const edge of edges) {
    if (!incomingEdges.has(edge.target)) incomingEdges.set(edge.target, []);
    incomingEdges.get(edge.target)!.push(edge.source);
    if (!outgoingEdges.has(edge.source)) outgoingEdges.set(edge.source, []);
    outgoingEdges.get(edge.source)!.push(edge.target);
  }

  const situationNode = nodes.find((n) => n.type === "situation");
  const reachableFromSit = situationNode
    ? bfsReachable(situationNode.id, edges)
    : null;

  const horizonCount = nodes.filter(
    (n) => n.data.detailState === "horizon",
  ).length;
  const horizonInfo: AdventureGraphValidationWarning[] =
    horizonCount > 0
      ? [
          {
            id: "info-horizon-unexpanded",
            severity: "info",
            message: `${horizonCount} Horizon node${horizonCount === 1 ? "" : "s"} still await prep expansion before reaching those scenes.`,
          },
        ]
      : [];

  return [
    ...collectNodeWarnings(
      nodes,
      incomingEdges,
      outgoingEdges,
      reachableFromSit,
    ),
    ...collectKeyBehindLockWarnings(situationNode?.id, edges, nodeById),
    ...collectBottleneckWarnings(
      nodes,
      edges,
      situationNode?.id,
      reachableFromSit,
    ),
    ...horizonInfo,
  ];
}
