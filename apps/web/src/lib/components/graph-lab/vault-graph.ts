import {
  buildLabGraph,
  type LabGraph,
  type LabLink,
  type LabNode,
} from "graph-lab-engine";
import type { Entity } from "schema";
import {
  buildGraphElements,
  collectVisibleEntities,
} from "#lib/stores/graph-focus.js";

/** The whole vault, as the main graph would build it with nothing left out. */
export function vaultToLabGraph(
  entities: Entity[],
  isVisible: (entity: Entity) => boolean,
): LabGraph {
  const { elements } = buildGraphElements(
    collectVisibleEntities(entities, isVisible),
    null,
  );
  const nodes: LabNode[] = [];
  const links: LabLink[] = [];
  for (const element of elements) {
    if (element.group === "nodes") {
      const { id, label, type, image, thumbnail } = element.data;
      nodes.push({
        id,
        label,
        type,
        image: thumbnail ?? image,
        position: element.position,
      });
    } else {
      const { source, target, connectionType } = element.data;
      links.push({ source, target, type: connectionType });
    }
  }
  return buildLabGraph(nodes, links);
}
