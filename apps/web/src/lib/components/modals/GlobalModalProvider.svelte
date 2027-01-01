<script lang="ts">
  import { browser } from "$app/env";
  import { helpStore } from "#lib/stores/help.svelte.js";
  import { page } from "$app/state";
  import { oracleShell } from "#lib/stores/oracle/shell-facade.svelte.js";
  import { searchStore } from "#lib/stores/search.svelte.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { loreMergeStore } from "#lib/stores/ui/lore-merge.svelte.js";
  import { guestChatUI } from "#lib/stores/ui/guest-chat-ui.svelte.js";
  import { reportPanelStore } from "#lib/stores/ui/report-panel.svelte.js";
  import { LAZY_DIALOGS, reportDialogLoadFailure } from "./lazy-dialogs";
  import { isHelpAssistantEnabled } from "#lib/config/help-assistant.js";

  let { isMobileMenuOpen = $bindable(false) }: { isMobileMenuOpen: boolean } =
    $props();
  const isLoginRoute = $derived(page.url.pathname === "/login");
  const isSpecialEnv =
    import.meta.env.DEV || import.meta.env.VITE_STAGING === "true";

  let hasOpenedLightbox = $state(false);

  // The two whose open state lives in this component.
  const localDialogs = {
    MobileMenu: { label: "the menu", close: () => (isMobileMenuOpen = false) },
    ZenImageLightbox: {
      label: "the image",
      close: () => {
        modalUIStore.closeLightbox();
        hasOpenedLightbox = false;
      },
    },
  };
  // Nobody opened these, so a failure to load them is only logged.
  const backgroundHosts = { DebugConsole: null, HelpAssistantHost: null };
  const dialogs = { ...LAZY_DIALOGS, ...localDialogs, ...backgroundHosts };

  const loadModal = async (
    loader: () => Promise<{ default: any }>,
    name: keyof typeof dialogs,
  ) => {
    try {
      const module = await loader();
      return module.default;
    } catch (err) {
      console.error(`[GlobalModalProvider] Failed to load ${name}:`, err);
      const dialog = dialogs[name];
      if (dialog) reportDialogLoadFailure(dialog);
      return null;
    }
  };

  let oracleWindowPromise = $state<Promise<any> | null>(null);
  let oracleWindowError = $state(false);

  function startLoadingOracleWindow() {
    oracleWindowError = false;
    oracleWindowPromise = import("#lib/components/oracle/OracleWindow.svelte")
      .then((module) => {
        if (!module?.default) {
          throw new Error("OracleWindow module missing default export");
        }
        return module.default;
      })
      .catch((err) => {
        console.error(
          "[GlobalModalProvider] Failed to load OracleWindow:",
          err,
        );
        oracleWindowError = true;
        return null;
      });
  }

  $effect(() => {
    if (!isLoginRoute && oracleShell.isOpen) {
      if (!oracleWindowPromise && !oracleWindowError) {
        startLoadingOracleWindow();
      }
    } else {
      oracleWindowPromise = null;
      oracleWindowError = false;
    }
  });

  $effect(() => {
    if (modalUIStore.lightbox.show) {
      hasOpenedLightbox = true;
    } else if (hasOpenedLightbox) {
      modalUIStore.closeLightbox();
    }
  });
</script>

