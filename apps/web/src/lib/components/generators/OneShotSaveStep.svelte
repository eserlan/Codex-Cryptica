<script lang="ts">
  import { untrack } from "svelte";
  import type {
    EntityMatchCandidate,
    EntityMatchDecision,
  } from "@codex/adventure-engine/materialiser";
  import type {
    OneShotMaterialiseChoices,
    OneShotMaterialisePlanResult,
    OneShotMaterialiseSource,
    OneShotParentCandidate,
  } from "#lib/services/generators/one-shot-materialise-types.js";
  import OneShotMaterialisePreview from "./OneShotMaterialisePreview.svelte";
  import OneShotReuseList from "./OneShotReuseList.svelte";
  import SaveStepSourceLink from "./SaveStepSourceLink.svelte";

  const SOURCE_LABEL_OPTIONS = [
    "related",
    "set in",
    "involves",
    "triggered by",
    "features",
  ] as const;

  function resolveDefaultParentId(
    source: OneShotMaterialiseSource | undefined,
    candidates: readonly OneShotParentCandidate[],
    spoilerShielded: boolean,
  ): string {
    if (!source?.entityId) return "";
    const match = candidates.find((c) => c.id === source.entityId);
    if (!match) return "";
    if (spoilerShielded && match.visibility === "hidden") return "";
    return match.id;
  }

  let {
    adventureTitle,
    planResult = undefined,
    planStatus = "ready",
    planError = null,
    parentCandidates = [],
    source = undefined,
    busy = false,
    spoilerShielded = false,
    choices = undefined,
    onChoicesChange = undefined,
    onSave,
    onCancel,
  }: {
    adventureTitle: string;
    planResult?: OneShotMaterialisePlanResult;
    planStatus?: "loading" | "ready" | "error";
    planError?: string | null;
    parentCandidates?: readonly OneShotParentCandidate[];
    source?: OneShotMaterialiseSource;
    busy?: boolean;
    spoilerShielded?: boolean;
    choices?: OneShotMaterialiseChoices;
    onChoicesChange?: (choices: OneShotMaterialiseChoices) => void;
    onSave: (choices: OneShotMaterialiseChoices) => void;
    onCancel: () => void;
  } = $props();

  // Initial local defaults are captured once; subsequent edits stay local.
  // svelte-ignore state_referenced_locally
  let noteRename = $state(
    choices?.noteTitle && choices.noteTitle !== adventureTitle
      ? choices.noteTitle
      : "",
  );
  // svelte-ignore state_referenced_locally
  let gmOnlyOverride = $state<boolean | undefined>(choices?.gmOnly);
  // svelte-ignore state_referenced_locally
  let parentId = $state(
    choices?.parentId !== undefined
      ? (choices.parentId ?? "")
      : resolveDefaultParentId(source, parentCandidates, spoilerShielded),
  );
  // svelte-ignore state_referenced_locally
  let confirmedReuse = $state<Record<string, string>>({
    ...(choices?.confirmedReuse ?? {}),
  });
  // svelte-ignore state_referenced_locally
  let sourceTicked = $state(choices?.sourceTicked ?? Boolean(source));
  // svelte-ignore state_referenced_locally
  let sourceLabel = $state(choices?.sourceLabel ?? "related");

  let cachedCandidates = $state(
    new Map<string, readonly EntityMatchCandidate[]>(),
  );

  const gmOnly = $derived(gmOnlyOverride ?? true);
  const visibleParentCandidates = $derived(
    spoilerShielded
      ? parentCandidates.filter((c) => c.visibility !== "hidden")
      : parentCandidates,
  );
  const rootDecision = $derived(
    planResult?.ok
      ? planResult.plan.matchDecisions.find((d) => d.role === "root")
      : undefined,
  );
  const hasRootCollision = $derived(
    rootDecision?.status === "ambiguous-title" ||
      rootDecision?.status === "ambiguous-duplicate",
  );
  const showRootRename = $derived(
    hasRootCollision || noteRename.trim().length > 0,
  );
  const effectiveTitle = $derived(noteRename.trim() || adventureTitle);
  const canSave = $derived(
    !busy && planStatus === "ready" && Boolean(planResult?.ok),
  );

  function buildCurrentChoices(): OneShotMaterialiseChoices {
    const trimmed = noteRename.trim();
    return {
      noteTitle: trimmed || adventureTitle,
      gmOnly,
      parentId: parentId || null,
      confirmedReuse: { ...confirmedReuse },
      ...(source ? { sourceTicked, sourceLabel } : {}),
    };
  }

  function notifyChoices() {
    onChoicesChange?.(buildCurrentChoices());
  }

  // Clear stale root rename when the draft's own adventure title changes.
  // svelte-ignore state_referenced_locally
  let prevAdventureTitle = adventureTitle;
  $effect(() => {
    if (adventureTitle !== prevAdventureTitle) {
      prevAdventureTitle = adventureTitle;
      if (noteRename !== "") {
        noteRename = "";
      }
    }
  });

  // Clamp parentId if the selected parent disappears or becomes hidden.
  $effect(() => {
    const currentId = parentId;
    if (
      currentId !== "" &&
      !visibleParentCandidates.some((c) => c.id === currentId)
    ) {
      untrack(() => {
        parentId = "";
        notifyChoices();
      });
    }
  });

  // Sync external confirmedReuse pruning from OneShotDraftReview.
  $effect(() => {
    const external = choices?.confirmedReuse;
    if (!external) return;
    untrack(() => {
      const extEntries = Object.entries(external);
      const curEntries = Object.entries(confirmedReuse);
      if (
        extEntries.length !== curEntries.length ||
        extEntries.some(([k, v]) => confirmedReuse[k] !== v)
      ) {
        confirmedReuse = { ...external };
      }
    });
  });

  function rebuildCandidateCache(decisions: readonly EntityMatchDecision[]) {
    const nextCache = new Map<string, readonly EntityMatchCandidate[]>();
    for (const decision of decisions) {
      const isAmbiguous =
        decision.status === "ambiguous-title" ||
        decision.status === "ambiguous-duplicate";
      if (isAmbiguous) {
        nextCache.set(decision.sourceId, decision.candidates);
      } else if (decision.status === "reuse-confirmed") {
        nextCache.set(
          decision.sourceId,
          cachedCandidates.get(decision.sourceId) ?? decision.candidates,
        );
      }
    }
    return nextCache;
  }

  function pruneConfirmedReuse(validSourceIds: ReadonlySet<string>) {
    const entries = Object.entries(confirmedReuse);
    const filtered = entries.filter(
      ([sourceId, entityId]) =>
        validSourceIds.has(sourceId) && Boolean(entityId),
    );
    if (filtered.length !== entries.length) {
      confirmedReuse = Object.fromEntries(filtered);
    }
  }

  // Cache multi-candidate lists so switching back to "Create new" stays possible
  // after a decision transitions to "reuse-confirmed".
  $effect(() => {
    if (!planResult?.ok) return;
    const decisions = planResult.plan.matchDecisions;
    const validSourceIds = new Set(decisions.map((d) => d.sourceId));
    untrack(() => {
      cachedCandidates = rebuildCandidateCache(decisions);
      pruneConfirmedReuse(validSourceIds);
    });
  });

  // Forward source link toggle/label changes made inside SaveStepSourceLink.
  // svelte-ignore state_referenced_locally
  let prevSourceTicked = sourceTicked;
  // svelte-ignore state_referenced_locally
  let prevSourceLabel = sourceLabel;
  $effect(() => {
    if (
      source &&
      (sourceTicked !== prevSourceTicked || sourceLabel !== prevSourceLabel)
    ) {
      prevSourceTicked = sourceTicked;
      prevSourceLabel = sourceLabel;
      untrack(() => notifyChoices());
    }
  });

  const labelClass =
    "text-helper font-bold uppercase tracking-wider text-chrome-text";
  const inputClass =
    "w-full rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text outline-none focus:border-chrome-accent disabled:opacity-50";

  function handleSelectReuse(sourceId: string, entityId: string | null) {
    const next = { ...confirmedReuse };
    if (entityId) {
      next[sourceId] = entityId;
    } else {
      delete next[sourceId];
    }
    confirmedReuse = next;
    notifyChoices();
  }

  function save() {
    if (!canSave) return;
    onSave(buildCurrentChoices());
  }
