/**
 * Player-Visible Graph Projection & Label Sanitation for
 * Adventure Canvas Node Hydration (#6026).
 */

import type {
  AdventureEdgeType,
  AdventureHydrationKind,
  AdventureNode,
  AdventureNodeType,
} from "./adventure-graph-types";
import type { AdventureHydrationNeighborContext } from "./adventure-node-hydration-types";

const RESERVED_VISIBILITY_LABELS = new Set(
  "hidden revealed visible gm-only gm_only private secret draft report".split(
    " ",
  ),
);

/** Hydration kinds each Adventure node type may legitimately materialize as. */
const ALLOWED_HYDRATION_KINDS_BY_NODE_TYPE: Readonly<
  Record<AdventureNodeType, ReadonlySet<AdventureHydrationKind>>
> = {
  situation: new Set(["note"]),
  outcome: new Set(["note"]),
  location: new Set(["location"]),
  npc: new Set(["character", "faction"]),
  threat: new Set(["villain", "creature"]),
  clue: new Set(["item", "note"]),
};

/**
 * Whether a hydration kind is compatible with a node type. Incompatible pairs
 * (e.g. a clue hydrated as a character) are ignored so secrecy defaults hold.
 */
export function isHydrationKindAllowedForNodeType(
  nodeType: AdventureNodeType,
  kind: AdventureHydrationKind | undefined,
): kind is AdventureHydrationKind {
  return (
    kind !== undefined &&
    ALLOWED_HYDRATION_KINDS_BY_NODE_TYPE[nodeType].has(kind)
  );
}

const HIDDEN_HYDRATION_KINDS: ReadonlySet<AdventureHydrationKind> = new Set([
  "villain",
  "creature",
  "item",
  "note",
]);

/**
 * Resolves whether an Adventure edge type itself is confidential (`requires` or `holds_clue`).
 */
export function isConfidentialAdventureEdge(
  relation: AdventureEdgeType,
): boolean {
  return relation === "requires" || relation === "holds_clue";
}

/**
 * Default player visibility for an Adventure node type (and optional kind override).
 */
export function resolveAdventureNodeDefaultVisibility(
  nodeType: AdventureNodeType,
  hydrationKindOverride?: AdventureHydrationKind,
): "visible" | "hidden" {
  if (nodeType === "situation") return "visible";
  if (nodeType === "outcome") return "hidden";
  if (isHydrationKindAllowedForNodeType(nodeType, hydrationKindOverride)) {
    return HIDDEN_HYDRATION_KINDS.has(hydrationKindOverride)
      ? "hidden"
      : "visible";
  }
  return nodeType === "clue" || nodeType === "threat" ? "hidden" : "visible";
}

/**
 * Resolves a node's effective visibility (`horizon` sketches are treated as hidden).
 */
export function resolveAdventureNodeEffectiveVisibility(
  node: Pick<AdventureNode, "type"> & {
    data: Pick<
      AdventureNode["data"],
      "hydratedVisibility" | "detailState" | "hydrationKindOverride"
    >;
  },
): "visible" | "hidden" {
  if (node.data.detailState === "horizon") return "hidden";
  return (
    node.data.hydratedVisibility ??
    resolveAdventureNodeDefaultVisibility(
      node.type,
      node.data.hydrationKindOverride,
    )
  );
}

/**
 * Determines whether an incident neighbour is safe to expose in player-facing context.
 * Confidential edges, `horizon` sketches, explicit `hidden` visibility, and
 * default-hidden node types are excluded unconditionally; `playerVisible: false`
 * may further restrict visibility, never promote an excluded neighbour.
 */
export function isNeighborPlayerVisible(
  neighbor: Pick<
    AdventureHydrationNeighborContext,
    "type" | "relation" | "detailState" | "visibility" | "playerVisible"
  >,
): boolean {
  if (isConfidentialAdventureEdge(neighbor.relation)) return false;
  if (neighbor.detailState === "horizon") return false;
  const visibility =
    neighbor.visibility ?? resolveAdventureNodeDefaultVisibility(neighbor.type);
  if (visibility !== "visible") return false;
  return neighbor.playerVisible !== false;
}

/**
 * Shared player-visible graph projection splitting incident neighbours into public vs. hidden sets.
 */
export function partitionAdventureNeighborsByPlayerVisibility(
  neighbors: readonly AdventureHydrationNeighborContext[],
): {
  publicNeighbors: AdventureHydrationNeighborContext[];
  hiddenNeighbors: AdventureHydrationNeighborContext[];
} {
  const publicNeighbors: AdventureHydrationNeighborContext[] = [];
  const hiddenNeighbors: AdventureHydrationNeighborContext[] = [];
  for (const neighbor of neighbors) {
    if (isNeighborPlayerVisible(neighbor)) {
      publicNeighbors.push(neighbor);
    } else {
      hiddenNeighbors.push(neighbor);
    }
  }
  return { publicNeighbors, hiddenNeighbors };
}

/**
 * Returns titles of incident neighbours that are not player-visible anywhere in the context.
 */
export function collectHiddenNeighborTitles(
  neighbors: readonly AdventureHydrationNeighborContext[],
): string[] {
  const { publicNeighbors, hiddenNeighbors } =
    partitionAdventureNeighborsByPlayerVisibility(neighbors);
  const publicTitleSet = new Set(
    publicNeighbors.map((n) => n.title.trim().toLowerCase()),
  );
  return hiddenNeighbors
    .map((n) => n.title)
    .filter((title) => !publicTitleSet.has(title.trim().toLowerCase()));
}

/**
 * Removes reserved visibility/secrecy control labels (e.g. `hidden`,
 * `gm-only`, `revealed`) from hydrated player-facing entity labels.
 */
export function sanitizeHydratedLabels(labels: readonly string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of labels) {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || RESERVED_VISIBILITY_LABELS.has(lower) || seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    cleaned.push(trimmed);
  }
  return cleaned;
}
