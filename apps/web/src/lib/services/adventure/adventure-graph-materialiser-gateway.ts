import type { Connection } from "schema";
import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
import type {
  AdventureMaterialiserVaultGateway,
  BatchConnectionInput,
  MaterialiserEntitySnapshot,
} from "./adventure-graph-materialiser-types";

function toSummaryAdventureSource(
  src: MaterialiserEntitySnapshot["adventureSource"],
): ExistingEntitySummary["adventureSource"] | undefined {
  if (!src) return undefined;
  return {
    packageId: src.packageId,
    packageVersion: src.packageVersion,
    packageHash: src.packageHash,
    ...(src.sourceId ? { sourceId: src.sourceId } : {}),
    ...(src.adventureLabel ? { adventureLabel: src.adventureLabel } : {}),
  };
}

function toSummaryItem(
  id: string,
  entity: MaterialiserEntitySnapshot,
): ExistingEntitySummary {
  const adventureSource = toSummaryAdventureSource(entity.adventureSource);
  const optional = {
    kind: entity.kind,
    parent: entity.parent,
    visibility: entity.visibility,
    aliases: entity.aliases ? [...entity.aliases] : undefined,
    labels: entity.labels ? [...entity.labels] : undefined,
    connections: entity.connections?.map((c) => ({ ...c })),
    adventureSource,
  };
  const summary: ExistingEntitySummary = {
    id: entity.id ?? id,
    type: entity.type ?? "note",
    title: entity.title ?? id,
  };
  for (const [k, v] of Object.entries(optional)) {
    if (v !== undefined) {
      (summary as unknown as Record<string, unknown>)[k] = v;
    }
  }
  return summary;
}

export function toExistingEntitySummaries(
  entities: Record<string, MaterialiserEntitySnapshot> | undefined,
): ExistingEntitySummary[] {
  if (!entities) return [];
  return Object.entries(entities).map(([id, entity]) =>
    toSummaryItem(id, entity),
  );
}

export function makeEdgeKey(
  sourceId: string,
  targetId: string,
  type: string,
  label = "",
): string {
  return `${sourceId}\0${targetId}\0${type.trim().toLowerCase()}\0${label.trim().toLowerCase()}`;
}

export function buildExistingEdgeKeys(
  entities: Record<string, MaterialiserEntitySnapshot> | undefined,
): Set<string> {
  const keys = new Set<string>();
  if (!entities) return keys;
  for (const [id, entity] of Object.entries(entities)) {
    const sourceId = entity.id ?? id;
    for (const c of entity.connections ?? []) {
      keys.add(makeEdgeKey(sourceId, c.target, c.type, c.label));
    }
  }
  return keys;
}

export interface DefaultVaultGatewaySource extends Omit<
  AdventureMaterialiserVaultGateway,
  "addConnectionsForSource" | "addConnection"
> {
  addConnection(
    sourceId: string,
    targetId: string,
    type: string,
    label?: string,
    strength?: number,
    options?: { hidden?: boolean },
  ): Promise<unknown>;
  updateEntity: NonNullable<AdventureMaterialiserVaultGateway["updateEntity"]>;
  isContentLoaded?: (id: string) => boolean;
  loadEntityContent?: (id: string) => Promise<void>;
}

function hasSourceAndTargets(
  entities: Record<string, MaterialiserEntitySnapshot> | undefined,
  sourceId: string,
  connections: readonly BatchConnectionInput[],
): boolean {
  if (!entities?.[sourceId]) return false;
  return connections.every((conn) => Boolean(entities[conn.targetId]));
}

async function ensureSourceReadyForBatch(
  vault: DefaultVaultGatewaySource,
  sourceId: string,
  connections: readonly BatchConnectionInput[],
): Promise<MaterialiserEntitySnapshot | null> {
  const vaultIdAtStart = vault.activeVaultId ?? null;
  if (!hasSourceAndTargets(vault.entities, sourceId, connections)) {
    return null;
  }
  if (vault.loadEntityContent && !vault.isContentLoaded?.(sourceId)) {
    await vault.loadEntityContent(sourceId);
    if ((vault.activeVaultId ?? null) !== vaultIdAtStart) return null;
  }
  if (!hasSourceAndTargets(vault.entities, sourceId, connections)) {
    return null;
  }
  return vault.entities?.[sourceId] ?? null;
}

function mergeConnectionsForSource(
  sourceId: string,
  existing: MaterialiserEntitySnapshot["connections"],
  incoming: readonly BatchConnectionInput[],
): { merged: Connection[]; addedCount: number } {
  const base: Connection[] = (existing ?? []).map((c) => ({
    ...c,
    strength: c.strength ?? 1,
  }));
  const seen = new Set(
    base.map((c) => makeEdgeKey(sourceId, c.target, c.type, c.label)),
  );
  const merged = [...base];
  let addedCount = 0;

  for (const edge of incoming) {
    const key = makeEdgeKey(sourceId, edge.targetId, edge.type, edge.label);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({
      target: edge.targetId,
      type: edge.type,
      strength: 1,
      ...(edge.label !== undefined ? { label: edge.label } : {}),
      ...(edge.gmOnly ? { gmOnly: true } : {}),
    });
    addedCount += 1;
  }

  return { merged, addedCount };
}

/**
 * Wraps the production VaultStore so materialisation batches all new edges
 * sharing a source entity into a single `updateEntity` persistence pass.
 */
export function createDefaultVaultGateway(
  vault: DefaultVaultGatewaySource,
): AdventureMaterialiserVaultGateway {
  return {
    get activeVaultId() {
      return vault.activeVaultId;
    },
    get entities() {
      return vault.entities;
    },
    createEntity: (type, title, initialData) =>
      vault.createEntity(type, title, initialData),
    // Saves go through the batch below. The store's single-link call has no
    // GM-only option, so a private link falls back to hidden, never to public.
    addConnection: (
      sourceId,
      targetId,
      type,
      label,
      strength,
      options?: { gmOnly?: boolean },
    ) =>
      vault.addConnection(
        sourceId,
        targetId,
        type,
        label,
        strength,
        options?.gmOnly ? { hidden: true } : undefined,
      ),
    addConnectionsForSource: async (sourceId, connections) => {
      const source = await ensureSourceReadyForBatch(
        vault,
        sourceId,
        connections,
      );
      if (!source) return false;
      const { merged, addedCount } = mergeConnectionsForSource(
        sourceId,
        source.connections,
        connections,
      );
      if (addedCount === 0) return true;
      return vault.updateEntity(sourceId, { connections: merged });
    },
    bulkDelete: (ids, expectedVaultId) =>
      vault.bulkDelete(ids, expectedVaultId),
    ...(vault.deleteInVault
      ? { deleteInVault: (vaultId, ids) => vault.deleteInVault!(vaultId, ids) }
      : {}),
    ...(vault.getSpecificVaultHandle
      ? {
          getSpecificVaultHandle: (vaultId) =>
            vault.getSpecificVaultHandle!(vaultId),
        }
      : {}),
    ...(vault.commitEntityConditionally
      ? {
          commitEntityConditionally: (params) =>
            vault.commitEntityConditionally!(params),
        }
      : {}),
    updateEntity: (id, updates) => vault.updateEntity(id, updates),
    ...(vault.removeLabel
      ? { removeLabel: (id, label) => vault.removeLabel!(id, label) }
      : {}),
    ...(vault.flushPendingSaves
      ? {
          flushPendingSaves: (timeoutMs) => vault.flushPendingSaves!(timeoutMs),
        }
      : {}),
  };
}
