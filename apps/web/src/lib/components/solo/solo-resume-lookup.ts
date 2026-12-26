import { adventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { configureAdventureRepository } from "#lib/services/adventure/configure-adventure-repository.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";

export interface ActiveAdventureSummary {
  id: string;
  title: string;
}

export interface ActiveSoloResumeSummary {
  vaultId: string;
  sessionId: string;
  title: string;
}

/** Read-only workspace active Oracle adventure lookup (takes no lease). */
export async function loadActiveWorkspaceAdventure(
  vaultId: string,
): Promise<ActiveAdventureSummary | null> {
  configureAdventureRepository(vault);
  const { effectiveActiveId, entries } =
    await adventureSessionRepository.list(vaultId);
  const entry = entries.find((item) => item.id === effectiveActiveId);
  return entry && entry.status === "active"
    ? { id: entry.id, title: entry.title }
    : null;
}

/**
 * Checks synchronously whether any solo adventure index or OPFS root is present
 * before scheduling an async read-only save lookup.
 */
function hasPotentialSoloSaves(isGuest: boolean): boolean {
  if (isGuest) return false;
  const saveStore = new SoloAdventureSaveStore({ isGuest: () => isGuest });
  const index = saveStore.readIndex();
  return (
    index.vaultIds.length > 0 ||
    index.lastPlayed !== null ||
    Boolean(vaultRegistry.rootHandle)
  );
}

/** Read-only lookup for the most recent active `/play/solo` save (takes no lease). */
async function loadActiveSoloResumeItem(
  isGuest: boolean,
): Promise<ActiveSoloResumeSummary | null> {
  if (isGuest) return null;
  const saveStore = new SoloAdventureSaveStore({ isGuest: () => isGuest });
  const root = vaultRegistry.rootHandle;
  if (
    (discoveryPolicyStore.aiDisabled ||
      !vault.activeVaultId ||
      !vault.isInitialized) &&
    root
  ) {
    configureAdventureRepository({
      async getSpecificVaultHandle(targetVaultId) {
        try {
          const vaultsDir = await root.getDirectoryHandle("vaults", {
            create: false,
          });
          return await vaultsDir.getDirectoryHandle(targetVaultId, {
            create: false,
          });
        } catch {
          return undefined;
        }
      },
    });
  }
  const listing = await saveStore.listSavedAdventures({ limit: 1 });
  const item = listing.continueItem;
  return item && entryStatusOk(item.entry.status)
    ? {
        vaultId: item.vaultId,
        sessionId: item.entry.id,
        title: item.entry.title,
      }
    : null;
}

function entryStatusOk(status: string): boolean {
  return status === "active";
}

/**
 * Starts a cancellable read-only lookup when potential solo saves exist and
 * returns an `$effect` teardown callback.
 */
export function startSoloResumeEffect(
  isGuest: boolean,
  onResult: (summary: ActiveSoloResumeSummary | null) => void,
): () => void {
  let cancelled = false;
  onResult(null);
  if (!hasPotentialSoloSaves(isGuest)) {
    return () => {
      cancelled = true;
    };
  }
  void loadActiveSoloResumeItem(isGuest)
    .then((entry) => {
      if (!cancelled) onResult(entry);
    })
    .catch(() => {
      if (!cancelled) onResult(null);
    });
  return () => {
    cancelled = true;
  };
}
