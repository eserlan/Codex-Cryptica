<script lang="ts">
  import { onMount, tick, type Component } from "svelte";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { handoffAfterPublicImport } from "#lib/app/onboarding/public-import-handoff.js";
  import {
    seoImportService,
    type PendingImportResult,
    type VaultPickerOption,
  } from "#lib/services/seo/import-handler.js";
  import {
    readPendingAdventureChoices,
    writePendingAdventureChoices,
    type PendingAdventureChoices,
  } from "#lib/services/seo/pending-adventure-handoff.js";
  import type { PendingAdventureMaterialiseChoices } from "#lib/services/seo/pending-adventure-materialise.js";
  import type { OneShotMaterialiseOutcome } from "#lib/services/generators/one-shot-materialise-types.js";
  import type { MaterialiserEntitySnapshot } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
  import {
    PENDING_IMPORT_KEY,
    subscribeCrossTabPendingImportClear,
  } from "#lib/services/seo/pending-import-claim.js";
  import { readPendingStorageSafe } from "#lib/services/seo/storage-errors.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { postImportContextStore } from "#lib/stores/ui/post-import-context.svelte.js";
  import PendingImportNotice from "#lib/components/PendingImportNotice.svelte";
  import PendingImportVaultPicker from "#lib/components/PendingImportVaultPicker.svelte";
  import type { PendingAdventureConfirmation } from "./pending-adventure-import-runner.js";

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

  let pendingAdventureConfirmation =
    $state<PendingAdventureConfirmation | null>(null);
  let initialAdventureChoices = $state<PendingAdventureChoices | null>(null);
  let deferredAdventurePackageId = $state<string | null>(null);
  let pendingAdventureDeferred = $state(false);
  let isImportingAdventure = $state(false);
  let adventureSaveError = $state<string | null>(null);
  let adventureCompletionView = $state<{
    confirmation: PendingAdventureConfirmation;
    outcome: OneShotMaterialiseOutcome;
  } | null>(null);
  let frozenVaultEntities = $state.raw<
    Record<string, MaterialiserEntitySnapshot> | undefined
  >(undefined);
  let LoadedAdventureModal = $state<Component<any> | null>(null);
  let adventureModalLoadToken = 0;

  const activeAdventureConfirmation = $derived(
    pendingAdventureConfirmation ??
      adventureCompletionView?.confirmation ??
      null,
  );
  const modalVaultEntities = $derived(
    isImportingAdventure
      ? frozenVaultEntities
      : (vault.entities as Record<string, MaterialiserEntitySnapshot>),
  );
  const isPickerOpen = $derived(
    !!pendingVaultSelection ||
      !!pendingAdventureConfirmation ||
      !!adventureCompletionView,
  );
  const noticeState = $derived.by(() => {
    if (pendingImportDeferredToPicker) {
      return {
        message: "Choose a vault to finish adding it, or discard it.",
        actionLabel: "Choose vault",
      };
    }
    if (pendingAdventureDeferred) {
      return {
        message:
          "Your adventure draft is saved in this browser. Review and import it when you're ready, or discard it.",
        actionLabel: "Review & import",
      };
    }
    if (importFailed) {
      return { message: importErrorMessage, actionLabel: "Retry" };
    }
    return null;
  });

  $effect(() => {
    onPickerOpenChange(isPickerOpen);
  });

  function clearPreCompletionState() {
    importFailed = false;
    importErrorMessage = null;
    pendingVaultSelection = null;
    pendingImportDeferredToPicker = false;
    pickerErrorMessage = null;
    pendingAdventureConfirmation = null;
    initialAdventureChoices = null;
    deferredAdventurePackageId = null;
    pendingAdventureDeferred = false;
    adventureSaveError = null;
    adventureModalLoadToken += 1;
    if (onboardingStore.publicImportHandoff === "pending") {
      onboardingStore.publicImportHandoff = null;
    }
  }

  function clearPendingImportUI() {
    clearPreCompletionState();
    adventureCompletionView = null;
  }

  async function ensureAdventureModalLoaded() {
    if (LoadedAdventureModal) return;
    const token = ++adventureModalLoadToken;
    try {
      const mod =
        await import("#lib/components/PendingAdventureImportModal.svelte");
      if (token === adventureModalLoadToken) {
        LoadedAdventureModal = mod.default;
      }
    } catch (err) {
      console.error("Failed to load adventure import modal:", err);
      if (token !== adventureModalLoadToken) return;
      pendingAdventureConfirmation = null;
      importFailed = true;
      importErrorMessage =
        "Couldn't open the adventure import review. Please retry.";
    }
  }

  function handleImportResult(result: PendingImportResult) {
    importFailed = result.status === "failed";
    importErrorMessage = result.status === "failed" ? result.message : null;
    pendingVaultSelection =
      result.status === "needs_vault_selection"
        ? { vaults: result.vaults, draftSummary: result.draftSummary }
        : null;
    pendingImportDeferredToPicker = false;
    pickerErrorMessage = null;
    pendingAdventureDeferred = false;

    if (result.status === "needs_adventure_confirmation") {
      adventureCompletionView = null;
      adventureSaveError = null;
      initialAdventureChoices = readPendingAdventureChoices(
        result.envelope.packageId,
      );
      deferredAdventurePackageId = result.envelope.packageId;
      pendingAdventureConfirmation = result;
      void ensureAdventureModalLoaded();
    } else {
      pendingAdventureConfirmation = null;
      initialAdventureChoices = null;
      deferredAdventurePackageId = null;
    }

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
        result.message ||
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

  async function switchAdventureTargetVault(vaultId: string) {
    if (!pendingAdventureConfirmation) return;
    const result = await seoImportService.checkAndHandlePendingImport({
      targetVaultId: vaultId,
      isRetry: true,
    });
    if (result.status === "failed") throw new Error(result.message);
    if (result.status === "needs_adventure_confirmation") {
      pendingAdventureConfirmation = result;
      adventureSaveError = null;
      return;
    }
    handleImportResult(result);
  }

  function handleAdventureChoicesChange(choices: PendingAdventureChoices) {
    const pkgId = pendingAdventureConfirmation?.envelope.packageId;
    if (pkgId) writePendingAdventureChoices(pkgId, choices);
  }

  const runnerDeps = {
    vaultStore: vault as never,
    executeClaimed: <T>(
      fp: string,
      pkgId: string,
      run: (
        assertOwned: () => boolean,
        signal?: AbortSignal,
        registerRollback?: (rollback: (value: T) => Promise<void>) => void,
      ) => Promise<T>,
    ) => seoImportService.executeClaimedPendingAdventure(fp, pkgId, run),
  };

  function recordImportedAdventure(
    confirmation: PendingAdventureConfirmation,
    entityId: string,
    importedCount: number,
    isFirstRunVault: boolean,
  ) {
    onboardingStore.dismissLandingPage();
    onboardingStore.dismissWorldPage();
    onboardingStore.publicImportHandoff = null;
    postImportContextStore.recordImport({
      entityId,
      vaultId: vault.activeVaultId ?? null,
      sourceGeneratorType: confirmation.envelope.sourceGeneratorType,
      importedCount,
      isFirstRunVault,
    });
  }

  function surfaceAdventureSaveError(message: string) {
    adventureSaveError = message;
    if (!pendingAdventureConfirmation) {
      notificationStore.notify(message, "error");
    }
  }

  async function confirmAdventureImport(
    choices: PendingAdventureMaterialiseChoices,
  ) {
    if (!pendingAdventureConfirmation || isImportingAdventure) return;
    const confirmation = pendingAdventureConfirmation;
    isImportingAdventure = true;
    adventureSaveError = null;
    frozenVaultEntities = vault.entities as Record<
      string,
      MaterialiserEntitySnapshot
    >;
    try {
      const { runClaimedAdventureImport } =
        await import("./pending-adventure-import-runner.js");
      const res = await runClaimedAdventureImport(
        confirmation,
        choices,
        runnerDeps,
      );
      if (res.status === "error") {
        surfaceAdventureSaveError(res.message);
        return;
      }
      recordImportedAdventure(
        confirmation,
        res.outcome.rootEntityId,
        res.outcome.createdCount,
        res.isFirstRunVault,
      );
      pendingAdventureConfirmation = null;
      deferredAdventurePackageId = null;
      adventureCompletionView = { confirmation, outcome: res.outcome };
      notificationStore.notify(
        `Saved "${res.outcome.rootTitle}" (${res.outcome.createdCount} entries) to ${res.vaultName}`,
        "success",
      );
    } finally {
      isImportingAdventure = false;
    }
  }

  async function saveFallbackSingleNote() {
    const confirmation = pendingAdventureConfirmation;
    const draft = confirmation?.envelope.fallbackDraft;
    if (!confirmation || !draft || isImportingAdventure) return;
    isImportingAdventure = true;
    adventureSaveError = null;
    try {
      const { runClaimedFallbackNoteSave } =
        await import("./pending-adventure-import-runner.js");
      const res = await runClaimedFallbackNoteSave(
        confirmation,
        draft,
        runnerDeps,
      );
      if (res.status === "error") {
        surfaceAdventureSaveError(res.message);
        return;
      }
      recordImportedAdventure(
        confirmation,
        res.entityId,
        1,
        res.isFirstRunVault,
      );
      clearPendingImportUI();
      notificationStore.notify(
        `Added "${res.title}" to ${res.vaultName}`,
        "success",
      );
    } finally {
      isImportingAdventure = false;
    }
  }

  async function keepAdventureForLater() {
    if (isImportingAdventure || !pendingAdventureConfirmation) return;
    deferredAdventurePackageId =
      pendingAdventureConfirmation.envelope.packageId;
    pendingAdventureConfirmation = null;
    adventureSaveError = null;
    pendingAdventureDeferred = true;
    onboardingStore.publicImportHandoff = "pending";
    await tick();
    pendingImportPrimaryButton?.focus();
  }

  async function retryImport() {
    isRetryingImport = true;
    onboardingStore.publicImportHandoff = "pending";
    const savedChoices = deferredAdventurePackageId
      ? readPendingAdventureChoices(deferredAdventurePackageId)
      : null;
    try {
      handleImportResult(
        await seoImportService.checkAndHandlePendingImport({
          ...(savedChoices?.targetVaultId
            ? { targetVaultId: savedChoices.targetVaultId }
            : {}),
          isRetry: true,
        }),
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
    if (readPendingStorageSafe(PENDING_IMPORT_KEY)) {
      onboardingStore.publicImportHandoff = "pending";
      onboardingStore.dismissLandingPage();
      onboardingStore.dismissWorldPage();
    }
    void seoImportService
      .checkAndHandlePendingImport()
      .then(handleImportResult);
    return subscribeCrossTabPendingImportClear(() => clearPreCompletionState());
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
{#if LoadedAdventureModal && activeAdventureConfirmation}
  <LoadedAdventureModal
    envelope={activeAdventureConfirmation.envelope}
    vaults={activeAdventureConfirmation.vaults}
    activeVaultId={activeAdventureConfirmation.activeVaultId}
    activeVaultName={activeAdventureConfirmation.activeVaultName}
    vaultEntities={modalVaultEntities}
    initialChoices={initialAdventureChoices}
    busy={isImportingAdventure}
    saveError={adventureSaveError}
    completionOutcome={adventureCompletionView?.outcome ?? null}
    onSwitchVault={switchAdventureTargetVault}
    onChoicesChange={handleAdventureChoicesChange}
    onImport={confirmAdventureImport}
    onFallbackSave={activeAdventureConfirmation.envelope.fallbackDraft
      ? saveFallbackSingleNote
      : undefined}
    onKeepForLater={keepAdventureForLater}
    onDiscard={discardImport}
    onCloseCompleted={() => {
      adventureCompletionView = null;
    }}
  />
{/if}
{#if noticeState}
  <PendingImportNotice
    isRetrying={isRetryingImport}
    bind:primaryButtonRef={pendingImportPrimaryButton}
    message={noticeState.message}
    actionLabel={noticeState.actionLabel}
    onRetry={retryImport}
    onDiscard={discardImport}
  />
{/if}
