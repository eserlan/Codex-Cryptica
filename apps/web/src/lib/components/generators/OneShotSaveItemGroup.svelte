<script lang="ts">
  import type {
    OneShotMatchAction,
    OneShotMatchedEntityItem,
    OneShotPlanItem,
  } from "generator-engine/one-shot-save";
  import OneShotSaveMatchRow from "./OneShotSaveMatchRow.svelte";

  let {
    legend,
    items,
    busy = false,
    inputClass,
    actionFor,
    isCreateTicked,
    renames,
    renameErrorFor,
    onMatchAction,
    onCreateTick,
    onRename,
  }: {
    legend: string;
    items: readonly OneShotPlanItem[];
    busy?: boolean;
    inputClass: string;
    actionFor: (
      itemId: string,
      fallback: OneShotMatchAction,
    ) => OneShotMatchAction;
    isCreateTicked: (itemId: string, fallback: boolean) => boolean;
    renames: Record<string, string>;
    renameErrorFor?: (item: OneShotMatchedEntityItem) => string | null;
    onMatchAction: (itemId: string, action: OneShotMatchAction) => void;
    onCreateTick: (itemId: string, checked: boolean) => void;
    onRename: (itemId: string, value: string) => void;
  } = $props();

  function entityTypeLabel(type: "character" | "location"): string {
    return type === "character" ? "Character" : "Location";
  }
</script>

{#if items.length}
  <fieldset class="flex flex-col gap-2">
    <legend class="text-helper font-bold text-chrome-muted">{legend}</legend>
    {#each items as item (item.itemId)}
      {#if item.kind === "match"}
        <OneShotSaveMatchRow
          {item}
          {busy}
          {inputClass}
          currentAction={actionFor(item.itemId, item.action)}
          renameValue={renames[item.itemId] ?? ""}
          renameError={renameErrorFor?.(item) ?? null}
          onMatchAction={(action) => onMatchAction(item.itemId, action)}
          onRename={(value) => onRename(item.itemId, value)}
        />
      {:else}
        <div class="flex flex-col gap-1">
          <label
            class="flex cursor-pointer items-center gap-2 text-xs text-chrome-text"
          >
            <input
              type="checkbox"
              checked={isCreateTicked(item.itemId, item.ticked)}
              disabled={busy}
              onchange={(e) =>
                onCreateTick(item.itemId, e.currentTarget.checked)}
              class="accent-chrome-accent"
            />
            <span>
              Create {item.draft.title} as a {entityTypeLabel(item.entityType)} ({item.relationLabel})
            </span>
          </label>
          {#if item.draft.collision}
            <p class="ml-6 text-helper text-chrome-accent">
              Already in your vault.
            </p>
            <label
              class="ml-6 flex flex-col gap-1 text-helper text-chrome-muted"
            >
              <span>Name for {item.draft.title}</span>
              <input
                type="text"
                class={inputClass}
                value={renames[item.itemId] ?? ""}
                disabled={busy}
                oninput={(e) => onRename(item.itemId, e.currentTarget.value)}
              />
            </label>
          {/if}
        </div>
      {/if}
    {/each}
  </fieldset>
{/if}
