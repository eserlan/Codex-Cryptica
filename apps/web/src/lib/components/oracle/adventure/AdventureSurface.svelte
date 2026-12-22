<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import { oracle } from "#lib/stores/oracle.svelte.js";
  import { calendarStore } from "#lib/stores/calendar.svelte.js";
  import AdventureEntryFlow from "./AdventureEntryFlow.svelte";
  import AdventureArchive from "./AdventureArchive.svelte";
  import { AdventureImportController } from "./adventure-import.svelte.js";
  import { AdventurePackageLibrary } from "./adventure-package-library.svelte.js";
  import {
    createAdventurePendingPackageController,
    type AdventurePendingPackageController,
  } from "./adventure-pending-package.svelte.js";
  import { AdventureStartDraft } from "./adventure-start-draft.svelte.js";
  import { AdventureWorldEntry } from "./adventure-world-entry.svelte.js";
  import { AdventureRumourActions } from "./adventure-rumour-actions.svelte.js";
  import AdventureFocusPlay from "./AdventureFocusPlay.svelte";
  import AdventurePackageHandoffConflict from "./AdventurePackageHandoffConflict.svelte";
  import AdventurePromoteToVaultDialog from "./AdventurePromoteToVaultDialog.svelte";
  import AdventureRumourConflict from "./AdventureRumourConflict.svelte";
  import type {
    VaultPromotionDeps,
    VaultPromotionResult,
  } from "#lib/services/adventure/adventure-vault-promotion.js";
  import { adventurePackageRepository } from "#lib/services/adventure/adventure-package-storage.js";
  import { configureAdventureSurfaceRuntime } from "./adventure-surface-runtime.js";
  import { isEntityHidden } from "#lib/services/adventure/adventure-context-service.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { adventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
  import { AdventureSurfacePromotion } from "./adventure-surface-promotion.js";
  import { adventurePromotionSettings } from "#lib/stores/ui/adventure-promotion-settings.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { rumourAdventureHandoff } from "#lib/stores/oracle/rumour-adventure-handoff.svelte.js";
  import { characterChoices } from "#lib/services/solo-characters.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { isVaultReadyForGenerators } from "#lib/stores/vault/readiness.js";
  import { ensureAdventureBackupChangeListener } from "#lib/app/init/cloud-backup-config.js";
  import { basePath } from "#lib/utils/base-path.js";
  import type { SoloSessionIdentity } from "#lib/components/solo/solo-adventure-eligibility.js";
  import {
    executeReturnToSolo,
    isSoloSessionInLibrary,
  } from "#lib/components/solo/solo-full-gm-handoff.js";

  let {
    onCreatureImportBusyChange = () => {},
    targetSession = null,
    fromSolo = false,
    skipAutoResumeRoll = false,
    vaultSwitchError = null,
    onNavigateToSolo,
  }: {
    onCreatureImportBusyChange?: (busy: boolean) => void;
    targetSession?: SoloSessionIdentity | null;
    fromSolo?: boolean;
    skipAutoResumeRoll?: boolean;
    vaultSwitchError?: string | null;
    onNavigateToSolo?: (url: string) => void | Promise<void>;
  } = $props();

  let vaultId = $derived(oracle.vault.activeVaultId ?? "default");
  let adventure = $state<AdventureManager | null>(null);
  let managerLoadError = $state(false);
  const selectedRumour = $derived(rumourAdventureHandoff.forVault(vaultId));
  const characters = $derived(
    characterChoices(oracle.vault.entities, isEntityHidden),
  );
  const locations = $derived(
    oracle.vault.allEntities
      .filter((entity) => entity.type === "location" && !isEntityHidden(entity))
      .map((entity) => ({ id: entity.id, name: entity.title })),
  );
  const canDiscover = $derived(
    isVaultReadyForGenerators(vault) && !vault.isGuest,
  );
  const canImport = $derived(canDiscover);
  const draft = new AdventureStartDraft();
  let worldEntry = $state.raw<AdventureWorldEntry | null>(null);
  let rumours = $state.raw<AdventureRumourActions | null>(null);
  let imports = $state.raw<AdventureImportController | null>(null);
  let library = $state.raw<AdventurePackageLibrary | null>(null);
  let pendingPackages = $state.raw<AdventurePendingPackageController | null>(
    null,
  );
  let promotions = $state.raw<AdventureSurfacePromotion | null>(null);
  let promoteDialogOpen = $state(false);
  let promoteDialogTrigger = $state<HTMLElement | null>(null);
  let returningToSolo = $state(false);
  let consumedTargetKey: string | null = null;

  const canReturnToSolo = $derived(
    !vault.isGuest &&
      Boolean(adventure?.session) &&
      (Boolean(fromSolo) ||
        isSoloSessionInLibrary(adventure!.session!.vaultId)),
  );

  async function handleReturnToSolo(): Promise<void> {
    if (!adventure || returningToSolo) return;
    returningToSolo = true;
    try {
      const result = await executeReturnToSolo({
        manager: adventure,
        base: basePath(),
        navigate:
          onNavigateToSolo ?? ((url: string) => window.location.assign(url)),
      });
      if (!result.ok && result.error) {
        notificationStore.notify(result.error, "error");
      }
    } finally {
      returningToSolo = false;
    }
  }

  const promoteReadOnly = $derived(
    !oracle.vault.isInitialized || vault.isGuest,
  );
  const promoteReadOnlyReason = $derived(
    vault.isGuest
      ? "Guest mode is read-only. Sign in or open a local Vault to save adventure notes."
      : "Open or initialise a Vault before saving adventure notes.",
  );

  function openPromoteDialog(): void {
    promoteDialogTrigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    promoteDialogOpen = true;
  }

  function closePromoteDialog(): void {
    promoteDialogOpen = false;
    promoteDialogTrigger?.focus?.();
    promoteDialogTrigger = null;
  }

  function createPromoteDeps(
    manager: AdventureManager,
    sessionId: string,
    activeVaultId: string | null | undefined,
  ): VaultPromotionDeps {
    return {
      isCurrent: () =>
        manager.session?.id === sessionId &&
        oracle.vault.activeVaultId === activeVaultId,
      getEntities: () => oracle.vault.allEntities,
      createEntity: (type, title, data) =>
        oracle.vault.createEntity(type, title, data),
      updateEntity: (id, data) => oracle.vault.updateEntity(id, data),
      linkPlaceRecord: (name, recordId) =>
        manager.linkPlaceRecord(name, recordId),
      linkPersonRecord: (personId, recordId) =>
        manager.linkPersonRecord(personId, recordId),
    };
  }

  function handlePromoteCompleted(result: VaultPromotionResult): void {
    const total = result.created + result.merged;
    if (total > 0 && result.failed.length === 0 && !result.interrupted) {
      notificationStore.notify(
        `Saved ${total} ${total === 1 ? "item" : "items"} to your Vault.`,
        "success",
      );
    }
  }

  function configureManager(manager: AdventureManager) {
    worldEntry = new AdventureWorldEntry({
      manager,
      getVaultId: () => vaultId,
      getEntities: () => oracle.vault.allEntities,
      getCharacters: () => characters,
      getLocations: () => locations,
      getCalendar: () => calendarStore.config,
      getPrecheck: () => ({
        aiDisabled: discoveryPolicyStore.aiDisabled,
        online: typeof navigator === "undefined" || navigator.onLine,
      }),
      onReview: () => {
        draft.approach = "preview";
      },
      onStarted: () => {
        draft.approach = "choose";
      },
    });
    rumours = new AdventureRumourActions({
      manager,
      handoff: rumourAdventureHandoff,
      draft,
      getVaultId: () => vaultId,
      openGenerator: (id) => modalUIStore.openIntentGeneratorWorkflow(id),
    });
    imports = new AdventureImportController({
      getVaultId: () => oracle.vault.activeVaultId ?? "default",
      canImport: () => canImport,
      isGuest: () => vault.isGuest,
      saveApproved: (id, pkg) =>
        adventurePackageRepository.saveApprovedJson(id, pkg),
      listApproved: (id) =>
        adventurePackageRepository.listApproved?.(id) ?? Promise.resolve([]),
      notify: (message) => notificationStore.notify(message, "success"),
      onReview: () => {
        draft.approach = "import-review";
      },
      onCancel: () => {
        draft.approach = "choose";
      },
      onApproved: (id) => {
        void library?.refresh(id);
      },
    });
    library = new AdventurePackageLibrary({
      getVaultId: () => vaultId,
      isReady: () => oracle.vault.isInitialized,
      isGuest: () => vault.isGuest,
      listPackages: (id) =>
        adventurePackageRepository.listApproved?.(id) ?? Promise.resolve([]),
      listSessions: (id) => adventureSessionRepository.list(id),
      open: (id, sessionId) => manager.open(id, sessionId),
      resumeArchived: (id, sessionId) => manager.resumeArchived(id, sessionId),
      removeApproved: (id, hash, pinnedHashes) =>
        adventurePackageRepository.removeApproved(id, hash, pinnedHashes),
    });
    pendingPackages = createAdventurePendingPackageController({
      getManager: () => adventure,
      getVaultId: () => vaultId,
      isGuest: () => vault.isGuest,
      isMounted: () => surfaceMounted,
      saveApprovedJson: (id, pkg) =>
        adventurePackageRepository.saveApprovedJson(id, pkg),
      loadStoredPackage: (id, hash) =>
        adventurePackageRepository.loadStored(id, hash),
      refreshLibrary: (id) => library?.refresh(id),
      draft,
      notify: (message, level) => notificationStore.notify(message, level),
    });
    promotions = new AdventureSurfacePromotion({
      getSession: () => manager.session,
      getVaultId: () => oracle.vault.activeVaultId,
      getEntities: () => oracle.vault.allEntities,
      isReady: () => oracle.vault.isInitialized,
      isAutoPromote: () => adventurePromotionSettings.autoPromote,
      createEntity: (type, title, data) =>
        oracle.vault.createEntity(type, title, data),
      linkPlaceRecord: (name, recordId) =>
        manager.linkPlaceRecord(name, recordId),
      updateEntityLore: (id, lore) => oracle.vault.updateEntity(id, { lore }),
      notify: (message, level) => notificationStore.notify(message, level),
    });
    configureAdventureSurfaceRuntime(oracle.vault, manager, {
      getCalendar: () => calendarStore.getSnapshot().config,
      getRumourPolicy: () => ({
        isEnabled: oracle.isEnabled,
        isAvailable: !vault.isGuest,
      }),
      getTheme: () => themeStore.worldThemeId ?? "workspace",
    });
    adventure = manager;
  }

  let surfaceMounted = true;
  async function loadManager() {
    managerLoadError = false;
    try {
      const activeVaultId = oracle.vault.activeVaultId;
      if (activeVaultId) {
        try {
          await ensureAdventureBackupChangeListener(activeVaultId);
        } catch {
          // Optional cloud backup setup must never block local Adventure play.
        }
      }
      const manager = await oracle.loadAdventureManager();
      if (surfaceMounted) configureManager(manager);
    } catch {
      if (surfaceMounted) managerLoadError = true;
    }
  }
  onMount(() => {
    surfaceMounted = true;
    void loadManager();
    return () => {
      surfaceMounted = false;
      imports?.destroy();
      pendingPackages?.reset();
    };
  });
  let previousVaultId: string | null = null;
  let restoringActiveAdventure = $state(true);
  let activeRestoreRequest = 0;

  // Never carry an unsaved character or premise draft between vaults.
  $effect(() => {
    const currentVaultId = vaultId;
    if (!adventure) return;
    if (previousVaultId === null) worldEntry?.reset(currentVaultId);
    if (previousVaultId !== null && previousVaultId !== currentVaultId) {
      draft.reset();
      pendingPackages?.reset();
      worldEntry?.reset(currentVaultId);
      imports?.reset();
      library?.reset();
    }
    previousVaultId = currentVaultId;
  });

  function discoverAdventure(): void {
    if (!canDiscover) return;
    modalUIStore.openIntentGeneratorWorkflow("rumour");
  }

  $effect(() => {
    const currentVaultId = vaultId;
    const ready = oracle.vault.isInitialized;
    const hasSession = Boolean(adventure?.session);
    if (!ready || hasSession || vault.isGuest) return;
    if (library) void untrack(() => library!.refresh(currentVaultId));
  });

  $effect(() => {
    draft.prefillRumour(selectedRumour);
  });

  let existingEntityTitles = $derived(
    oracle.vault.allEntities.map((entity) => entity.title),
  );
  $effect(() => {
    if (!adventure || !promotions) return;
    void promotions.autoPromote(existingEntityTitles);
    void promotions.syncContested();
  });

  function notifyRestoreError(error: unknown): void {
    notificationStore.notify(
      error instanceof Error
        ? `Unable to open active adventure: ${error.message}`
        : "Unable to open the active adventure.",
      "error",
    );
  }

  function restoreSessionForVault(
    manager: AdventureManager,
    currentVaultId: string,
    target: SoloSessionIdentity | null,
    request: number,
    skipRollAutoResume: boolean,
  ): void {
    const targetKey = target ? `${target.vaultId}:${target.sessionId}` : null;
    const openTargeted =
      Boolean(target && target.vaultId === currentVaultId) &&
      consumedTargetKey !== targetKey;
    const task = openTargeted
      ? (() => {
          consumedTargetKey = targetKey;
          return manager.switchTo(currentVaultId, target!.sessionId, {
            autoResumeRecordedRoll: !skipRollAutoResume,
          });
        })()
      : manager.openActive(currentVaultId);
    void untrack(() => task)
      .catch(notifyRestoreError)
      .finally(() => {
        if (request === activeRestoreRequest) restoringActiveAdventure = false;
      });
  }

  $effect(() => {
    const currentVaultId = vaultId;
    const target = targetSession;
    const switchErr = vaultSwitchError;
    const skipRollAutoResume = skipAutoResumeRoll;
    const isGuest = vault.isGuest;
    // On a reload the Vault's storage handle does not exist until it has
    // finished initialising; an earlier lookup reports "no adventures" and the
    // start screen would win. Wait, then this effect re-runs.
    const vaultReady = oracle.vault.isInitialized;
    const request = ++activeRestoreRequest;
    if (target && (isGuest || switchErr)) {
      restoringActiveAdventure = false;
      return;
    }
    restoringActiveAdventure = true;
    if (!vaultReady || !adventure) return;
    if (target && target.vaultId !== currentVaultId) return;
    untrack(() =>
      restoreSessionForVault(
        adventure!,
        currentVaultId,
        target,
        request,
        skipRollAutoResume,
      ),
    );
  });

  $effect(() => {
    if (
      !adventure ||
      !oracle.vault.isInitialized ||
      restoringActiveAdventure ||
      !pendingPackages
    )
      return;
    void vaultId;
    void untrack(() => pendingPackages!.checkAndConsume());
  });
