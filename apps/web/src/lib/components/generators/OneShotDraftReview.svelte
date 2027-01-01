<script lang="ts">
  import { untrack } from "svelte";
  import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
  import type { OneShotAdventure } from "generator-engine/one-shot-types";
  import type {
    GeneratedDraft,
    OneShotRunMeta,
  } from "generator-engine/campaign-generator-types";
  import {
    buildOneShotMaterialisePlan,
    buildOneShotParentCandidates,
  } from "#lib/services/generators/one-shot-materialise-save.js";
  import type {
    MaterialiserModuleLoader,
    OneShotMaterialiseChoices,
    OneShotMaterialisePlanResult,
    OneShotMaterialiseSource,
    OneShotParentCandidate,
  } from "#lib/services/generators/one-shot-materialise-types.js";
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
    packageId = null,
    spoilerShield = false,
    spoilerRevealed = $bindable(false),
    showPrimaryLanguage = false,
    primaryLanguageTitle = undefined,
    visibleProvenance = [],
    existingSummaries = [],
    parentCandidates = undefined,
    source = undefined,
    refineService = undefined,
    planBuilder = buildOneShotMaterialisePlan,
    loadMaterialiser = undefined,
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
    packageId?: string | null;
    spoilerShield?: boolean;
    spoilerRevealed?: boolean;
    showPrimaryLanguage?: boolean;
    primaryLanguageTitle?: string;
    visibleProvenance?: NonNullable<GeneratedDraft["contextProvenance"]>;
    existingSummaries?: readonly ExistingEntitySummary[];
    parentCandidates?: readonly OneShotParentCandidate[];
    source?: OneShotMaterialiseSource;
    refineService?: Pick<OneShotRefineService, "refinePart">;
    planBuilder?: typeof buildOneShotMaterialisePlan;
    loadMaterialiser?: MaterialiserModuleLoader;
    onUpdateAdventure: (next: OneShotAdventure) => void;
    onSave: (choices: OneShotMaterialiseChoices) => void;
    onCancel: () => void;
  } = $props();

  let refining = $state(false);
  let planResult = $state<OneShotMaterialisePlanResult | undefined>(undefined);
  let planStatus = $state<"loading" | "ready" | "error">("loading");
  let planError = $state<string | null>(null);
  let planDebounceTimer: ReturnType<typeof setTimeout> | undefined;
  let planRequestId = 0;
  /** What each reuse choice was confirmed for, so a renamed source drops it. */
  const confirmedIdentities = new Map<string, string>();

  const spoilerShielded = $derived(spoilerShield && !spoilerRevealed);

  const hiddenSummaryIds = $derived(
    new Set(
      existingSummaries
        .filter(
          (e) =>
            e.visibility === "hidden" ||
            e.labels?.some((l) => l.trim().toLowerCase() === "hidden"),
        )
        .map((e) => e.id),
    ),
  );

  const effectiveParentCandidates = $derived.by(() => {
    const base =
      parentCandidates ?? buildOneShotParentCandidates(existingSummaries);
    if (!spoilerShielded) return base;
    return base.filter(
      (c) => c.visibility !== "hidden" && !hiddenSummaryIds.has(c.id),
    );
  });

  function initialParentId(): string | null {
    if (!source?.entityId) return null;
    const match = effectiveParentCandidates.find(
      (c) => c.id === source.entityId,
    );
    return match ? match.id : null;
  }

  // Initial choices capture defaults once; user edits flow through onChoicesChange.
  // svelte-ignore state_referenced_locally
  let choices = $state<OneShotMaterialiseChoices>({
    gmOnly: true,
    parentId: initialParentId(),
    confirmedReuse: {},
    ...(source ? { sourceTicked: true, sourceLabel: "related" } : {}),
  });

  // Reset stale noteTitle rename when the draft's own adventure.title changes.
  // svelte-ignore state_referenced_locally
  let prevAdventureTitle = adventure.title;
  $effect(() => {
    if (adventure.title !== prevAdventureTitle) {
      prevAdventureTitle = adventure.title;
      untrack(() => {
        if (choices.noteTitle !== undefined) {
          choices = { ...choices, noteTitle: undefined };
        }
      });
    }
  });

  function pruneReuseBySummaries(
    confirmed: Readonly<Record<string, string>> | undefined,
    summaries: readonly ExistingEntitySummary[],
  ): Record<string, string> {
    if (!confirmed) return {};
    const knownIds = new Set(summaries.map((e) => e.id));
    const next: Record<string, string> = {};
    for (const [sourceId, entityId] of Object.entries(confirmed)) {
      if (entityId && knownIds.has(entityId)) {
        next[sourceId] = entityId;
      }
    }
    return next;
  }

  function recordsEqual(
    a: Readonly<Record<string, string>>,
    b: Readonly<Record<string, string>>,
  ): boolean {
    const entriesA = Object.entries(a);
    const entriesB = Object.entries(b);
    if (entriesA.length !== entriesB.length) return false;
    return entriesA.every(([k, v]) => b[k] === v);
  }

  function sourceIdentities(
    res: OneShotMaterialisePlanResult | undefined,
  ): Map<string, string> {
    if (!res?.ok) return new Map();
    return new Map(
      res.plan.matchDecisions.map((d) => [
        d.sourceId,
        `${d.entityType}:${d.title.trim().toLowerCase()}`,
      ]),
    );
  }

  function findStaleReuseSources(
    reuse: Readonly<Record<string, string>>,
    res: OneShotMaterialisePlanResult,
  ): Set<string> {
    if (!res.ok) {
      return new Set(
        res.errors
          .filter((e) => e.code === "INVALID_REUSE_TARGET" && e.entityId)
          .map((e) => e.entityId!),
      );
    }
    const current = sourceIdentities(res);
    return new Set(
      Object.keys(reuse).filter((sid) => {
        const confirmed = confirmedIdentities.get(sid);
        const now = current.get(sid);
        return Boolean(confirmed && now && confirmed !== now);
      }),
    );
  }

  /** `reuse` without choices that no longer apply, or null when all still do. */
  function stripStaleReuse(
    reuse: Readonly<Record<string, string>>,
    res: OneShotMaterialisePlanResult,
  ): Record<string, string> | null {
    const invalidSources = findStaleReuseSources(reuse, res);
    if (!Object.keys(reuse).some((sid) => invalidSources.has(sid))) return null;
    const cleaned: Record<string, string> = {};
    for (const [sid, eid] of Object.entries(reuse)) {
      if (!invalidSources.has(sid)) cleaned[sid] = eid;
    }
    return cleaned;
  }

  function syncPrunedReuse(
    res: OneShotMaterialisePlanResult,
    activeReuse: Record<string, string>,
    previousReuse: Readonly<Record<string, string>> | undefined,
  ) {
    let nextReuse = activeReuse;
    if (res.ok) {
      const validSources = new Set(
        res.plan.matchDecisions.map((d) => d.sourceId),
      );
      nextReuse = Object.fromEntries(
        Object.entries(activeReuse).filter(([sid]) => validSources.has(sid)),
      );
    }
    if (!recordsEqual(nextReuse, previousReuse ?? {})) {
      choices = { ...choices, confirmedReuse: nextReuse };
    }
  }

  async function executePlan(
    requestId: number,
    currentAdventure: OneShotAdventure,
    currentSummaries: readonly ExistingEntitySummary[],
    currentChoices: OneShotMaterialiseChoices,
    currentSource: OneShotMaterialiseSource | undefined,
    currentPackageId: string | null,
    buildPlan: typeof buildOneShotMaterialisePlan,
    loader: MaterialiserModuleLoader | undefined,
  ): Promise<OneShotMaterialisePlanResult | undefined> {
    const prunedReuse = pruneReuseBySummaries(
      currentChoices.confirmedReuse,
      currentSummaries,
    );
    let activeChoices: OneShotMaterialiseChoices = {
      ...currentChoices,
      ...(currentPackageId ? { packageId: currentPackageId } : {}),
      confirmedReuse: prunedReuse,
    };

    try {
      const plan = () =>
        buildPlan(currentAdventure, {
          existingEntities: currentSummaries,
          choices: activeChoices,
          source: currentSource,
          loadMaterialiser: loader,
        });
      let res = await plan();
      if (requestId !== planRequestId) return undefined;

      let cleanedReuse = stripStaleReuse(prunedReuse, res);
      while (cleanedReuse) {
        activeChoices = { ...activeChoices, confirmedReuse: cleanedReuse };
        res = await plan();
        if (requestId !== planRequestId) return undefined;
        cleanedReuse = stripStaleReuse(cleanedReuse, res);
      }

      syncPrunedReuse(
        res,
        activeChoices.confirmedReuse ?? {},
        currentChoices.confirmedReuse,
      );
      planResult = res;
      planStatus = "ready";
      planError = null;
      return res;
    } catch (err) {
      if (requestId !== planRequestId) return undefined;
      planResult = undefined;
      planStatus = "error";
      planError =
        err instanceof Error
          ? err.message
          : "Could not build the vault import preview.";
      return undefined;
    }
  }

  function clearPendingTimer() {
    if (planDebounceTimer) {
      clearTimeout(planDebounceTimer);
      planDebounceTimer = undefined;
    }
  }

  function schedulePlan(
    currentAdventure: OneShotAdventure,
    currentSummaries: readonly ExistingEntitySummary[],
    currentChoices: OneShotMaterialiseChoices,
    currentSource: OneShotMaterialiseSource | undefined,
    currentPackageId: string | null,
    buildPlan: typeof buildOneShotMaterialisePlan,
    loader: MaterialiserModuleLoader | undefined,
    immediateOverride = false,
  ) {
    clearPendingTimer();
    const shouldDebounce =
      !immediateOverride &&
      currentSummaries.length > ONE_SHOT_PLAN_SYNC_THRESHOLD &&
      planRequestId > 0;

    if (!shouldDebounce) {
      const requestId = ++planRequestId;
      planStatus = "loading";
      planError = null;
      void executePlan(
        requestId,
        currentAdventure,
        currentSummaries,
        currentChoices,
        currentSource,
        currentPackageId,
        buildPlan,
        loader,
      );
      return;
    }

    // Discard any plan still in flight now, not when the timer fires.
    planRequestId += 1;
    planDebounceTimer = setTimeout(() => {
      planDebounceTimer = undefined;
      const requestId = ++planRequestId;
      planStatus = "loading";
      planError = null;
      void executePlan(
        requestId,
        currentAdventure,
        currentSummaries,
        currentChoices,
        currentSource,
        currentPackageId,
        buildPlan,
        loader,
      );
    }, ONE_SHOT_PLAN_DEBOUNCE_MS);
  }

  $effect(() => {
    // Every write during a save changes the vault; plan again once it ends.
    if (saving) return;
    const currentAdventure = adventure;
    const currentSummaries = existingSummaries;
    const currentSource = source;
    const currentPackageId = packageId;
    const buildPlan = planBuilder;
    const loader = loadMaterialiser;
    const currentChoices = untrack(() => choices);

    schedulePlan(
      currentAdventure,
      currentSummaries,
      currentChoices,
      currentSource,
      currentPackageId,
      buildPlan,
      loader,
    );

    return () => {
      clearPendingTimer();
      planRequestId += 1;
    };
  });

  function recordConfirmedIdentities(next: OneShotMaterialiseChoices) {
    const shown = sourceIdentities(planResult);
    for (const [sid, entityId] of Object.entries(next.confirmedReuse ?? {})) {
      const identity = shown.get(sid);
      if (identity && choices.confirmedReuse?.[sid] !== entityId) {
        confirmedIdentities.set(sid, identity);
      }
    }
  }

  function handleChoicesChange(next: OneShotMaterialiseChoices) {
    recordConfirmedIdentities(next);
    const noteTitleChanged = next.noteTitle !== choices.noteTitle;
    choices = next;
    schedulePlan(
      adventure,
      existingSummaries,
      next,
      source,
      packageId,
      planBuilder,
      loadMaterialiser,
      !noteTitleChanged,
    );
  }

  async function handleSave(submittedChoices: OneShotMaterialiseChoices) {
    const mergedChoices: OneShotMaterialiseChoices = {
      ...submittedChoices,
      ...(packageId ? { packageId } : {}),
    };
    choices = mergedChoices;
    if (planDebounceTimer) {
      clearPendingTimer();
      const requestId = ++planRequestId;
      planStatus = "loading";
      planError = null;
      const flushed = await executePlan(
        requestId,
        adventure,
        existingSummaries,
        mergedChoices,
        source,
        packageId,
        planBuilder,
        loadMaterialiser,
      );
      if (!flushed || !flushed.ok) return;
    }
    if (planStatus !== "ready" || !planResult?.ok) return;
    // Planning may have dropped reuse choices that no longer apply.
    onSave({
      ...mergedChoices,
      confirmedReuse: $state.snapshot(choices.confirmedReuse) ?? {},
    });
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
  <OneShotSaveStep
    adventureTitle={adventure.title}
    {planResult}
    {planStatus}
    {planError}
    parentCandidates={effectiveParentCandidates}
    {source}
    busy={saving || refining}
    {spoilerShielded}
    {choices}
    onChoicesChange={handleChoicesChange}
    onSave={handleSave}
    {onCancel}
  />
</div>
