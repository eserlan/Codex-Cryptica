import type { Connection, Entity } from "schema";

/** The slice of the vault store a GM-only change needs. */
export interface ConnectionGmOnlyVault {
  entities: Record<string, Pick<Entity, "connections"> | undefined>;
  updateEntity(id: string, updates: Partial<Entity>): Promise<boolean>;
}

/**
 * Marks one saved link as GM-only, or lets players see it. Returns false when
 * no such link exists or the save fails. Clearing drops the flag instead of
 * storing `false`, so the note reads as it did before.
 */
export async function setConnectionGmOnly(
  vault: ConnectionGmOnlyVault,
  sourceId: string,
  link: Pick<Connection, "target" | "type" | "label">,
  gmOnly: boolean,
): Promise<boolean> {
  let found = false;
  const connections = (vault.entities[sourceId]?.connections ?? []).map((c) => {
    if (
      c.target !== link.target ||
      c.type !== link.type ||
      (c.label ?? "") !== (link.label ?? "")
    )
      return c;
    found = true;
    const { gmOnly: _previous, ...rest } = c;
    return gmOnly ? { ...rest, gmOnly: true } : rest;
  });
  return found && vault.updateEntity(sourceId, { connections });
}
