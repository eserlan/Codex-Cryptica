import type { Entity, VaultMinimal } from "schema";

export function makeEntity(overrides: Partial<Entity>): Entity {
  return {
    id: "ent-1",
    title: "Király Tamas VII",
    type: "character",
    content: "The reigning king of Pagen.",
    lore: "GM SECRET: Secretly allied with the Shadow Court.",
    aliases: ["King Tamas"],
    connections: [],
    visibility: "visible",
    labels: [],
    status: "active",
    ...overrides,
  } as Entity;
}

export function makeVault(
  entities: Entity[],
  opts: { isGuest?: boolean; defaultVisibility?: "visible" | "hidden" } = {},
): VaultMinimal {
  const map: Record<string, Entity> = {};
  for (const e of entities) map[e.id] = e;
  return {
    entities: map,
    allEntities: entities,
    isGuest: opts.isGuest ?? false,
    defaultVisibility: opts.defaultVisibility ?? "visible",
  } as VaultMinimal;
}
