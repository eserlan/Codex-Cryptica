<script lang="ts">
  import { untrack } from "svelte";
  import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
  import ModalShell from "#lib/components/ui/ModalShell.svelte";
  import OneShotMaterialisePreview from "#lib/components/generators/OneShotMaterialisePreview.svelte";
  import OneShotReuseList from "#lib/components/generators/OneShotReuseList.svelte";
  import OneShotSaveCompletion from "#lib/components/generators/OneShotSaveCompletion.svelte";
  import {
    filterByMaterialisedAdventureLabel,
    openMaterialisedAdventureRoot,
  } from "#lib/components/generators/one-shot-completion-actions.js";
  import { toExistingEntitySummaries } from "#lib/services/adventure/adventure-graph-materialiser-gateway.js";
  import type { MaterialiserEntitySnapshot } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
  import { buildOneShotParentCandidates } from "#lib/services/generators/one-shot-materialise-save.js";
  import type { OneShotMaterialiseOutcome } from "#lib/services/generators/one-shot-materialise-types.js";
  import type { VaultPickerOption } from "#lib/services/seo/import-types.js";
  import {
    getPendingAdventureTitle,
    type PendingAdventureChoices,
    type PendingAdventureEnvelope,
  } from "#lib/services/seo/pending-adventure-handoff.js";
  import type {
    buildPendingAdventurePlan,
    PendingAdventureMaterialiseChoices,
  } from "#lib/services/seo/pending-adventure-materialise.js";
  import PendingAdventureImportFooter from "./PendingAdventureImportFooter.svelte";
  import PendingAdventureImportHeader from "./PendingAdventureImportHeader.svelte";
  import PendingAdventureImportOptions from "./PendingAdventureImportOptions.svelte";
  import {
    formatPendingAdventureKindLabel,
    formatPendingAdventureSaveError,
    resolveRootRenameState,
  } from "./pending-adventure-import-helpers.js";
  import { PendingAdventurePlanController } from "./pending-adventure-plan.svelte.js";

  const defaultPlanBuilder: typeof buildPendingAdventurePlan = async (
    env,
    opts,
  ) => {
    const mod =
      await import("#lib/services/seo/pending-adventure-materialise.js");
    return mod.buildPendingAdventurePlan(env, opts);
  };

  let {
    envelope,
    vaults,
    activeVaultId,
    activeVaultName,
    existingSummaries = undefined,
    vaultEntities = undefined,
    initialChoices = null,
    initialSpoilerShielded = false,
    busy = false,
    saveError = null,
    completionOutcome = null,
    planBuilder = defaultPlanBuilder,
    onSwitchVault,
    onChoicesChange = undefined,
    onImport,
    onFallbackSave = undefined,
    onKeepForLater,
    onDiscard,
    onOpenRoot = undefined,
    onFilterByLabel = undefined,
    onCloseCompleted,
  }: {
    envelope: PendingAdventureEnvelope;
    vaults: readonly VaultPickerOption[];
    activeVaultId: string | null;
    activeVaultName: string;
    existingSummaries?: readonly ExistingEntitySummary[];
    vaultEntities?: Record<string, MaterialiserEntitySnapshot>;
    initialChoices?: PendingAdventureChoices | null;
    initialSpoilerShielded?: boolean;
    busy?: boolean;
    saveError?: string | null;
    completionOutcome?: OneShotMaterialiseOutcome | null;
    planBuilder?: typeof buildPendingAdventurePlan;
    onSwitchVault: (vaultId: string) => Promise<void> | void;
    onChoicesChange?: (choices: PendingAdventureChoices) => void;
    onImport: (
      choices: PendingAdventureMaterialiseChoices,
    ) => Promise<void> | void;
    onFallbackSave?: () => Promise<void> | void;
    onKeepForLater: () => void;
    onDiscard: () => void;
    onOpenRoot?: (outcome: OneShotMaterialiseOutcome) => void;
    onFilterByLabel?: (outcome: OneShotMaterialiseOutcome) => void;
    onCloseCompleted: () => void;
  } = $props();

  const adventureTitle = $derived(getPendingAdventureTitle(envelope));
  const kindLabel = $derived(
    formatPendingAdventureKindLabel(envelope.adventureKind),
  );

  let noteRename = $state(
    untrack(() => {
      const saved = initialChoices?.noteTitle?.trim() ?? "";
      return saved && saved !== getPendingAdventureTitle(envelope) ? saved : "";
    }),
  );
  let renameEdited = $state(false);
  let gmOnly = $state(untrack(() => initialChoices?.gmOnly ?? true));
  let parentId = $state(untrack(() => initialChoices?.parentId ?? ""));
  let confirmedReuse = $state<Record<string, string>>(
    untrack(() => ({ ...(initialChoices?.confirmedReuse ?? {}) })),
  );
  let spoilerShielded = $state(untrack(() => initialSpoilerShielded));
  let isSwitchingVault = $state(false);
  let vaultSwitchError = $state<string | null>(null);
  const planner = new PendingAdventurePlanController();

  const resolvedSummaries = $derived.by(() =>
    existingSummaries !== undefined
      ? existingSummaries
      : toExistingEntitySummaries(vaultEntities),
  );
  const visibleParentCandidates = $derived(
    buildOneShotParentCandidates(resolvedSummaries, { spoilerShielded }),
  );
  const rootRenameState = $derived(
    resolveRootRenameState(planner.planResult, renameEdited, noteRename),
  );
  const hasRootCollision = $derived(rootRenameState.hasRootCollision);
  const showRootRename = $derived(rootRenameState.showRootRename);
  const effectiveTitle = $derived(noteRename.trim() || adventureTitle);
  const isBusy = $derived(busy || isSwitchingVault);
  const canImport = $derived(
    !isBusy &&
      !completionOutcome &&
      planner.planStatus === "ready" &&
      Boolean(planner.planResult?.ok),
  );
  const canFallbackSave = $derived(
    Boolean(envelope.fallbackDraft) &&
      Boolean(onFallbackSave) &&
      (planner.planStatus === "error" ||
        (planner.planResult !== undefined && !planner.planResult.ok) ||
        Boolean(saveError)),
  );
  const displaySaveError = $derived(
    saveError
      ? formatPendingAdventureSaveError(saveError, spoilerShielded)
      : null,
  );
  const inputClass =
    "w-full rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text outline-none focus:border-chrome-accent disabled:cursor-not-allowed disabled:border-chrome-border disabled:bg-chrome-surface disabled:text-chrome-muted";

  function buildStoredChoices(
    vaultOverride: string | null = activeVaultId,
  ): PendingAdventureChoices {
    return {
      noteTitle: noteRename.trim() || adventureTitle,
      gmOnly,
      parentId: parentId || null,
      confirmedReuse: { ...$state.snapshot(confirmedReuse) },
      targetVaultId: vaultOverride,
    };
  }

  function buildMaterialiseChoices(): PendingAdventureMaterialiseChoices {
    return {
      noteTitle: noteRename.trim() || adventureTitle,
      gmOnly,
      parentId: parentId || null,
      confirmedReuse: { ...$state.snapshot(confirmedReuse) },
      requestVaultId: activeVaultId,
    };
  }

  function notifyChoices(vaultOverride: string | null = activeVaultId) {
    onChoicesChange?.(buildStoredChoices(vaultOverride));
  }

  function applyPrunedReuse(nextReuse: Record<string, string>) {
    confirmedReuse = nextReuse;
    notifyChoices();
  }

  const parentMissingFromVisible = $derived(
    !isSwitchingVault &&
      parentId !== "" &&
      !visibleParentCandidates.some((c) => c.id === currentParentId(parentId)),
  );

  function currentParentId(id: string): string {
    return id;
  }

  $effect(() => {
    if (!parentMissingFromVisible) return;
    untrack(() => {
      parentId = "";
      notifyChoices();
    });
  });

  $effect(() => {
    if (completionOutcome || busy || isSwitchingVault) return;
    const currentEnvelope = envelope;
    const currentSummaries = resolvedSummaries;
    const currentVaultId = activeVaultId;
    const buildPlan = planBuilder;
    const snapshotChoices = untrack(() => ({
      ...buildMaterialiseChoices(),
      requestVaultId: currentVaultId,
    }));

    planner.schedulePlan(
      currentEnvelope,
      currentSummaries,
      snapshotChoices,
      buildPlan,
      applyPrunedReuse,
    );

    return () => planner.invalidatePending();
  });

  async function handleVaultChange(nextVaultId: string) {
    if (!nextVaultId || nextVaultId === activeVaultId || isBusy) return;
    planner.resetForVaultSwitch();
    vaultSwitchError = null;
    isSwitchingVault = true;
    parentId = "";
    confirmedReuse = {};
    notifyChoices(nextVaultId);

    try {
      await onSwitchVault(nextVaultId);
    } catch (err) {
      vaultSwitchError =
        err instanceof Error ? err.message : "Could not switch target vault.";
    } finally {
      isSwitchingVault = false;
    }
  }

  function scheduleFromEdit(immediateOverride: boolean) {
    notifyChoices();
    planner.schedulePlan(
      envelope,
      resolvedSummaries,
      buildMaterialiseChoices(),
      planBuilder,
      applyPrunedReuse,
      immediateOverride,
    );
  }

  function handleSelectReuse(sourceId: string, entityId: string | null) {
    planner.recordConfirmedReuse(sourceId, entityId);
    const next = { ...confirmedReuse };
    if (entityId) next[sourceId] = entityId;
    else delete next[sourceId];
    confirmedReuse = next;
    scheduleFromEdit(true);
  }

  async function handleImportClick() {
    if (isBusy || completionOutcome) return;
    const submitted = buildMaterialiseChoices();
    if (planner.hasPendingDebounce()) {
      const flushed = await planner.flushPlan(
        envelope,
        resolvedSummaries,
        submitted,
        planBuilder,
        applyPrunedReuse,
      );
      if (!flushed?.ok) return;
    }
    if (planner.planStatus !== "ready" || !planner.planResult?.ok) return;
    notifyChoices();
    await onImport(buildMaterialiseChoices());
  }

  function handleKeep() {
    if (isBusy) return;
    notifyChoices();
    onKeepForLater();
  }

  function handleShellClose() {
    if (isBusy) return;
    if (completionOutcome) onCloseCompleted();
    else handleKeep();
  }

  function handleOpenRoot() {
    if (!completionOutcome) return;
    if (onOpenRoot) onOpenRoot(completionOutcome);
    else {
      openMaterialisedAdventureRoot(
        completionOutcome.rootEntityId,
        completionOutcome.rootTitle,
      );
    }
    onCloseCompleted();
  }

  function handleFilterByLabel() {
    if (!completionOutcome) return;
    if (onFilterByLabel) onFilterByLabel(completionOutcome);
    else filterByMaterialisedAdventureLabel(completionOutcome.adventureLabel);
    onCloseCompleted();
  }
