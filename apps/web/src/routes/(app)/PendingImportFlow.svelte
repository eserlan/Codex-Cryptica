<script lang="ts">
  import { onMount, tick } from "svelte";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { handoffAfterPublicImport } from "#lib/app/onboarding/public-import-handoff.js";
  import {
    seoImportService,
    type PendingImportResult,
    type VaultPickerOption,
  } from "#lib/services/seo/import-handler.js";
  import {
    PENDING_IMPORT_KEY,
    subscribeCrossTabPendingImportClear,
  } from "#lib/services/seo/pending-import-claim.js";
  import { readPendingStorageSafe } from "#lib/services/seo/storage-errors.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { postImportContextStore } from "#lib/stores/ui/post-import-context.svelte.js";
  import PendingImportNotice from "#lib/components/PendingImportNotice.svelte";
  import PendingImportVaultPicker from "#lib/components/PendingImportVaultPicker.svelte";
  let {
    onPickerOpenChange,
    onWelcomeShown,
  }: {
    onPickerOpenChange: (open: boolean) => void;
    onWelcomeShown: () => void;
  } = $props();
  let importFailed = $state(false);
  let importErrorMessage = $state<string | null>(null);
  let isRetryingImport = $state(false);
  let pendingVaultSelection = $state<{
    vaults: VaultPickerOption[];
    draftSummary: { count: number; rootTitle: string };
  } | null>(null);
  let pendingImportDeferredToPicker = $state(false);
  let pickerErrorMessage = $state<string | null>(null);
  let isPickerSubmitting = $state(false);
  let pendingImportPrimaryButton = $state<HTMLButtonElement | null>(null);

  const isPickerOpen = $derived(!!pendingVaultSelection);
  $effect(() => {
    onPickerOpenChange(isPickerOpen);
  });

  function clearPendingImportUI() {
    importFailed = false;
    importErrorMessage = null;
    pendingVaultSelection = null;
    pendingImportDeferredToPicker = false;
    pickerErrorMessage = null;
    if (onboardingStore.publicImportHandoff === "pending") {
      onboardingStore.publicImportHandoff = null;
    }
  }

  function handleImportResult(result: PendingImportResult) {
    importFailed = result.status === "failed";
    importErrorMessage = result.status === "failed" ? result.message : null;
    if (result.status === "needs_vault_selection") {
      pendingVaultSelection = {
        vaults: result.vaults,
        draftSummary: result.draftSummary,
      };
    } else {
      pendingVaultSelection = null;
    }
    pendingImportDeferredToPicker = false;
    pickerErrorMessage = null;
    onboardingStore.publicImportHandoff = handoffAfterPublicImport(result);
    if (result.status === "imported") {
      onboardingStore.dismissLandingPage();
      onboardingStore.dismissWorldPage();
      postImportContextStore.recordImport({
        entityId: result.rootId,
        vaultId: vault.activeVaultId ?? null,
        sourceGeneratorType: result.sourceGeneratorType,
        importedCount: result.count,
        isFirstRunVault: result.isFirstRunVault,
      });
      notificationStore.notify(
        result.count > 1
          ? `Added ${result.count} entries to ${result.vaultName}`
          : `Added "${result.rootTitle}" to ${result.vaultName}`,
        "success",
      );
    } else if (result.status === "invalid") {
      notificationStore.notify(
        "The generated draft couldn't be read, so nothing was added. Go back to the generator and try again.",
        "error",
      );
    }
  }

  async function selectVaultForPendingImport(vaultId: string) {
    if (isPickerSubmitting) return;
    isPickerSubmitting = true;
    pickerErrorMessage = null;
    onboardingStore.publicImportHandoff = "pending";
    try {
      const result = await seoImportService.checkAndHandlePendingImport({
        targetVaultId: vaultId,
        isRetry: true,
      });
      if (result.status === "failed" && pendingVaultSelection) {
        pickerErrorMessage = result.message;
        return;
      }
      handleImportResult(result);
    } finally {
      isPickerSubmitting = false;
    }
  }

  async function cancelVaultSelection() {
    if (isPickerSubmitting) return;
    pendingVaultSelection = null;
    pickerErrorMessage = null;
    pendingImportDeferredToPicker = true;
    onboardingStore.publicImportHandoff = "pending";
    await tick();
    pendingImportPrimaryButton?.focus();
  }

  async function retryImport() {
    isRetryingImport = true;
    onboardingStore.publicImportHandoff = "pending";
    try {
      handleImportResult(
        await seoImportService.checkAndHandlePendingImport({ isRetry: true }),
      );
    } finally {
      isRetryingImport = false;
    }
  }

  function discardImport() {
    const result = seoImportService.discardPendingImport();
    if (result && result.ok === false) {
      importFailed = true;
      importErrorMessage = result.message;
      notificationStore.notify(result.message, "error");
      return;
    }
    clearPendingImportUI();
  }

  onMount(() => {
    onWelcomeShown();
    // Suppress guide immediately if arriving from the importer — before the
    // async import completes, so the guide never flashes over the vault.
    if (readPendingStorageSafe(PENDING_IMPORT_KEY)) {
      onboardingStore.publicImportHandoff = "pending";
      onboardingStore.dismissLandingPage();
      onboardingStore.dismissWorldPage();
    }

    // Check for pending import from generator onboarding funnel
    void seoImportService
      .checkAndHandlePendingImport()
      .then(handleImportResult);

    // Dismiss stale picker/notice if another browser tab completes or discards
    // the same pending draft.
    const stopCrossTabSync =
      subscribeCrossTabPendingImportClear(clearPendingImportUI);

    return stopCrossTabSync;
  });
</script>

{#if pendingVaultSelection}
  <PendingImportVaultPicker
    vaults={pendingVaultSelection.vaults}
    draftTitle={pendingVaultSelection.draftSummary.rootTitle}
    draftCount={pendingVaultSelection.draftSummary.count}
    isSubmitting={isPickerSubmitting}
    errorMessage={pickerErrorMessage}
    onSelectVault={selectVaultForPendingImport}
    onCancel={cancelVaultSelection}
  />
{/if}
{#if importFailed || pendingImportDeferredToPicker}
  <PendingImportNotice
    isRetrying={isRetryingImport}
    bind:primaryButtonRef={pendingImportPrimaryButton}
    message={pendingImportDeferredToPicker
      ? "Choose a vault to finish adding it, or discard it."
      : importErrorMessage}
    actionLabel={pendingImportDeferredToPicker ? "Choose vault" : "Retry"}
    onRetry={retryImport}
    onDiscard={discardImport}
  />
{/if}
