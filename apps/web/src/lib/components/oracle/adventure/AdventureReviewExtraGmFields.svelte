<script lang="ts">
  import AdventureReviewFieldGmBadge from "./AdventureReviewFieldGmBadge.svelte";
  import {
    extraGmOnlyFields,
    type FieldVisibilityRecord,
  } from "./adventure-review-collection-helpers.js";

  let {
    record,
    displayedFields,
  }: {
    record: FieldVisibilityRecord;
    displayedFields: readonly string[];
  } = $props();

  const hiddenOthers = $derived(extraGmOnlyFields(record, displayedFields));
</script>

{#if hiddenOthers.length > 0}
  <div class="flex flex-wrap items-center gap-1.5 text-xs text-theme-text">
    <AdventureReviewFieldGmBadge
      label={`GM-only fields: ${hiddenOthers.join(", ")}`}
    />
  </div>
{/if}
