import type { Entity, VaultMinimal } from "schema";
import { isRetrievalEntityVisible } from "./context-retrieval-records";

function outboundLines(entity: Entity, vault: VaultMinimal): string[] {
  const outbound: string[] = [];
  for (const connection of entity.connections || []) {
    const target = vault.entities[connection.target];
    if (target && isRetrievalEntityVisible(target, vault)) {
      outbound.push(
        `- ${entity.title} → ${connection.label || connection.type} → ${target.title}`,
      );
    }
  }

  return outbound;
}

function inboundLines(id: string, vault: VaultMinimal): string[] {
  const entity = vault.entities[id];
  const inbound: string[] = [];
  for (const item of vault.inboundConnections[id] || []) {
    const source = vault.entities[item.sourceId];
    if (source && isRetrievalEntityVisible(source, vault)) {
      inbound.push(
        `- ${source.title} → ${item.connection.label || item.connection.type} → ${entity.title}`,
      );
    }
  }

  return inbound;
}

export function buildConnectionContext(
  id: string,
  vault: VaultMinimal,
): string {
  const lines = [
    ...outboundLines(vault.entities[id], vault),
    ...inboundLines(id, vault),
  ];
  return lines.length > 0 ? "\n--- Connections ---\n" + lines.join("\n") : "";
}
