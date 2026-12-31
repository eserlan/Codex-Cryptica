<script lang="ts">
  import type {
    OneShotMatchAction,
    OneShotMatchedEntityItem,
  } from "generator-engine/one-shot-save";

  let {
    mentions,
    busy = false,
    actionFor,
    onToggle,
  }: {
    mentions: readonly OneShotMatchedEntityItem[];
    busy?: boolean;
    actionFor: (
      itemId: string,
      fallback: OneShotMatchAction,
    ) => OneShotMatchAction;
    onToggle: (itemId: string, checked: boolean) => void;
  } = $props();

  const MENTION_PAGE_SIZE = 20;
  let visibleMentionLimit = $state(MENTION_PAGE_SIZE);
  const visibleMentions = $derived(mentions.slice(0, visibleMentionLimit));
  const remainingMentions = $derived(
    Math.max(0, mentions.length - visibleMentions.length),
  );
</script>

{#if mentions.length}
  <fieldset class="flex flex-col gap-2">
    <legend class="text-helper font-bold text-chrome-muted">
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
          onchange={(e) => onToggle(mention.itemId, e.currentTarget.checked)}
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
        class="self-start rounded border border-chrome-muted bg-chrome-bg px-2.5 py-1 text-helper font-semibold text-chrome-text transition-colors hover:border-chrome-accent disabled:opacity-50"
        disabled={busy}
        onclick={() => (visibleMentionLimit += MENTION_PAGE_SIZE)}
      >
        Show more ({remainingMentions} remaining)
      </button>
    {/if}
  </fieldset>
{/if}
