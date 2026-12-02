import type { Entity, TemporalMetadata, ImageFocus } from "schema";
import { isPlaceholderImageUrl } from "schema";
import { isLayoutCollinear } from "./geometry";

export { getGraphStyle } from "./graph-style";

export interface GraphNode {
  group: "nodes";
  data: {
    id: string;
    label: string;
    type: string;
    weight: number;
    status?: "active" | "draft";
    image?: string;
    thumbnail?: string;
    imageFocus?: ImageFocus;
    labels?: string[];
    isImportant?: boolean;
    isPast?: boolean;
    isChatEnabled?: boolean;
    date?: TemporalMetadata;
    start_date?: TemporalMetadata;
    end_date?: TemporalMetadata;
    dateLabel?: string;
    textureVariant?: number;
  };
  position?: { x: number; y: number };
  classes?: string;
}

export interface GraphEdge {
  group: "edges";
  data: {
    id: string;
    source: string;
    target: string;
    label?: string;
    connectionType: string;
    strength?: number;
  };
  classes?: string;
}

export type GraphElement = GraphNode | GraphEdge;

const incrementWeight = (weights: Map<string, number>, id: string) => {
  weights.set(id, (weights.get(id) ?? 0) + 1);
};

const formatDate = (date?: TemporalMetadata) => {
  if (!date || date.year === undefined) return "";
  if (date.label) return date.label;

  // Optimization: Manual string construction is faster than template literals or padStart
  // for this specific case in hot loops.
  const { year, day } = date;
  const month = "month" in date ? (date as any).month : undefined;
  let str = "" + year;

  if (month !== undefined) {
    str += month < 10 ? "-0" + month : "-" + month;
    if (day !== undefined) {
      str += day < 10 ? "-0" + day : "-" + day;
    }
  }
  return str;
};

const EMPTY_LABELS: string[] = [];

// Deterministic per entity id. This used to be Math.random(), which meant every
// elements rebuild produced a different variant for ~75% of nodes — each rebuild
// then patched hundreds of nodes' data and triggered a full style/render pass
// (there are `node[textureVariant = N]` selectors), costing >1s per sync on
// large vaults. A stable hash keeps the visual variety without the churn.
const getTextureVariant = (id: string) => {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 4;
};

const hasImportantLabel = (labels?: string[]) => {
  if (!labels) return false;

  for (let i = 0; i < labels.length; i++) {
    if (labels[i].toLowerCase() === "important") return true;
  }

  return false;
};

