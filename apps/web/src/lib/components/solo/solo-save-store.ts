import {
  adventureSessionRepository,
  type AdventureSessionRepository,
} from "#lib/services/adventure/adventure-session-repository.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import type { SoloSessionIdentity } from "./solo-adventure-eligibility.js";

import {
  SOLO_LIBRARY_VAULT_PROBE_BUDGET,
  SoloSaveError,
  isSafeId,
  classifyProvisionError,
  type SoloSaveIndex,
  type SoloLibraryCursor,
  type SoloLibraryListing,
  type SoloSavedAdventureItem,
  type SoloAdventureSaveStoreDeps,
} from "./solo-save-model.js";
import { MAX_LAUNCHED_TOKENS, promoteUniqueId } from "./solo-save-index.js";
import {
  createStrictLocalStorage,
  createDefaultDurableIndex,
  defaultHasVault,
} from "./solo-save-adapters.js";
import { SoloSaveIndexPersistence } from "./solo-save-persistence.js";
import { SoloSaveLibrary } from "./solo-save-library.js";
import { exportSessionBackup } from "./solo-save-backup.js";
/**
 * Manages isolated local vault/session tracking exclusively for solo
 * adventures, never scanning or taking over unrelated workspace vaults.
 */
export class SoloAdventureSaveStore {
  private readonly indexPersistence: SoloSaveIndexPersistence;
  private readonly library: SoloSaveLibrary;
  private readonly repository: Pick<
    AdventureSessionRepository,
    "list" | "load"
  >;
  private readonly createVault: (name: string) => Promise<string>;
  private readonly hasVault: (vaultId: string) => Promise<boolean>;
  private readonly isGuest: () => boolean;
  private readonly inMemoryPendingVaults = new Map<string, string>();

  constructor(deps: SoloAdventureSaveStoreDeps = {}) {
    const storage = deps.storage ?? createStrictLocalStorage();
    const durableIndex =
      deps.durableIndex === undefined
        ? createDefaultDurableIndex()
        : deps.durableIndex;
    this.repository = deps.repository ?? adventureSessionRepository;
    this.createVault =
      deps.createVault ?? ((name) => vaultRegistry.createVault(name));
    this.hasVault = deps.hasVault ?? defaultHasVault;
    this.isGuest = deps.isGuest ?? (() => sessionModeStore.isGuestMode);
    const vaultProbeBudget = Math.max(
      1,
      Math.floor(deps.vaultProbeBudget ?? SOLO_LIBRARY_VAULT_PROBE_BUDGET),
    );
    this.indexPersistence = new SoloSaveIndexPersistence(storage, durableIndex);
    this.library = new SoloSaveLibrary(
      this.repository,
      () => this.indexPersistence.readMergedIndex(),
      this.isGuest,
      vaultProbeBudget,
    );
  }

  readIndex(): SoloSaveIndex {
    return this.indexPersistence.readIndex();
  }

  async listSavedAdventures(options?: {
    limit?: number;
    cursor?: SoloLibraryCursor | null;
  }): Promise<SoloLibraryListing> {
    return this.library.listSavedAdventures(options);
  }

  async findSavedAdventureByIdentity(
    identity: SoloSessionIdentity,
  ): Promise<SoloSavedAdventureItem | null> {
    return this.library.findSavedAdventureByIdentity(identity);
  }

  async findActiveAdventuresByPackageId(
    packageId: string,
    options?: { shouldContinue?: () => boolean },
  ): Promise<SoloSavedAdventureItem[]> {
    return this.library.findActiveAdventuresByPackageId(packageId, options);
  }

  async exportSessionBackup(
    vaultId: string,
    sessionId: string,
  ): Promise<{ filename: string; json: string }> {
    return exportSessionBackup(
      this.repository,
      this.isGuest,
      vaultId,
      sessionId,
    );
  }

  registerSoloVault(vaultId: string): void {
    if (this.isGuest() || !isSafeId(vaultId)) return;
    const index = this.readIndex();
    this.indexPersistence.writeIndexBestEffort({
      ...index,
      vaultIds: promoteUniqueId(index.vaultIds, vaultId),
    });
  }

  async isSoloVault(vaultId: string): Promise<boolean> {
    if (this.isGuest() || !isSafeId(vaultId)) return false;
    for (const pendingId of this.inMemoryPendingVaults.values()) {
      if (pendingId === vaultId) return true;
    }
    const index = await this.indexPersistence.readMergedIndex();
    return (
      index.vaultIds.includes(vaultId) ||
      index.pendingVault?.vaultId === vaultId
    );
  }

