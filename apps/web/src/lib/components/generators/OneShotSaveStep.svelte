<script lang="ts">
  import { untrack } from "svelte";
  import type {
    OneShotMatchAction,
    OneShotMatchedEntityItem,
    OneShotPlanItem,
    OneShotSavePlan,
  } from "generator-engine/one-shot-save";
  import {
    getMatchedCreateRenameError,
    type OneShotSaveChoices,
  } from "#lib/services/generators/one-shot-vault-save.js";
  import OneShotSaveItemGroup from "./OneShotSaveItemGroup.svelte";
  import OneShotSaveMentionsGroup from "./OneShotSaveMentionsGroup.svelte";
  import SaveStepSourceLink from "./SaveStepSourceLink.svelte";

  let {
    plan,
    busy = false,
    spoilerShielded = false,
    onSave,
    onCancel,
  }: {
    plan: OneShotSavePlan;
    busy?: boolean;
    spoilerShielded?: boolean;
    onSave: (choices: OneShotSaveChoices) => void;
    onCancel: () => void;
  } = $props();

  let noteRename = $state("");
  let gmOnlyOverride = $state<boolean | undefined>(undefined);
  let matchActionOverrides = $state<Record<string, OneShotMatchAction>>({});
  let createTickOverrides = $state<Record<string, boolean>>({});
  let renames = $state<Record<string, string>>({});
  // Initial source link defaults come from the plan once; user edits stay local.
  // svelte-ignore state_referenced_locally
  let sourceTicked = $state(plan.source?.ticked ?? false);
  // svelte-ignore state_referenced_locally
  let sourceLabel = $state(plan.source?.label ?? "related");

  const gmOnly = $derived(gmOnlyOverride ?? plan.note.gmOnly);
  const collisionKey = $derived(
    plan.note.collision ? `${plan.note.collision}:${plan.note.title}` : null,
  );
  let prevCollisionKey: string | null = null;
  let prevMatchEntityIds = new Map<string, string>();
  let prevItemKinds = new Map<string, OneShotPlanItem["kind"]>();

  function pruneRecord<T>(
    record: Record<string, T>,
    validIds: ReadonlySet<string>,
    invalidatedIds: ReadonlySet<string>,
  ): Record<string, T> {
    let changed = false;
    const next: Record<string, T> = {};
    for (const [key, value] of Object.entries(record)) {
      if (validIds.has(key) && !invalidatedIds.has(key)) {
        next[key] = value;
      } else {
        changed = true;
      }
    }
    return changed ? next : record;
  }

  $effect(() => {
    const nextKey = collisionKey;
    if (nextKey !== prevCollisionKey) {
      prevCollisionKey = nextKey;
      noteRename = "";
    }
  });

  interface PlanValidityState {
    validMatchIds: Set<string>;
    validCreateIds: Set<string>;
    validRenameIds: Set<string>;
    invalidatedIds: Set<string>;
    nextMatchEntityIds: Map<string, string>;
    nextItemKinds: Map<string, OneShotPlanItem["kind"]>;
  }

  function trackMatchEntity(
    itemId: string,
    entityId: string,
    state: PlanValidityState,
  ) {
    state.validMatchIds.add(itemId);
    state.nextMatchEntityIds.set(itemId, entityId);
    const prevEntityId = prevMatchEntityIds.get(itemId);
    if (prevEntityId !== undefined && prevEntityId !== entityId) {
      state.invalidatedIds.add(itemId);
    }
  }

  function trackPlanItem(item: OneShotPlanItem, state: PlanValidityState) {
    const prevKind = prevItemKinds.get(item.itemId);
    state.nextItemKinds.set(item.itemId, item.kind);
    if (prevKind !== undefined && prevKind !== item.kind) {
      state.invalidatedIds.add(item.itemId);
    }
    if (item.kind === "match") {
      state.validRenameIds.add(item.itemId);
      trackMatchEntity(item.itemId, item.entityId, state);
      return;
    }
    state.validCreateIds.add(item.itemId);
    if (item.draft.collision) {
      state.validRenameIds.add(item.itemId);
    }
  }

  $effect(() => {
    const state: PlanValidityState = {
      validMatchIds: new Set<string>(),
      validCreateIds: new Set<string>(),
      validRenameIds: new Set<string>(),
      invalidatedIds: new Set<string>(),
      nextMatchEntityIds: new Map<string, string>(),
      nextItemKinds: new Map<string, OneShotPlanItem["kind"]>(),
    };

    for (const item of plan.npcs) trackPlanItem(item, state);
    for (const item of plan.locations) trackPlanItem(item, state);
    for (const mention of plan.mentions) {
      trackMatchEntity(mention.itemId, mention.entityId, state);
    }

    prevMatchEntityIds = state.nextMatchEntityIds;
    prevItemKinds = state.nextItemKinds;

    untrack(() => {
      matchActionOverrides = pruneRecord(
        matchActionOverrides,
        state.validMatchIds,
        state.invalidatedIds,
      );
      createTickOverrides = pruneRecord(
        createTickOverrides,
        state.validCreateIds,
        state.invalidatedIds,
      );
      renames = pruneRecord(
        renames,
        state.validRenameIds,
        state.invalidatedIds,
      );
    });
  });

  const labelClass =
    "text-helper font-bold uppercase tracking-wider text-chrome-text";
  const inputClass =
    "w-full rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text outline-none focus:border-chrome-accent disabled:opacity-50";

  function actionFor(
    itemId: string,
    fallback: OneShotMatchAction,
  ): OneShotMatchAction {
    return matchActionOverrides[itemId] ?? fallback;
  }

  function isCreateTicked(itemId: string, fallback: boolean): boolean {
    return createTickOverrides[itemId] ?? fallback;
  }

  function renameErrorFor(item: OneShotMatchedEntityItem): string | null {
    if (actionFor(item.itemId, item.action) !== "create" || !item.createDraft) {
      return null;
    }
    return getMatchedCreateRenameError(item, renames[item.itemId]);
  }

  const hasRenameErrors = $derived(
    !spoilerShielded &&
      [...plan.npcs, ...plan.locations].some(
        (item) => item.kind === "match" && renameErrorFor(item) !== null,
      ),
  );

  function collectItems(items: readonly OneShotPlanItem[]) {
    const matchActions: Record<string, OneShotMatchAction> = {};
    const createTicks: Record<string, boolean> = {};
    for (const item of items) {
      if (item.kind === "match") {
        matchActions[item.itemId] = actionFor(item.itemId, item.action);
      } else {
        createTicks[item.itemId] = isCreateTicked(item.itemId, item.ticked);
      }
    }
    return { matchActions, createTicks };
  }

  function save() {
    if (hasRenameErrors) return;
    const npcState = collectItems(plan.npcs);
    const locationState = collectItems(plan.locations);
    const mentionActions: Record<string, OneShotMatchAction> = {};
    for (const mention of plan.mentions) {
      mentionActions[mention.itemId] = actionFor(
        mention.itemId,
        mention.action,
      );
    }

    const trimmedRenames: Record<string, string> = {};
    for (const [key, value] of Object.entries(renames)) {
      const trimmed = value.trim();
      if (trimmed) trimmedRenames[key] = trimmed;
    }

    const noteTitle =
      plan.note.collision && noteRename.trim()
        ? noteRename.trim()
        : plan.note.title;

    onSave({
      noteTitle,
      gmOnly,
      renames: trimmedRenames,
      createTicks: { ...npcState.createTicks, ...locationState.createTicks },
      matchActions: {
        ...npcState.matchActions,
        ...locationState.matchActions,
        ...mentionActions,
      },
      ...(plan.source ? { sourceTicked, sourceLabel } : {}),
    });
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
      <strong>{plan.note.title}</strong> is saved as a Note.
    </p>

    {#if plan.note.collision}
      <p
        class="text-helper text-chrome-accent"
        data-testid="note-collision-warning"
      >
        An entry with this name already exists in your vault. Keep both, or type
        a new name below.
      </p>
      <label class="flex flex-col gap-1 text-helper text-chrome-muted">
        <span>Rename {plan.note.title}</span>
        <input
          type="text"
          class={inputClass}
          bind:value={noteRename}
          disabled={busy}
          placeholder="Optional replacement title"
        />
      </label>
    {/if}

    <label
      class="flex cursor-pointer items-center gap-2 text-xs text-chrome-text"
    >
      <input
        type="checkbox"
        checked={gmOnly}
        disabled={busy}
        onchange={(e) => (gmOnlyOverride = e.currentTarget.checked)}
        class="accent-chrome-accent"
        data-testid="one-shot-gm-only-toggle"
      />
      <span>Keep adventure details GM-only (hidden from players)</span>
    </label>
  </div>

  {#if plan.source}
    <SaveStepSourceLink
      bind:ticked={sourceTicked}
      bind:label={sourceLabel}
      options={plan.source.labelOptions}
      checkboxText="Link to the entity you opened this from"
      selectLabel="Link label"
      selectClass={inputClass}
      labelClass="flex flex-col gap-1 text-helper text-chrome-muted"
    />
  {/if}

  {#if spoilerShielded}
    <p
      class="rounded border border-chrome-border/70 bg-chrome-bg/40 px-3 py-2 text-helper text-chrome-muted"
      data-testid="one-shot-save-spoiler-note"
    >
      NPC, location, and mention details are hidden until you reveal the
      adventure. Saving now saves the adventure note as GM-only without
      revealing spoilers.
    </p>
  {:else}
    {#each [{ legend: "Cast & NPCs", items: plan.npcs }, { legend: "Scene locations", items: plan.locations }] as group (group.legend)}
      <OneShotSaveItemGroup
        legend={group.legend}
        items={group.items}
        {busy}
        {inputClass}
        {actionFor}
        {isCreateTicked}
        {renames}
        {renameErrorFor}
        onMatchAction={(id, action) => {
          matchActionOverrides = { ...matchActionOverrides, [id]: action };
        }}
        onCreateTick={(id, checked) => {
          createTickOverrides = { ...createTickOverrides, [id]: checked };
        }}
        onRename={(id, value) => {
          renames = { ...renames, [id]: value };
        }}
      />
    {/each}

    <OneShotSaveMentionsGroup
      mentions={plan.mentions}
      {busy}
      {actionFor}
      onToggle={(id, checked) => {
        matchActionOverrides = {
          ...matchActionOverrides,
          [id]: checked ? "link" : "skip",
        };
      }}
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
      disabled={busy || hasRenameErrors}
      onclick={save}
    >
      {busy ? "Saving…" : "Save"}
    </button>
  </div>
</section>
