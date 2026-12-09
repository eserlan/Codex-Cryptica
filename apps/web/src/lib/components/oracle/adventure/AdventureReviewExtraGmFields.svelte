<script lang="ts">
  import AdventureReviewFieldGmBadge from "./AdventureReviewFieldGmBadge.svelte";
  import {
    extraGmOnlyFields,
    formatFieldVisibilityLabel,
    type FieldVisibilityRecord,
  } from "./adventure-review-collection-helpers.js";

  let {
    record,
    displayedFields,
  }: {
    record: FieldVisibilityRecord;
    displayedFields: readonly string[];
  } = $props();

  const hiddenFieldLabels = $derived(
    extraGmOnlyFields(record, displayedFields).map(formatFieldVisibilityLabel),
  );
</script>

{#if hiddenFieldLabels.length > 0}
  <div class="flex flex-wrap items-center gap-1.5 text-xs text-theme-text">
    <AdventureReviewFieldGmBadge
      label={`GM-only fields: ${hiddenFieldLabels.join(", ")}`}
    />
  </div>
{/if}