  private async tryReusePendingVault(
    index: SoloSaveIndex,
    draftKey: string,
  ): Promise<string | null> {
    const cachedId = this.inMemoryPendingVaults.get(draftKey);
    const pendingId =
      cachedId ??
      (index.pendingVault?.key === draftKey
        ? index.pendingVault.vaultId
        : null);
    if (!pendingId) return null;
    const exists = await this.hasVault(pendingId).catch(() => false);
    if (!exists) return null;
    if (cachedId) {
      await this.indexPersistence.persistIndexDurably({
        ...index,
        vaultIds: promoteUniqueId(index.vaultIds, cachedId),
        pendingVault: { key: draftKey, vaultId: cachedId },
      });
      this.inMemoryPendingVaults.delete(draftKey);
    }
    return pendingId;
  }

  async provisionCampaignVault(input: {
    title: string;
    draftKey: string;
  }): Promise<string> {
    if (this.isGuest()) {
      throw new SoloSaveError(
        "guest-restricted",
        "Solo adventures are not available in guest mode.",
      );
    }
    const index = await this.indexPersistence.readMergedIndex();
    const reused = await this.tryReusePendingVault(index, input.draftKey);
    if (reused) return reused;

    const name = input.title.trim().slice(0, 80) || "Solo Adventure";
    let vaultId: string;
    try {
      vaultId = await this.createVault(name);
    } catch (cause) {
      throw classifyProvisionError(cause);
    }
    if (!isSafeId(vaultId)) {
      throw new SoloSaveError(
        "storage-unavailable",
        "Created vault identifier was invalid.",
      );
    }

    this.inMemoryPendingVaults.set(input.draftKey, vaultId);
    await this.indexPersistence.persistIndexDurably({
      ...index,
      vaultIds: promoteUniqueId(index.vaultIds, vaultId),
      pendingVault: { key: input.draftKey, vaultId },
    });
    this.inMemoryPendingVaults.delete(input.draftKey);
    return vaultId;
  }

  recordSessionOpened(
    vaultId: string,
    sessionId: string,
    updatedAt?: string,
  ): void {
    if (this.isGuest() || !isSafeId(vaultId) || !isSafeId(sessionId)) return;
    const index = this.readIndex();
    if (!this.isKnownSoloVault(index, vaultId)) return;
    this.clearPendingVaults(vaultId);
    this.indexPersistence.writeIndexBestEffort({
      ...index,
      vaultIds: promoteUniqueId(index.vaultIds, vaultId),
      lastPlayed: {
        vaultId,
        sessionId,
        ...(updatedAt ? { updatedAt } : {}),
      },
      pendingVault:
        index.pendingVault?.vaultId === vaultId ? null : index.pendingVault,
    });
  }

  private isKnownSoloVault(index: SoloSaveIndex, vaultId: string): boolean {
    return (
      index.vaultIds.includes(vaultId) ||
      index.pendingVault?.vaultId === vaultId
    );
  }

  private clearPendingVaults(vaultId: string): void {
    for (const [key, pendingVaultId] of this.inMemoryPendingVaults) {
      if (pendingVaultId === vaultId) this.inMemoryPendingVaults.delete(key);
    }
  }

  markCampaignCommitted(
    vaultId: string,
    sessionId: string,
    updatedAt?: string,
  ): void {
    this.recordSessionOpened(vaultId, sessionId, updatedAt);
  }

  getLaunchedTokenSession(ownerToken: string): SoloSessionIdentity | null {
    if (!isSafeId(ownerToken)) return null;
    return this.readIndex().launchedTokens?.[ownerToken] ?? null;
  }

  getLastLaunchedTokenSession(): SoloSessionIdentity | null {
    const entries = Object.values(this.readIndex().launchedTokens ?? {});
    return entries.at(-1) ?? null;
  }

  recordLaunchedToken(ownerToken: string, identity: SoloSessionIdentity): void {
    if (
      this.isGuest() ||
      !isSafeId(ownerToken) ||
      !isSafeId(identity.vaultId) ||
      !isSafeId(identity.sessionId)
    ) {
      return;
    }
    const index = this.readIndex();
    const nextEntries = Object.entries({
      ...(index.launchedTokens ?? {}),
      [ownerToken]: {
        vaultId: identity.vaultId,
        sessionId: identity.sessionId,
      },
    }).slice(-MAX_LAUNCHED_TOKENS);
    this.indexPersistence.writeIndexBestEffort({
      ...index,
      launchedTokens: Object.fromEntries(nextEntries),
    });
  }

  clearMissingLastPlayed(identity: SoloSessionIdentity): void {
    const index = this.readIndex();
    if (
      index.lastPlayed?.vaultId !== identity.vaultId ||
      index.lastPlayed?.sessionId !== identity.sessionId
    ) {
      return;
    }
    this.indexPersistence.writeIndexBestEffort({ ...index, lastPlayed: null });
  }
}