export class GraphTransformer {
  static entitiesToElements(
    entities: Entity[],
    validIds?: Set<string>,
    maxEdges = Number.POSITIVE_INFINITY,
  ): GraphElement[] {
    // Create a Set of valid entity IDs for O(1) lookups
    if (!validIds) {
      // OPTIMIZATION: Use a loop instead of map to avoid array allocation
      validIds = new Set<string>();
      const entityCount = entities.length;
      for (let i = 0; i < entityCount; i++) {
        validIds.add(entities[i].id);
      }
    }

    const elements: GraphElement[] = [];
    const count = entities.length;
    const weights = new Map<string, number>();

    // Precompute rendered degree so node sizing matches the graph after
    // connections to hidden or missing targets have been filtered out.
    // Keep weight calculation aligned with the edges that are actually
    // rendered when a caller applies an edge budget.
    let weightedEdgeCount = 0;
    for (let i = 0; i < count; i++) {
      const entity = entities[i];
      if (!entity.id) continue;

      const connections = entity.connections;
      if (!connections) continue;

      for (let j = 0; j < connections.length; j++) {
        if (weightedEdgeCount >= maxEdges) break;
        const conn = connections[j];
        if (conn.hidden || !validIds.has(conn.target)) continue;

        incrementWeight(weights, entity.id);
        incrementWeight(weights, conn.target);
        weightedEdgeCount++;
      }
    }

    // Detect a degenerate "diagonal slash" in the SAVED coordinates — a vault
    // whose persisted layout collapsed onto a line. If found, treat every node
    // as unplaced: it falls back to the spiral seed AND is marked pending, so
    // the slash is never rendered (pending nodes are hidden) and the next layout
    // solves cleanly. This keeps the bad coordinates from flashing on screen
    // during the load before the heal runs.
    const savedPositions: { x: number; y: number }[] = [];
    let renderedEdgeCount = 0;
    for (let i = 0; i < count; i++) {
      const c = entities[i]?.metadata?.coordinates;
      if (c && Number.isFinite(c.x) && Number.isFinite(c.y)) {
        savedPositions.push(c as { x: number; y: number });
      }
    }
    const discardSavedCoords = isLayoutCollinear(savedPositions);

    const placedNodeIds = new Set<string>();
    if (!discardSavedCoords) {
      for (let i = 0; i < count; i++) {
        const id = entities[i]?.id;
        const c = entities[i]?.metadata?.coordinates;
        if (
          id &&
          c?.x != null &&
          c?.y != null &&
          Number.isFinite(c.x) &&
          Number.isFinite(c.y)
        ) {
          placedNodeIds.add(id);
        }
      }
    }

    // phyllotaxis spiral distribution for unplaced nodes
    const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
    // Initial radius provides a decent base spread even for small graphs
    const spiralRadius = Math.max(1200, Math.sqrt(count) * 100);

    for (let i = 0; i < count; i++) {
      const entity = entities[i];
      if (!entity.id) continue;

      const dateLabel = formatDate(
        entity.date || entity.start_date || entity.end_date,
      );

      // Visibility markers for Admin visual cues
      let isRevealed = false;
      const labels = entity.labels;
      if (labels) {
        for (let k = 0; k < labels.length; k++) {
          const l = labels[k].toLowerCase();
          if (l === "revealed" || l === "visible") {
            isRevealed = true;
            break;
          }
        }
      }

      if (!isRevealed) {
        const legacyTags = (entity as { tags?: string[] }).tags;
        if (legacyTags) {
          for (let j = 0; j < legacyTags.length; j++) {
            const t = legacyTags[j].toLowerCase();
            if (t === "revealed" || t === "visible") {
              isRevealed = true;
              break;
            }
          }
        }
      }

      // Create Node
      const hasPast = entity.labels?.some(
        (l: string) => l.toLowerCase() === "past",
      );
      const nodeData: GraphNode["data"] = {
        id: entity.id,
        label: entity.title || entity.id || "Untitled",
        type: entity.type,
        status: entity.status,
        weight: weights.get(entity.id) ?? 0,
        date: entity.date,
        start_date: entity.start_date,
        end_date: entity.end_date,
        dateLabel,
        labels: entity.labels ?? EMPTY_LABELS,
        textureVariant: getTextureVariant(entity.id),
      };
      if (hasPast) nodeData.isPast = true;
      if (hasImportantLabel(entity.labels)) nodeData.isImportant = true;
      // Stock placeholder art is left off so the node gets its silhouette.
      if (entity.image && !isPlaceholderImageUrl(entity.image))
        nodeData.image = entity.image;
      if (entity.thumbnail && !isPlaceholderImageUrl(entity.thumbnail))
        nodeData.thumbnail = entity.thumbnail;
      if (entity.imageFocus) nodeData.imageFocus = entity.imageFocus;
      if (entity.silhouette) (nodeData as any).silhouette = entity.silhouette;
      (nodeData as any).entity = {
        id: entity.id,
        title: entity.title,
        type: entity.type,
        labels: entity.labels,
        silhouette: entity.silhouette,
      };
      if ((entity as any).guestChatConfig?.isEnabled)
        nodeData.isChatEnabled = true;
      if (isRevealed) (nodeData as any).isRevealed = true;

      const coords = entity.metadata?.coordinates;
      const hasValidCoords =
        !discardSavedCoords &&
        !!(
          coords?.x != null &&
          coords?.y != null &&
          Number.isFinite(coords.x) &&
          Number.isFinite(coords.y)
        );

      // Assign a stable-ish random position based on ID if no coords exist.
      // Performance: Compute a simple hash in a single pass to avoid multiple split/reduce cycles.
      if (hasValidCoords) {
        elements.push({
          group: "nodes",
          data: nodeData,
          // A copy, not the entity's own object: Cytoscape adopts the position
          // it is given as the node's live one, so sharing it would let moving
          // a node (or applying a view's saved layout) rewrite the entity's
          // saved coordinates in place.
          position: { x: coords!.x, y: coords!.y },
        });
      } else {
        const angle = i * GOLDEN_ANGLE;
        const distance = spiralRadius * Math.sqrt((i + 0.5) / count);
        // Mark as pending layout so it stays invisible until placed
        (nodeData as any).isPendingLayout = true;
        elements.push({
          group: "nodes",
          data: nodeData,
          classes: "pending-layout",
          position: {
            x: Math.cos(angle) * distance,
            y: Math.sin(angle) * distance,
          },
        });
      }

      // Create Edges
      const connections = entity.connections;
      if (connections) {
        for (let l = 0; l < connections.length; l++) {
          if (renderedEdgeCount >= maxEdges) break;
          const conn = connections[l];
          // Skip hidden connections and edges to non-existent targets
          if (conn.hidden || !validIds.has(conn.target)) continue;

          // Construct a unique edge ID: source-target-type
          const edgeId = `${entity.id}-${conn.target}-${conn.type}`;

          const isEdgePending =
            !placedNodeIds.has(entity.id) || !placedNodeIds.has(conn.target);

          const edgeData: GraphEdge["data"] & { isPendingLayout?: boolean } = {
            id: edgeId,
            source: entity.id,
            target: conn.target,
            label: conn.label || conn.type || "",
            connectionType: conn.type,
            strength: conn.strength,
          };
          if (isEdgePending) {
            edgeData.isPendingLayout = true;
          }

          elements.push({
            group: "edges",
            data: edgeData,
            classes: isEdgePending ? "pending-layout" : undefined,
          });
          renderedEdgeCount++;
        }
      }
    }

    return elements;
  }
}