</script>

{#snippet pendingPackageNotice(manager: AdventureManager)}
  {#if pendingPackages?.notice}
    <AdventurePackageHandoffConflict
      notice={pendingPackages.notice}
      readOnly={manager.readOnly}
      archiving={pendingPackages.archiving}
      conflictError={pendingPackages.conflictError}
      onExport={() => pendingPackages?.exportStagedPackage()}
      onDismiss={() => pendingPackages?.dismissNotice()}
      onRetry={() => void pendingPackages?.checkAndConsume()}
      onArchiveAndStart={() => void pendingPackages?.archiveAndStartModule()}
    />
  {/if}
{/snippet}

{#snippet activeSessionView(
  manager: AdventureManager,
  session: NonNullable<AdventureManager["session"]>,
)}
  {#if selectedRumour && !session.scenarioCollection?.items.some((item) => item.id === selectedRumour.scenario.id)}
    <AdventureRumourConflict
      kind={selectedRumour.sourceGeneratorId === "adventure"
        ? "adventure"
        : "rumour"}
      readOnly={manager.readOnly}
      pendingRoll={!!session.pendingRoll}
      archiving={rumours!.archiving}
      error={rumours!.error}
      onAdd={() => void rumours!.add()}
      onContinue={() => rumourAdventureHandoff.clear()}
      onCancel={rumours!.cancel}
      onArchive={() => void rumours!.archive()}
    />
  {/if}
  {#key session.id}
    <AdventureFocusPlay
      {manager}
      existingTitles={existingEntityTitles}
      onAddProvisionalFact={promotions!.add}
      onAddAllProvisionalFacts={promotions!.addAll}
      repository={adventureSessionRepository}
      {vaultId}
      onResume={(sessionId) => manager.switchTo(vaultId, sessionId)}
      onResumeArchived={async (sessionId) => {
        await manager.resumeArchived(vaultId, sessionId);
      }}
      onOpenPromoteToVault={openPromoteDialog}
      onReturnToSolo={canReturnToSolo ? handleReturnToSolo : undefined}
      {returningToSolo}
    />
  {/key}
  <AdventurePromoteToVaultDialog
    open={promoteDialogOpen}
    {session}
    existingEntities={oracle.vault.allEntities}
    deps={createPromoteDeps(manager, session.id, oracle.vault.activeVaultId)}
    readOnly={promoteReadOnly}
    readOnlyReason={promoteReadOnlyReason}
    onClose={closePromoteDialog}
    onCompleted={handlePromoteCompleted}
  />
{/snippet}

<!-- fallow-ignore-next-line css-broken-reference -->
<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
  {#if !adventure}
    {#if managerLoadError}
      <div class="space-y-3" role="alert">
        <p class="text-sm text-theme-text">
          Adventure mode could not be loaded.
        </p>
        <button
          class="rounded bg-theme-primary px-3 py-2 text-sm font-bold text-theme-on-primary"
          onclick={loadManager}>Retry</button
        >
      </div>
    {:else}
      <p class="text-sm text-theme-text" role="status">
        Loading adventure mode…
      </p>
    {/if}
  {:else if targetSession && vault.isGuest && !vaultSwitchError}
    <div
      class="space-y-3 rounded-xl border border-theme-danger bg-theme-surface p-4 text-sm text-theme-text"
      role="alert"
      data-testid="adventure-target-guest-error"
    >
      <p>
        Saved solo adventures aren't available in guest mode. Leave guest mode
        to open this adventure.
      </p>
      <a
        href="{basePath()}/play/solo"
        class="inline-flex min-h-11 items-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      >
        Back to solo adventures
      </a>
    </div>
  {:else if restoringActiveAdventure}
    <div
      class="flex items-center gap-2 rounded-md border border-theme-border px-3 py-2 text-sm text-theme-text"
      role="status"
      aria-live="polite"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--loader-2] h-4 w-4 animate-spin"
      ></span>
      Checking for an active adventure…
    </div>
  {:else}
    {@render pendingPackageNotice(adventure)}
    {#if adventure.session}
      {@render activeSessionView(adventure, adventure.session)}
    {:else}
      <AdventureEntryFlow
        manager={adventure}
        {vaultId}
        {draft}
        worldEntry={worldEntry!}
        rumours={rumours!}
        imports={imports!}
        library={library!}
        {selectedRumour}
        {characters}
        {locations}
        calendar={calendarStore.config}
        {canDiscover}
        {canImport}
        {onCreatureImportBusyChange}
        onDiscover={discoverAdventure}
        onSurpriseMe={() =>
          modalUIStore.openIntentGeneratorWorkflow("adventure")}
        onScenarioStarted={() => rumourAdventureHandoff.clear()}
      />
      <AdventureArchive
        repository={adventureSessionRepository}
        {vaultId}
        onResume={(sessionId) => adventure!.open(vaultId, sessionId)}
        onResumeArchived={async (sessionId) => {
          await adventure!.resumeArchived(vaultId, sessionId);
        }}
      />
    {/if}
  {/if}
</div>
