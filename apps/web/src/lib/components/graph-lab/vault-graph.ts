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
      const { image, thumbnail, ...data } = element.data as LabNode & {
        thumbnail?: string;
      };
      nodes.push({
        id: data.id,
        label: data.label,
        type: data.type,
        weight: data.weight,
        status: data.status,
        isImportant: data.isImportant,
        isRevealed: data.isRevealed,
        isChatEnabled: data.isChatEnabled,
        isPast: data.isPast,
        textureVariant: data.textureVariant,
        image: thumbnail ?? image,
        imageFocus: data.imageFocus,
        position: element.position,
      });
    } else {
      const { source, target, connectionType, label } = element.data;
      links.push({ source, target, type: connectionType, label });
    }
  }
  return buildLabGraph(nodes, links);
}
