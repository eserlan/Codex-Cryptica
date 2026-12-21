/**
 * Shared projection from canvas/scenario graphs onto the skeleton graph model
 * (#6128), so reachability, lock-cycle and climax-route checks run through the
 * helpers in `adventure-skeleton-graph.ts`.
 */

import type { Skeleton, SkeletonLink } from "./adventure-skeleton";
import { reachableFrom } from "./adventure-skeleton-graph";

export interface DirectedLink {
  from: string;
  to: string;
}

export interface SkeletonProjectionInput {
  /** All node ids participating in progression. */
  nodeIds: readonly string[];
  /** Root entry node id (typically the `situation` node). */
  entryId: string | undefined;
  /** Optional climax/objective node id (defaults to `entryId`). */
  climaxId?: string;
  /** Directed progression edges. */
  links: readonly DirectedLink[];
  /** Map from a gated node id to the node ids that satisfy its gate (OR semantics). */
  requiresByNode?: ReadonlyMap<string, readonly string[]>;
  /** Additional node ids treated as gated even if `requiresByNode` is empty. */
  gatedNodeIds?: ReadonlySet<string>;
}

const keyIdFor = (nodeId: string) => `key:${nodeId}`;

/**
 * Project a directed progression graph onto a `Skeleton` so `reachWithKeys`,
 * `blockedGatedLinks` and `independentRoutesIntoClimax` can run unchanged.
 *
 * OR-semantics for `requiresByNode`: if target `T` requires any of `[K1, K2]`,
 * both clues carry the same id `key:T` and every incoming link to `T` is gated
 * by `key:T`, so reaching either key unlocks `T`.
 */
function buildProjectedLinks(
  links: readonly DirectedLink[],
  nodeSet: ReadonlySet<string>,
  requiresByNode: ReadonlyMap<string, readonly string[]> | undefined,
  gatedNodeIds: ReadonlySet<string> | undefined,
): SkeletonLink[] {
  const isGated = (id: string) =>
    Boolean(gatedNodeIds?.has(id)) ||
    (requiresByNode?.get(id)?.length ?? 0) > 0;
  return links
    .filter((l) => nodeSet.has(l.from) && nodeSet.has(l.to))
    .map((l) => ({
      from: l.from,
      to: l.to,
      ...(isGated(l.to) ? { gatedBy: keyIdFor(l.to) } : {}),
    }));
}

function buildProjectedClues(
  nodeSet: ReadonlySet<string>,
  requiresByNode: ReadonlyMap<string, readonly string[]> | undefined,
): Skeleton["clues"] {
  if (!requiresByNode) return [];
  const clues: Skeleton["clues"] = [];
  for (const [targetId, reqIds] of requiresByNode.entries()) {
    const id = keyIdFor(targetId);
    for (const reqId of reqIds) {
      if (nodeSet.has(reqId)) {
        clues.push({
          id,
          at: reqId,
          supports: "k1",
          foreshadowsMidpoint: false,
        });
      }
    }
  }
  return clues;
}

export function projectToSkeleton(input: SkeletonProjectionInput): Skeleton {
  const nodeSet = new Set(input.nodeIds);
  if (input.entryId) nodeSet.add(input.entryId);
  const ids = [...nodeSet];
  const entryId = input.entryId ?? ids[0] ?? "entry";
  const climaxId = input.climaxId ?? entryId;

  const nodes: Skeleton["nodes"] = ids.map((id) => ({
    id,
    kind: "location",
    role: id === entryId ? "entry" : "waypoint",
    act: 1,
    purpose: id,
  }));

  return {
    shape: "loop",
    clock: { unit: "days", length: 1 },
    nodes,
    links: buildProjectedLinks(
      input.links,
      nodeSet,
      input.requiresByNode,
      input.gatedNodeIds,
    ),
    clues: buildProjectedClues(nodeSet, input.requiresByNode),
    conclusions: [{ id: "k1", statement: "projection" }],
    midpoint: { trigger: { kind: "action", ref: "projection" } },
    climax: { at: climaxId, objectiveNeeds: "projection" },
  };
}

/** Whether a node's required key gate is blocked on a projected skeleton. */
export function isGateBlocked(
  nodeId: string,
  entryId: string | undefined,
  keys: ReadonlySet<string>,
  blockedTargets: ReadonlySet<string>,
): boolean {
  return (
    !entryId ||
    nodeId === entryId ||
    blockedTargets.has(nodeId) ||
    !keys.has(keyIdFor(nodeId))
  );
}

/** Build a directed adjacency map over progression links, optionally omitting a node. */
export function buildProgressionAdjacency(
  nodeIds: readonly string[],
  links: readonly DirectedLink[],
  skipNodeId?: string,
): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const id of nodeIds) {
    if (id !== skipNodeId) adj.set(id, new Set());
  }
  for (const l of links) {
    if (l.from === skipNodeId || l.to === skipNodeId) continue;
    adj.get(l.from)?.add(l.to);
  }
  return adj;
}

/** Reachable node ids from `startId`, optionally skipping `skipNodeId`. */
export function reachSkippingNode(
  nodeIds: readonly string[],
  links: readonly DirectedLink[],
  startId: string | undefined,
  skipNodeId?: string,
): Set<string> {
  if (!startId || startId === skipNodeId) return new Set();
  return reachableFrom(
    buildProgressionAdjacency(nodeIds, links, skipNodeId),
    startId,
  );
}
