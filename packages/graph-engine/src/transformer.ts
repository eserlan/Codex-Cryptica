import type { Entity } from "schema";
import type { GraphElement } from "./graph-elements";
import { getGraphConnections } from "./graph-connections";
import { createGraphNodeData } from "./graph-node-data";
import { createGraphNode, getSavedGraphLayout } from "./graph-node-layout";
import { quickNotesToElements, type QuickNoteInput } from "./graph-quick-notes";

export type { GraphNode, GraphEdge, GraphElement } from "./graph-elements";
export { getGraphStyle } from "./graph-style";

export class GraphTransformer {
  static entitiesToElements(
    entities: Entity[],
    validIds?: Set<string>,
    maxEdges = Number.POSITIVE_INFINITY,
    omitGmOnly = false,
  ): GraphElement[] {
    const { discardSavedCoords, placedNodeIds } = getSavedGraphLayout(entities);
    const { weights, edgesByEntity } = getGraphConnections(
      entities,
      placedNodeIds,
      validIds,
      maxEdges,
      omitGmOnly,
    );
    const elements: GraphElement[] = [];
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (!entity.id) continue;
      const data = createGraphNodeData(entity, weights.get(entity.id) ?? 0);
      elements.push(
        createGraphNode(entity, data, i, entities.length, discardSavedCoords),
      );
      for (const edge of edgesByEntity[i]) elements.push(edge);
    }
    return elements;
  }

  static quickNotesToElements(
    notes: QuickNoteInput[],
    totalCount: number,
  ): GraphElement[] {
    return quickNotesToElements(notes, totalCount);
  }
}
