import type { Entity } from "schema";
import type { GraphNode } from "./graph-elements";
import { isLayoutCollinear } from "./geometry";

type Position = { x: number; y: number };

const hasFiniteCoordinates = (
  coordinates?: Position,
): coordinates is Position =>
  coordinates?.x != null &&
  coordinates?.y != null &&
  Number.isFinite(coordinates.x) &&
  Number.isFinite(coordinates.y);

const getSavedPositions = (entities: Entity[]): Position[] => {
  const positions: Position[] = [];
  for (let i = 0; i < entities.length; i++) {
    const coordinates = entities[i]?.metadata?.coordinates;
    if (hasFiniteCoordinates(coordinates)) positions.push(coordinates);
  }
  return positions;
};

export const getSavedGraphLayout = (entities: Entity[]) => {
  // A collapsed saved layout must stay invisible until a fresh layout solves,
  // rather than flashing a diagonal slash while the vault loads.
  const discardSavedCoords = isLayoutCollinear(getSavedPositions(entities));
  const placedNodeIds = new Set<string>();
  if (!discardSavedCoords) {
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (entity?.id && hasFiniteCoordinates(entity.metadata?.coordinates)) {
        placedNodeIds.add(entity.id);
      }
    }
  }
  return { discardSavedCoords, placedNodeIds };
};

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const getSpiralPosition = (index: number, count: number): Position => {
  // Phyllotaxis gives unplaced nodes a broad seed, even for small graphs.
  const spiralRadius = Math.max(1200, Math.sqrt(count) * 100);
  const angle = index * GOLDEN_ANGLE;
  const distance = spiralRadius * Math.sqrt((index + 0.5) / count);
  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance,
  };
};

export const createGraphNode = (
  entity: Entity,
  data: GraphNode["data"] & { isPendingLayout?: boolean },
  index: number,
  count: number,
  discardSavedCoords: boolean,
): GraphNode => {
  const coordinates = entity.metadata?.coordinates;
  if (!discardSavedCoords && hasFiniteCoordinates(coordinates)) {
    return {
      group: "nodes",
      data,
      // Cytoscape adopts this as its live position. Copy it so dragging or
      // applying a view layout cannot mutate the entity's saved coordinates.
      position: { x: coordinates.x, y: coordinates.y },
    };
  }

  data.isPendingLayout = true;
  return {
    group: "nodes",
    data,
    classes: "pending-layout",
    position: getSpiralPosition(index, count),
  };
};
