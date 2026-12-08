import { isEntityVisible, type VaultMinimal } from "schema";

function isVisibleInVault(id: string, vault: VaultMinimal): boolean {
  const entity = vault.entities?.[id];
  if (!entity) return false;
  if (!vault.isGuest) return true;
  return isEntityVisible(entity, {
    sharedMode: true,
    defaultVisibility: vault.defaultVisibility,
  });
}

/**
 * Filters a list of entity IDs to unique IDs that exist in the vault and
 * respect Guest Fog-of-War visibility rules.
 */
export function filterVisibleIds(
  ids: string[] | undefined,
  vault: VaultMinimal,
): string[] {
  if (!ids || ids.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const id of ids) {
    if (!id || seen.has(id) || !isVisibleInVault(id, vault)) continue;
    seen.add(id);
    result.push(id);
  }

  return result;
}

function getNeighborIds(anchorId: string, vault: VaultMinimal): string[] {
  const entity = vault.entities?.[anchorId];
  if (!entity) return [];
  const outbound = (entity.connections || []).map((c) => c.target);
  const inbound = (vault.inboundConnections?.[anchorId] || []).map(
    (item: { sourceId: string }) => item.sourceId,
  );
  return [...outbound, ...inbound];
}

/**
 * Collects outbound and inbound connected entity IDs for the given anchor
 * entities (e.g. a polity like Pagen and its reign/leadership records),
 * enforcing Guest Fog-of-War and bounding the total count.
 */
export function collectRelatedEntityIds(
  anchorIds: string[],
  vault: VaultMinimal,
  options: { maxCount?: number } = {},
): string[] {
  const maxCount = options.maxCount ?? 8;
  const anchorSet = new Set(anchorIds.filter(Boolean));
  if (anchorSet.size === 0) return [];

  const candidates: string[] = [];
  const seen = new Set<string>(anchorSet);

  for (const anchorId of anchorSet) {
    for (const neighborId of getNeighborIds(anchorId, vault)) {
      if (candidates.length >= maxCount) return candidates;
      if (!neighborId || seen.has(neighborId)) continue;
      if (!isVisibleInVault(neighborId, vault)) continue;
      seen.add(neighborId);
      candidates.push(neighborId);
    }
  }

  return candidates;
}
