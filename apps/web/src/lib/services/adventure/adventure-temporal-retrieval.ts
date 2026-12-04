import type { TemporalMetadata, DateSelection } from "chronology-engine";
import type { AdventureSourceResolver } from "./adventure-context-records";
import { hydrateEntity } from "./adventure-source-projection";
import {
  resolveTemporalWorldContext,
  type TemporalWorldContext,
} from "./temporal-world-context";

/** Date-aware, bounded source retrieval; never writes or rewrites Vault canon. */
export async function resolveTemporalWorld(
  resolver: AdventureSourceResolver,
  input: {
    vaultId: string;
    characterId?: string;
    locationId?: string;
    at: TemporalMetadata | DateSelection;
    maxRecords?: number;
    elapsedMinutes?: number;
  },
): Promise<TemporalWorldContext> {
  if (!resolver.getWorldSnapshot) {
    throw new Error("temporal-world-not-configured");
  }
  const source = await resolver.getWorldSnapshot(input.vaultId);
  // The Vault graph index may contain metadata-only records. Select the
  // small relevant subset *before* loading bodies from OPFS.
  const initial = resolveTemporalWorldContext({ ...input, ...source });
  const byId = new Map(source.entities.map((entity) => [entity.id, entity]));
  // Only the bounded selection creates asynchronous OPFS reads. Mapping
  // every Vault record into a Promise would scale memory with Vault size.
  const hydrated = await Promise.all(
    initial.gmOnly.map(async (record) => {
      const entity = byId.get(record.id)!;
      const loaded = await resolver.getById(input.vaultId, entity.id);
      return [
        record.id,
        loaded ? hydrateEntity(entity, loaded) : entity,
      ] as const;
    }),
  );
  const overrides = new Map(hydrated);
  const entities = source.entities.map(
    (entity) => overrides.get(entity.id) ?? entity,
  );
  // Recompute with the restored metadata: a record restored as hidden, or
  // with a new end date, must not keep its index classification.
  const resolved = resolveTemporalWorldContext({
    ...input,
    ...source,
    entities,
  });
  // Reclassification may discover new candidates after metadata changes.
  // Leave those for a later interaction rather than hydrating beyond this selection.
  const selected = (record: { id: string }) => overrides.has(record.id);
  return {
    ...resolved,
    playerSafe: resolved.playerSafe.filter(selected),
    gmOnly: resolved.gmOnly.filter(selected),
    unresolved: resolved.unresolved.filter(selected),
    omitted:
      resolved.omitted +
      resolved.gmOnly.filter((record) => !selected(record)).length,
  };
}