<!-- fallow-ignore-next-line complexity -- This host intentionally composes independent lazy modal routes; the new route only adds one branch to the existing registry. -->
{#if searchStore.isOpen}
  {#await loadModal(() => import("#lib/components/search/SearchModal.svelte"), "SearchModal") then SearchModal}
    {#if SearchModal}
      <SearchModal />
    {/if}
  {/await}
{/if}

{#if onboardingStore.showChangelog}
  {#await loadModal(() => import("./ChangelogModal.svelte"), "ChangelogModal") then ChangelogModal}
    {#if ChangelogModal}
      <ChangelogModal />
    {/if}
  {/await}
{/if}

{#if !isLoginRoute}
  {#if oracleShell.isOpen}
    {#if oracleWindowError || oracleShell.loadError}
      <div
        role="alert"
        data-testid="oracle-window-load-error"
        class="fixed bottom-4 right-4 z-[90] flex max-w-sm items-center justify-between gap-3 rounded-xl border border-theme-border bg-theme-surface px-4 py-3 text-sm text-theme-text shadow-xl"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span
            class="icon-[lucide--alert-circle] h-4 w-4 shrink-0 text-theme-primary"
            aria-hidden="true"
          ></span>
          <span>Could not open Lore Oracle.</span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="oracle-window-retry"
            class="rounded-md border border-theme-text/75 bg-theme-surface px-2.5 py-1 text-xs font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            onclick={() => {
              void oracleShell.loadOracle().catch(() => {});
              startLoadingOracleWindow();
            }}
          >
            Retry
          </button>
          <button
            type="button"
            data-testid="oracle-window-close"
            class="rounded-md border border-theme-text/75 bg-theme-surface px-2.5 py-1 text-xs font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            onclick={() => oracleShell.close()}
          >
            Close
          </button>
        </div>
      </div>
    {:else if oracleWindowPromise}
      {#await oracleWindowPromise then OracleWindow}
        {#if OracleWindow}
          <OracleWindow />
        {/if}
      {/await}
    {/if}
  {/if}

  {#if browser}
    {#if modalUIStore.showSettings}
      {#await loadModal(() => import("#lib/components/settings/SettingsModal.svelte"), "SettingsModal") then SettingsModal}
        {#if SettingsModal}
          <SettingsModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showZenMode}
      {#await loadModal(() => import("./ZenModeModal.svelte"), "ZenModeModal") then ZenModeModal}
        {#if ZenModeModal}
          <ZenModeModal />
        {/if}
      {/await}
    {/if}

    {#if helpStore.activeTour}
      {#await loadModal(() => import("#lib/components/help/TourOverlay.svelte"), "TourOverlay") then TourOverlay}
        {#if TourOverlay}
          <TourOverlay />
        {/if}
      {/await}
    {/if}

    {#if isMobileMenuOpen}
      {#await loadModal(() => import("#lib/components/layout/MobileMenu.svelte"), "MobileMenu") then MobileMenu}
        {#if MobileMenu}
          <MobileMenu bind:isOpen={isMobileMenuOpen} />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showMobileCreateSheet}
      {#await loadModal(() => import("./MobileCreateEntitySheet.svelte"), "MobileCreateEntitySheet") then MobileCreateEntitySheet}
        {#if MobileCreateEntitySheet}
          <MobileCreateEntitySheet />
        {/if}
      {/await}
    {/if}

    {#if loreMergeStore.dialog.open}
      {#await loadModal(() => import("./LoreMergeModal.svelte"), "LoreMergeModal") then LoreMergeModal}
        {#if LoreMergeModal}
          <LoreMergeModal />
        {/if}
      {/await}
    {/if}

    {#if notificationStore.confirmationDialog.open}
      {#await loadModal(() => import("./ConfirmationModal.svelte"), "ConfirmationModal") then ConfirmationModal}
        {#if ConfirmationModal}
          <ConfirmationModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.mergeDialog.open}
      {#await loadModal(() => import("#lib/components/dialogs/MergeNodesDialog.svelte"), "MergeNodesDialog") then MergeNodesDialog}
        {#if MergeNodesDialog}
          <MergeNodesDialog
            isOpen={modalUIStore.mergeDialog.open}
            sourceNodeIds={modalUIStore.mergeDialog.sourceIds}
            onClose={() => modalUIStore.closeMergeDialog()}
          />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.bulkLabelDialog.open}
      {#await loadModal(() => import("#lib/components/dialogs/BulkLabelDialog.svelte"), "BulkLabelDialog") then BulkLabelDialog}
        {#if BulkLabelDialog}
          <BulkLabelDialog
            isOpen={modalUIStore.bulkLabelDialog.open}
            entityIds={modalUIStore.bulkLabelDialog.entityIds}
            onClose={() => modalUIStore.closeBulkLabelDialog()}
          />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showDiceModal}
      {#await loadModal(() => import("#lib/components/dice/DiceModal.svelte"), "DiceModal") then DiceModal}
        {#if DiceModal}
          <DiceModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showCanvasSelector}
      {#await loadModal(() => import("#lib/components/canvas/CanvasSelectionModal.svelte"), "CanvasSelectionModal") then CanvasSelectionModal}
        {#if CanvasSelectionModal}
          <CanvasSelectionModal />
        {/if}
      {/await}
    {/if}

    {#if reportPanelStore.request}
      {#await loadModal(() => import("#lib/components/reports/ReportPanel.svelte"), "ReportPanel") then ReportPanel}
        {#if ReportPanel && reportPanelStore.request}
          <ReportPanel
            input={reportPanelStore.request.input}
            source={reportPanelStore.request.source}
            defaultTitle={reportPanelStore.request.defaultTitle}
            rescope={reportPanelStore.request.rescope}
            onclose={() => reportPanelStore.close()}
          />
        {/if}
      {/await}
    {/if}

    {#if isSpecialEnv}
      {#await loadModal(() => import("#lib/components/debug/DebugConsole.svelte"), "DebugConsole") then DebugConsole}
        {#if DebugConsole}
          <DebugConsole />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.soundBite?.show}
      {#await loadModal(() => import("#lib/components/modals/SoundBiteModal.svelte"), "SoundBiteModal") then SoundBiteModal}
        {#if SoundBiteModal}
          <SoundBiteModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.relatedEntityDialog.open}
      {#await loadModal(() => import("#lib/components/entity-detail/RelatedEntityModal.svelte"), "RelatedEntityModal") then RelatedEntityModal}
        {#if RelatedEntityModal}
          <RelatedEntityModal
            isOpen={modalUIStore.relatedEntityDialog.open}
            sourceEntityId={modalUIStore.relatedEntityDialog.sourceEntityId}
            onClose={() => modalUIStore.closeRelatedEntityDialog()}
          />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.parentPickerDialog.open}
      {#await loadModal(() => import("#lib/components/entity-detail/ParentPickerModal.svelte"), "ParentPickerModal") then ParentPickerModal}
        {#if ParentPickerModal}
          <ParentPickerModal
            isOpen={modalUIStore.parentPickerDialog.open}
            entityId={modalUIStore.parentPickerDialog.entityId}
            onClose={() => modalUIStore.closeParentPicker()}
          />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showVaultSwitcher}
      {#await loadModal(() => import("#lib/components/vaults/VaultSwitcherModal.svelte"), "VaultSwitcherModal") then VaultSwitcherModal}
        {#if VaultSwitcherModal}
          <VaultSwitcherModal
            onClose={() => modalUIStore.closeVaultSwitcher()}
          />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.vaultThemePrompt.open}
      {#await loadModal(() => import("#lib/components/vaults/VaultThemePromptModal.svelte"), "VaultThemePromptModal") then VaultThemePromptModal}
        {#if VaultThemePromptModal}
          <VaultThemePromptModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showShare}
      {#await loadModal(() => import("#lib/components/ShareModal.svelte"), "ShareModal") then ShareModal}
        {#if ShareModal}
          <ShareModal close={() => modalUIStore.closeShare()} />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.imagePromptReview.open}
      {#await loadModal(() => import("./ImagePromptReviewModal.svelte"), "ImagePromptReviewModal") then ImagePromptReviewModal}
        {#if ImagePromptReviewModal}
          <ImagePromptReviewModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.revisionDialog.open}
      {#await loadModal(() => import("./RevisionInstructionModal.svelte"), "RevisionInstructionModal") then RevisionInstructionModal}
        {#if RevisionInstructionModal}
          <RevisionInstructionModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.imageTransferDialog?.open}
      {#await loadModal(() => import("./ImageTransferModal.svelte"), "ImageTransferModal") then ImageTransferModal}
        {#if ImageTransferModal}
          <ImageTransferModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showChatConnect}
      {#await loadModal(() => import("./ChatConnectModal.svelte"), "ChatConnectModal") then ChatConnectModal}
        {#if ChatConnectModal}
          <ChatConnectModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.generatorWorkflow.open}
      {#await loadModal(() => import("#lib/components/generators/CampaignGeneratorModal.svelte"), "CampaignGeneratorModal") then CampaignGeneratorModal}
        {#if CampaignGeneratorModal}
          <CampaignGeneratorModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.statBlockImport.open}
      {#await loadModal(() => import("#lib/components/stats/import/StatBlockImportModal.svelte"), "StatBlockImportModal") then StatBlockImportModal}
        {#if StatBlockImportModal}
          <StatBlockImportModal
            entityId={modalUIStore.statBlockImport.entityId}
            onClose={() => modalUIStore.closeStatBlockImport()}
            onOpenExisting={(id: string) => modalUIStore.openZenMode(id)}
          />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showIntentCreateMenu}
      {#await loadModal(() => import("#lib/components/guided/IntentCreateModal.svelte"), "IntentCreateModal") then IntentCreateModal}
        {#if IntentCreateModal}
          <IntentCreateModal />
        {/if}
      {/await}
    {/if}

    {#if modalUIStore.showQuickStartModal}
      {#await loadModal(() => import("#lib/components/guided/QuickStartModal.svelte"), "QuickStartModal") then QuickStartModal}
        {#if QuickStartModal}
          <QuickStartModal
            onClose={() => modalUIStore.closeQuickStartModal()}
          />
        {/if}
      {/await}
    {/if}

    <!-- Global Image Lightbox -->
    {#if modalUIStore.showPrepare}
      {#await loadModal(() => import("#lib/components/layout/PrepareHub.svelte"), "PrepareHub") then PrepareHub}
        {#if PrepareHub}
          <PrepareHub />
        {/if}
      {/await}
    {/if}
    {#if modalUIStore.showUtilities}
      {#await loadModal(() => import("#lib/components/layout/UtilitiesList.svelte"), "UtilitiesList") then UtilitiesList}
        {#if UtilitiesList}
          <UtilitiesList />
        {/if}
      {/await}
    {/if}
    {#if hasOpenedLightbox}
      {#await loadModal(() => import("#lib/components/zen/ZenImageLightbox.svelte"), "ZenImageLightbox") then ZenImageLightbox}
        {#if ZenImageLightbox}
          <ZenImageLightbox
            bind:show={modalUIStore.lightbox.show}
            imageUrl={modalUIStore.lightbox.imageUrl}
            title={modalUIStore.lightbox.title}
          />
        {/if}
      {/await}
    {/if}

    <!-- Presentation Template Manager -->
    {#if modalUIStore.activePresentationManagerSchema}
      {#await loadModal(() => import("#lib/components/stats/presentation/PresentationTemplateManager.svelte"), "PresentationTemplateManager") then PresentationTemplateManager}
        {#if PresentationTemplateManager}
          <PresentationTemplateManager
            schema={modalUIStore.activePresentationManagerSchema}
            onClose={() =>
              (modalUIStore.activePresentationManagerSchema = null)}
          />
        {/if}
      {/await}
    {/if}

    <!-- Presentation Template Editor -->
    {#if modalUIStore.presentationEditorState?.open && modalUIStore.presentationEditorState?.schema}
      {#await loadModal(() => import("#lib/components/stats/presentation/PresentationTemplateEditor.svelte"), "PresentationTemplateEditor") then PresentationTemplateEditor}
        {#if PresentationTemplateEditor}
          <PresentationTemplateEditor
            schema={modalUIStore.presentationEditorState.schema}
            template={modalUIStore.presentationEditorState.template}
            duplicate={modalUIStore.presentationEditorState.duplicate}
            onClose={() => (modalUIStore.presentationEditorState.open = false)}
          />
        {/if}
      {/await}
    {/if}

    <!-- Silhouette Picker Modal -->
    {#if modalUIStore.silhouettePickerState?.open}
      {#await loadModal(() => import("./SilhouettePickerModal.svelte"), "SilhouettePickerModal") then SilhouettePickerModal}
        {#if SilhouettePickerModal}
          <SilhouettePickerModal />
        {/if}
      {/await}
    {/if}

    <!-- Portrait Picker Modal -->
    {#if modalUIStore.portraitPickerState?.open}
      {#await loadModal(() => import("./PortraitPickerModal.svelte"), "PortraitPickerModal") then PortraitPickerModal}
        {#if PortraitPickerModal}
          <PortraitPickerModal />
        {/if}
      {/await}
    {/if}

    <!-- Guest Character Chat Modal -->
    {#if guestChatUI.showChatModal}
      {#await loadModal(() => import("#lib/components/modals/GuestChatModal.svelte"), "GuestChatModal") then GuestChatModal}
        {#if GuestChatModal}
          <GuestChatModal />
        {/if}
      {/await}
    {/if}

    <!-- Contextual help assistant (#3427). Loaded only when the flag is on, so
         with it off none of the help code is downloaded. -->
    {#if isHelpAssistantEnabled()}
      {#await loadModal(() => import("#lib/components/help-assistant/HelpAssistantHost.svelte"), "HelpAssistantHost") then HelpAssistantHost}
        {#if HelpAssistantHost}
          <HelpAssistantHost />
        {/if}
      {/await}
    {/if}
  {/if}
{/if}
