import type { GeneratedDraft } from "generator-engine/campaign-generator-types";
import {
  compileAdventureForExport,
  exportAdventurePackageFile,
} from "#lib/services/adventure/compiled-adventure-package.js";
import { adventurePackageRepository } from "#lib/services/adventure/adventure-package-storage.js";
import { pendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import { configureAdventureRepository } from "#lib/services/adventure/configure-adventure-repository.js";
import type { VaultStore } from "#lib/stores/vault.svelte.js";
import { systemIdGenerator } from "#lib/utils/runtime-deps.js";

function toCompilableDraftInput(draft: GeneratedDraft) {
  return {
    title: draft.title,
    summary: draft.summary,
    content: draft.content,
    lore: draft.lore,
    labels: draft.labels,
  };
}

/** Compile and download a generated modal draft as `<slug>.adventure.v1.json`. */
export async function exportCampaignAdventureDraftJson(
  draft: GeneratedDraft,
): Promise<{ filename: string }> {
  const compiled = await compileAdventureForExport(
    toCompilableDraftInput(draft),
  );
  if (!compiled.ok) throw new Error(compiled.error);
  return exportAdventurePackageFile(compiled);
}

function assertVaultScopeActive(
  vaultStore: Pick<VaultStore, "activeVaultId" | "isGuest">,
  expectedVaultId: string,
): void {
  if (vaultStore.isGuest || vaultStore.activeVaultId !== expectedVaultId) {
    throw new Error(
      "The active Vault changed while preparing this adventure. Please try again.",
    );
  }
}

/**
 * Compile a generated modal draft, persist it as an approved Adventure JSON v1
 * module in the owner Vault, and stage it for `/adventure` start.
 */
export async function saveAndPlayCampaignAdventureModule(options: {
  draft: GeneratedDraft;
  vaultStore: Pick<
    VaultStore,
    "activeVaultId" | "isGuest" | "getSpecificVaultHandle"
  >;
  isStale?: () => boolean;
  navigateToAdventure: () => Promise<void>;
  closeModal: () => void;
}): Promise<void> {
  const vaultId = options.vaultStore.activeVaultId;
  if (!vaultId || options.vaultStore.isGuest) {
    throw new Error("oracle-unavailable");
  }
  const ownerToken = systemIdGenerator.uuid();
  const compiled = await compileAdventureForExport(
    toCompilableDraftInput(options.draft),
  );
  if (!compiled.ok) throw new Error(compiled.error);
  if (options.isStale?.()) return;
  assertVaultScopeActive(options.vaultStore, vaultId);

  configureAdventureRepository(options.vaultStore);
  const saved = await adventurePackageRepository.saveApprovedJson(
    vaultId,
    compiled.package,
  );
  if (options.isStale?.()) return;
  assertVaultScopeActive(options.vaultStore, vaultId);

  const staged = pendingAdventurePackageService.stageReadyStart(
    saved.package,
    saved.hash,
    vaultId,
    "campaign-modal",
    ownerToken,
  );
  if (options.isStale?.()) {
    if (staged.ok) pendingAdventurePackageService.clearIfOwned(ownerToken);
    return;
  }
  if (!staged.ok) throw new Error(staged.error);

  try {
    await options.navigateToAdventure();
  } catch (cause) {
    pendingAdventurePackageService.clearIfOwned(ownerToken);
    throw cause;
  }
  options.closeModal();
}