</script>

<ModalShell
  open={true}
  onClose={handleShellClose}
  dismissible={!isBusy}
  labelledBy="pending-adventure-import-title"
  describedBy="pending-adventure-import-description"
  maxWidthClass="max-w-2xl"
  zIndexClass="z-[90]"
  backdropClass="bg-black/50 backdrop-blur-sm"
  closeAriaLabel={completionOutcome
    ? "Close import summary"
    : "Close import review"}
  class="flex flex-col rounded-xl border border-chrome-border bg-chrome-surface text-chrome-text"
>
  <div data-testid="pending-adventure-import-modal" class="flex flex-col">
    <PendingAdventureImportHeader
      isCompleted={Boolean(completionOutcome)}
      {kindLabel}
      subtitleSubject={completionOutcome
        ? completionOutcome.rootTitle
        : effectiveTitle}
      {activeVaultName}
      closeAriaLabel={completionOutcome
        ? "Close import summary"
        : "Close import review"}
      busy={isBusy}
      onClose={handleShellClose}
    />

    <div class="flex flex-col gap-4 px-5 py-4">
      {#if completionOutcome}
        <OneShotSaveCompletion
          outcome={completionOutcome}
          {spoilerShielded}
          onOpenRoot={handleOpenRoot}
          onFilterByLabel={handleFilterByLabel}
          onClose={onCloseCompleted}
        />
      {:else}
        <PendingAdventureImportOptions
          {vaults}
          {activeVaultId}
          {activeVaultName}
          {vaultSwitchError}
          {hasRootCollision}
          {showRootRename}
          {adventureTitle}
          {noteRename}
          {visibleParentCandidates}
          {parentId}
          {gmOnly}
          {spoilerShielded}
          busy={isBusy}
          {inputClass}
          onSwitchVault={(nextId) => void handleVaultChange(nextId)}
          onNoteRename={(value) => {
            renameEdited = true;
            noteRename = value;
            scheduleFromEdit(false);
          }}
          onParentSelect={(nextId) => {
            parentId = nextId;
            scheduleFromEdit(true);
          }}
          onGmOnlyChange={(checked) => {
            gmOnly = checked;
            scheduleFromEdit(true);
          }}
          onSpoilerShieldChange={(checked) => {
            spoilerShielded = checked;
          }}
        />

        {#if displaySaveError}
          <div
            role="alert"
            class="flex items-start gap-2 rounded border border-chrome-danger/50 bg-chrome-danger/10 px-3 py-2 text-helper text-chrome-danger"
            data-testid="pending-adventure-save-error"
          >
            <span
              aria-hidden="true"
              class="icon-[lucide--alert-circle] mt-0.5 h-4 w-4 shrink-0"
            ></span>
            <span>{displaySaveError}</span>
          </div>
        {/if}

        <OneShotMaterialisePreview
          planResult={planner.planResult}
          planStatus={planner.planStatus}
          planError={planner.planError}
          {spoilerShielded}
        />

        {#if spoilerShielded}
          <p
            class="rounded border border-chrome-border/70 bg-chrome-bg/40 px-3 py-2 text-helper text-chrome-muted"
            data-testid="pending-adventure-spoiler-note"
          >
            NPC, location, ending, and reuse details are hidden until you turn
            off the spoiler shield. Importing now saves the adventure graph as
            GM-only without revealing spoilers.
          </p>
        {:else if planner.planResult?.ok}
          <OneShotReuseList
            matchDecisions={planner.planResult.plan.matchDecisions}
            {confirmedReuse}
            cachedCandidates={planner.cachedCandidates}
            busy={isBusy}
            onSelectReuse={handleSelectReuse}
          />
        {/if}
      {/if}
    </div>

    {#if !completionOutcome}
      <PendingAdventureImportFooter
        {busy}
        {isSwitchingVault}
        {canImport}
        {canFallbackSave}
        {onDiscard}
        onKeepForLater={handleKeep}
        onFallbackSave={onFallbackSave
          ? () => void onFallbackSave()
          : undefined}
        onImport={() => void handleImportClick()}
      />
    {/if}
  </div>
</ModalShell>
