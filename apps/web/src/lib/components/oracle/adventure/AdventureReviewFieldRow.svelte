<script lang="ts">
  import AdventureReviewFieldGmBadge from "./AdventureReviewFieldGmBadge.svelte";
  import {
    hasFieldGmBadge,
    type FieldVisibilityRecord,
  } from "./adventure-review-collection-helpers.js";

  let {
    record,
    field,
    text,
    prefix = "",
    textClass = "text-xs text-theme-text",
    alwaysGmWhenPlayerVisible = false,
  }: {
    record: FieldVisibilityRecord;
    field: string;
    text: string;
    prefix?: string;
    textClass?: string;
    alwaysGmWhenPlayerVisible?: boolean;
  } = $props();

  const showGmBadge = $derived(
    alwaysGmWhenPlayerVisible
      ? record.visibility !== "gm-only"
      : hasFieldGmBadge(record, field),
  );
</script>

<div class="flex flex-wrap items-start gap-2">
  <p class={textClass}>{prefix}{text}</p>
  {#if showGmBadge}
    <AdventureReviewFieldGmBadge />
  {/if}
</div>
