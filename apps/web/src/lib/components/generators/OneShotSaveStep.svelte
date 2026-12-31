<script lang="ts">
  import type {
    OneShotMatchAction,
    OneShotPlanItem,
    OneShotSavePlan,
  } from "generator-engine/one-shot-save";
  import type { OneShotSaveChoices } from "#lib/services/generators/one-shot-vault-save.js";
  import OneShotSaveItemGroup from "./OneShotSaveItemGroup.svelte";
  import SaveStepSourceLink from "./SaveStepSourceLink.svelte";

  let {
    plan,
    busy = false,
    onSave,
    onCancel,
  }: {
    plan: OneShotSavePlan;
    busy?: boolean;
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

  const MENTION_PAGE_SIZE = 20;
  let visibleMentionLimit = $state(MENTION_PAGE_SIZE);
  const visibleMentions = $derived(plan.mentions.slice(0, visibleMentionLimit));
  const remainingMentions = $derived(
    Math.max(0, plan.mentions.length - visibleMentions.length),
  );

  const gmOnly = $derived(gmOnlyOverride ?? plan.note.gmOnly);

  const labelClass =
    "text-meta font-bold uppercase tracking-wider text-chrome-text";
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

    onSave({
      noteTitle: noteRename.trim() || plan.note.title,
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
        class="text-micro text-chrome-accent"
        data-testid="note-collision-warning"
      >
        An entry with this name already exists in your vault. Keep both, or type
        a new name below.
      </p>
      <label class="flex flex-col gap-1 text-micro text-chrome-muted">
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
      labelClass="flex flex-col gap-1 text-micro text-chrome-muted"
    />
  {/if}

  {#each [{ legend: "Cast & NPCs", items: plan.npcs }, { legend: "Scene locations", items: plan.locations }] as group (group.legend)}
    <OneShotSaveItemGroup
      legend={group.legend}
      items={group.items}
      {busy}
      {inputClass}
      {actionFor}
      {isCreateTicked}
      {renames}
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

  {#if plan.mentions.length}
    <fieldset class="flex flex-col gap-2">
      <legend class="text-micro font-bold text-chrome-muted">
        Mentioned existing entries
      </legend>
      {#each visibleMentions as mention (mention.itemId)}
        <label
          class="flex cursor-pointer items-center gap-2 text-xs text-chrome-text"
        >
          <input
            type="checkbox"
            checked={actionFor(mention.itemId, mention.action) === "link"}
            disabled={busy}
            onchange={(e) => {
              matchActionOverrides = {
                ...matchActionOverrides,
                [mention.itemId]: e.currentTarget.checked ? "link" : "skip",
              };
            }}
            class="accent-chrome-accent"
          />
          <span>
            Link {mention.entityTitle} ({mention.entityType} · {mention.relationLabel})
          </span>
        </label>
      {/each}
      {#if remainingMentions > 0}
        <button
          type="button"
          class="self-start rounded border border-chrome-muted bg-chrome-bg px-2.5 py-1 text-micro font-semibold text-chrome-text transition-colors hover:border-chrome-accent disabled:opacity-50"
          disabled={busy}
          onclick={() => (visibleMentionLimit += MENTION_PAGE_SIZE)}
        >
          Show more ({remainingMentions} remaining)
        </button>
      {/if}
    </fieldset>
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
      disabled={busy}
      onclick={save}
    >
      {busy ? "Saving…" : "Save"}
    </button>
  </div>
</section>
