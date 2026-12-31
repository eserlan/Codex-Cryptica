<script lang="ts">
  import { untrack } from "svelte";
  import {
    buildOneShotEntityIndex,
    buildOneShotSavePlan,
    type OneShotExistingEntityRef,
    type OneShotSavePlan,
  } from "generator-engine/one-shot-save";
  import type { OneShotAdventure } from "generator-engine/one-shot-types";
  import type {
    GeneratedDraft,
    OneShotRunMeta,
  } from "generator-engine/campaign-generator-types";
  import {
    reconcileOneShotChoices,
    type OneShotSaveChoices,
  } from "#lib/services/generators/one-shot-save-choices.js";
  import type { OneShotRefineService } from "#lib/services/generators/one-shot-refine.js";
  import DraftContextBanners from "./DraftContextBanners.svelte";
  import OneShotReviewPanel from "./OneShotReviewPanel.svelte";
  import OneShotSaveStep from "./OneShotSaveStep.svelte";

  const ONE_SHOT_PLAN_SYNC_THRESHOLD = 200;
  const ONE_SHOT_PLAN_DEBOUNCE_MS = 200;

  let {
    adventure,
    meta = undefined,
    labels = [],
    saving,
    useAI = false,
    requestVaultId = null,
    spoilerShield = false,
    spoilerRevealed = $bindable(false),
    showPrimaryLanguage = false,
    primaryLanguageTitle = undefined,
    visibleProvenance = [],
    existingEntities = [],
    source = undefined,
    refineService = undefined,
    planBuilder = buildOneShotSavePlan,
    onUpdateAdventure,
    onSave,
    onCancel,
  }: {
    adventure: OneShotAdventure;
    meta?: OneShotRunMeta;
    labels?: string[];
    saving: boolean;
    useAI?: boolean;
    requestVaultId?: string | null;
    spoilerShield?: boolean;
    spoilerRevealed?: boolean;
    showPrimaryLanguage?: boolean;
    primaryLanguageTitle?: string;
    visibleProvenance?: NonNullable<GeneratedDraft["contextProvenance"]>;
    existingEntities?: readonly OneShotExistingEntityRef[];
    source?: { entityId: string; entityType: string };
    refineService?: Pick<OneShotRefineService, "refinePart">;
    planBuilder?: typeof buildOneShotSavePlan;
    onUpdateAdventure: (next: OneShotAdventure) => void;
    onSave: (choices: OneShotSaveChoices) => void;
    onCancel: () => void;
  } = $props();

  let refining = $state(false);
  let oneShotPlan = $state<OneShotSavePlan | undefined>(undefined);
  let planDebounceTimer: ReturnType<typeof setTimeout> | undefined;
  let lastExistingRef: readonly OneShotExistingEntityRef[] | undefined;
  let cachedEntityIndex: ReturnType<typeof buildOneShotEntityIndex> | undefined;
  const entityIndex = $derived.by(() => {
    const currentExisting = existingEntities;
    if (cachedEntityIndex && currentExisting === lastExistingRef) {
      return cachedEntityIndex;
    }
    lastExistingRef = currentExisting;
    cachedEntityIndex = buildOneShotEntityIndex(currentExisting);
    return cachedEntityIndex;
  });
  const spoilerShielded = $derived(spoilerShield && !spoilerRevealed);

  $effect(() => {
    const currentAdventure = adventure;
    const currentExisting = existingEntities;
    const currentIndex = entityIndex;
    const currentSource = source;
    const buildPlan = planBuilder;
    if (planDebounceTimer) {
      clearTimeout(planDebounceTimer);
      planDebounceTimer = undefined;
    }
    if (
      currentExisting.length <= ONE_SHOT_PLAN_SYNC_THRESHOLD ||
      !untrack(() => oneShotPlan)
    ) {
      oneShotPlan = buildPlan(currentAdventure, {
        existingEntities: currentExisting,
        entityIndex: currentIndex,
        source: currentSource,
      });
      return;
    }
    planDebounceTimer = setTimeout(() => {
      planDebounceTimer = undefined;
      oneShotPlan = buildPlan(currentAdventure, {
        existingEntities: currentExisting,
        entityIndex: currentIndex,
        source: currentSource,
      });
    }, ONE_SHOT_PLAN_DEBOUNCE_MS);
    return () => {
      if (planDebounceTimer) {
        clearTimeout(planDebounceTimer);
        planDebounceTimer = undefined;
      }
    };
  });

  function handleSave(choices: OneShotSaveChoices) {
    let finalChoices = choices;
    if (planDebounceTimer) {
      clearTimeout(planDebounceTimer);
      planDebounceTimer = undefined;
      const prevPlan = oneShotPlan;
      const freshPlan = planBuilder(adventure, {
        existingEntities,
        entityIndex,
        source,
      });
      oneShotPlan = freshPlan;
      if (prevPlan) {
        finalChoices = reconcileOneShotChoices(choices, prevPlan, freshPlan);
      }
    }
    onSave(finalChoices);
  }
</script>

<div class="flex flex-col gap-4" data-testid="one-shot-review">
  <DraftContextBanners
    {showPrimaryLanguage}
    {primaryLanguageTitle}
    {visibleProvenance}
  />
  <OneShotReviewPanel
    {adventure}
    {meta}
    {labels}
    {saving}
    bind:refining
    {useAI}
    {requestVaultId}
    {spoilerShield}
    bind:spoilerRevealed
    {refineService}
    {onUpdateAdventure}
  />
  {#if oneShotPlan}
    <OneShotSaveStep
      plan={oneShotPlan}
      busy={saving || refining}
      {spoilerShielded}
      onSave={handleSave}
      {onCancel}
    />
  {/if}
</div>