</script>

<section
  class="flex flex-col gap-4 rounded-lg border border-chrome-border bg-chrome-bg/25 p-4"
  aria-labelledby="one-shot-save-heading"
  data-testid="one-shot-save-step"
>
  <h2 id="one-shot-save-heading" class={labelClass}>Save to your vault</h2>

  <div class="flex flex-col gap-2">
    <p class="text-xs text-chrome-text">
      <strong>{effectiveTitle}</strong> will be saved as an adventure graph.
    </p>

    {#if hasRootCollision}
      <p
        class="text-helper text-chrome-accent"
        data-testid="note-collision-warning"
      >
        An entry with this name already exists in your vault. Keep both, or type
        a new name below.
      </p>
    {/if}

    {#if showRootRename}
      <label class="flex flex-col gap-1 text-helper text-chrome-muted">
        <span>Rename {adventureTitle}</span>
        <input
          type="text"
          class={inputClass}
          value={noteRename}
          disabled={busy}
          placeholder="Optional replacement title"
          oninput={(e) => {
            noteRename = e.currentTarget.value;
            notifyChoices();
          }}
        />
      </label>
    {/if}

    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Save under (parent entry)</span>
      <select
        aria-label="Save under (parent entry)"
        class={inputClass}
        value={parentId}
        disabled={busy}
        onchange={(e) => {
          parentId = e.currentTarget.value;
          notifyChoices();
        }}
        data-testid="one-shot-parent-select"
      >
        <option value="">Vault root</option>
        {#each visibleParentCandidates as candidate (candidate.id)}
          <option value={candidate.id}>
            {candidate.title} ({candidate.type})
          </option>
        {/each}
      </select>
    </label>

    <div class="flex flex-col gap-1">
      <label
        class="flex cursor-pointer items-center gap-2 text-xs text-chrome-text"
      >
        <input
          type="checkbox"
          checked={gmOnly}
          disabled={busy}
          onchange={(e) => {
            gmOnlyOverride = e.currentTarget.checked;
            notifyChoices();
          }}
          class="accent-chrome-accent"
          data-testid="one-shot-gm-only-toggle"
        />
        <span>Keep adventure details GM-only (hidden from players)</span>
      </label>
      <p class="text-helper text-chrome-muted">
        GM Briefing &amp; Cheat Sheet and Endings always stay hidden from
        players.
      </p>
    </div>
  </div>

  {#if source}
    <SaveStepSourceLink
      bind:ticked={sourceTicked}
      bind:label={sourceLabel}
      options={SOURCE_LABEL_OPTIONS}
      checkboxText="Link to the entity you opened this from"
      selectLabel="Link label"
      selectClass={inputClass}
      labelClass="flex flex-col gap-1 text-helper text-chrome-muted"
    />
  {/if}

  <OneShotMaterialisePreview
    {planResult}
    {planStatus}
    {planError}
    {spoilerShielded}
  />

  {#if spoilerShielded}
    <p
      class="rounded border border-chrome-border/70 bg-chrome-bg/40 px-3 py-2 text-helper text-chrome-muted"
      data-testid="one-shot-save-spoiler-note"
    >
      NPC, location, ending, and reuse details are hidden until you reveal the
      adventure. Saving now saves the adventure graph as GM-only without
      revealing spoilers.
    </p>
  {:else if planResult?.ok}
    <OneShotReuseList
      matchDecisions={planResult.plan.matchDecisions}
      {confirmedReuse}
      {cachedCandidates}
      {busy}
      onSelectReuse={handleSelectReuse}
    />
  {/if}

  <div
    class="flex flex-wrap items-center justify-end gap-2 border-t border-chrome-border pt-3"
  >
    <button
      type="button"
      class="rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-text transition-colors hover:border-chrome-accent disabled:opacity-50"
      disabled={busy}
      onclick={onCancel}
    >
      Cancel
    </button>
    <button
      type="button"
      class="rounded-lg bg-chrome-accent px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
      disabled={!canSave}
      onclick={save}
    >
      {busy ? "Saving…" : "Save"}
    </button>
  </div>
</section>
