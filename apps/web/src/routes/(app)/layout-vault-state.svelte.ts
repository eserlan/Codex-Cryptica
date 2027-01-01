import { browser } from "$app/env";
import { vault } from "#lib/stores/vault.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { toEntityDetailTab } from "#lib/components/entity-detail/detail-tabs.js";

export function initializeLayoutVaultState() {
  let lastRestoredVaultId = $state<string | null>(null);

  // Restore state once when vault is initialized and matches the active vault
  $effect(() => {
    const activeVaultId = vault.activeVaultId;
    if (
      browser &&
      vault.isInitialized &&
      activeVaultId &&
      activeVaultId !== lastRestoredVaultId
    ) {
      lastRestoredVaultId = activeVaultId;
      restoreVaultView(activeVaultId);
    }
  });

  // Track changes to selectedEntityId or Zen Mode and PERSIST them
  $effect(() => {
    const activeVaultId = vault.activeVaultId;
    if (
      browser &&
      vault.isInitialized &&
      activeVaultId &&
      activeVaultId === lastRestoredVaultId
    ) {
      const selectedEntityId = vault.selectedEntityId;
      const showZenMode = modalUIStore.showZenMode;
      const zenModeEntityId = modalUIStore.zenModeEntityId;
      const zenModeActiveTab = modalUIStore.zenModeActiveTab;

      try {
        const state = {
          selectedEntityId,
          showZenMode,
          zenModeEntityId,
          zenModeActiveTab,
        };
        localStorage.setItem(
          vaultStateKey(activeVaultId),
          JSON.stringify(state),
        );
      } catch (e) {
        console.warn(
          `[StateSync] Failed to persist state for vault ${activeVaultId}:`,
          e,
        );
      }
    }
  });
}

function vaultStateKey(vaultId: string) {
  return `codex_vault_state_${vaultId}`;
}

function restoreSelectedEntity(state: { selectedEntityId?: string }) {
  const id = state.selectedEntityId;
  vault.selectedEntityId = id && vault.entities[id] ? id : null;
}

function restoreZenMode(state: {
  zenModeEntityId?: string;
  showZenMode?: boolean;
  zenModeActiveTab?: unknown;
}) {
  const id = state.zenModeEntityId;
  // An entry on top of a waiting import would hide its review and block it.
  const importWaiting = onboardingStore.publicImportHandoff === "pending";
  if (!id || !vault.entities[id] || importWaiting) {
    modalUIStore.closeZenMode();
    return;
  }
  modalUIStore.zenModeEntityId = id;
  modalUIStore.showZenMode = !!state.showZenMode;
  modalUIStore.zenModeActiveTab = toEntityDetailTab(state.zenModeActiveTab);
}

function restoreVaultView(vaultId: string) {
  try {
    const raw = localStorage.getItem(vaultStateKey(vaultId));
    if (!raw) {
      vault.selectedEntityId = null;
      modalUIStore.closeZenMode();
      return;
    }
    const state = JSON.parse(raw);
    restoreSelectedEntity(state);
    restoreZenMode(state);
  } catch (error) {
    console.warn(
      `[StateSync] Failed to restore state for vault ${vaultId}:`,
      error,
    );
  }
}
