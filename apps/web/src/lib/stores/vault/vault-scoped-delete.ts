/**
 * Delete specific entity documents from a target vault handle without touching
 * the currently active vault's in-memory state.
 */

import { cacheService } from "../../services/cache.svelte";
import { deleteEntityDocument } from "./entities";
import { updateLastInternalChange } from "./registry";
import type { LocalEntity } from "./types";

interface VaultScopedDeleteHost {
  getSpecificVaultHandle: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | undefined>;
}

export interface VaultScopedDeleteResult {
  failedIds: string[];
  cancelledIds: string[];
}

async function deleteEntitiesFromVaultHandle(
  host: VaultScopedDeleteHost,
  vaultId: string,
  ids: readonly string[],
  knownPaths?: ReadonlyMap<string, readonly string[]>,
): Promise<VaultScopedDeleteResult> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) {
    return { failedIds: [], cancelledIds: [] };
  }

  const vaultHandle = await host.getSpecificVaultHandle(vaultId);
  if (!vaultHandle) {
    return { failedIds: uniqueIds, cancelledIds: [] };
  }

  const deletedIds: string[] = [];
  const failedIds: string[] = [];

  for (const id of uniqueIds) {
    const path = [...(knownPaths?.get(id) ?? [`${id}.md`])];
    try {
      await deleteEntityDocument(vaultHandle, {
        id,
        _path: path,
      } as LocalEntity);
      deletedIds.push(id);
      await cacheService.remove(`${vaultId}:${path.join("/")}`);
    } catch {
      failedIds.push(id);
    }
  }

  if (deletedIds.length > 0) {
    await updateLastInternalChange(vaultId, {
      kind: "entity",
      ids: deletedIds,
      deleted: true,
    });
  }

  return { failedIds, cancelledIds: [] };
}

export interface VaultGatewayDeleteTarget {
  activeVaultId?: string | null;
  entities?: Record<string, { _path?: string[] }>;
  bulkDelete: (
    ids: string[],
    expectedVaultId?: string,
  ) => Promise<VaultScopedDeleteResult>;
  deleteInVault?: (
    vaultId: string,
    ids: string[],
  ) => Promise<VaultScopedDeleteResult>;
  getSpecificVaultHandle?: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | undefined>;
}

/**
 * Create a vault-scoped delete callback for transactional rollbacks.
 * Uses `vault.bulkDelete(ids, vaultId)` while still on `vaultId`, and falls
 * back to direct handle deletion in `vaultId` if the active vault switched.
 */
export function createVaultScopedDeleter(
  target: VaultGatewayDeleteTarget,
  getActiveVaultId: () => string | null,
  knownPaths?: ReadonlyMap<string, readonly string[]>,
):
  | ((vaultId: string, ids: string[]) => Promise<VaultScopedDeleteResult>)
  | undefined {
  if (typeof target.deleteInVault === "function") {
    return (vaultId, ids) => target.deleteInVault!(vaultId, ids);
  }
  if (typeof target.getSpecificVaultHandle !== "function") {
    return undefined;
  }
  const getSpecificVaultHandle = target.getSpecificVaultHandle.bind(target);
  return async (vaultId, ids) => {
    if (getActiveVaultId() === vaultId) {
      return target.bulkDelete(ids, vaultId);
    }
    return deleteEntitiesFromVaultHandle(
      { getSpecificVaultHandle },
      vaultId,
      ids,
      knownPaths,
    );
  };
}
