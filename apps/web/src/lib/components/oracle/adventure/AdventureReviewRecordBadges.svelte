<script lang="ts">
  import type {
    EpistemicStatus,
    SourceReference,
    Visibility,
  } from "@codex/adventure-engine";
  import {
    gmOnlyFieldsOf,
    type FieldVisibilityRecord,
  } from "./adventure-review-collection-helpers.js";
  import AdventureReviewEpistemicBadge from "./AdventureReviewEpistemicBadge.svelte";
  import AdventureReviewFieldGmBadge from "./AdventureReviewFieldGmBadge.svelte";
  import AdventureReviewSourceCitation from "./AdventureReviewSourceCitation.svelte";
  import AdventureReviewUnresolvedMarker from "./AdventureReviewUnresolvedMarker.svelte";

  type ReviewBadgeRecord = FieldVisibilityRecord & {
    id: string;
    epistemicStatus: EpistemicStatus;
    sourceRef?: SourceReference;
    visibility?: Visibility;
  };

  let {
    collection,
    index,
    record,
    unresolvedCount,
    showVisibility = true,
  }: {
    collection: string;
    index: number;
    record: ReviewBadgeRecord;
    unresolvedCount: number;
    showVisibility?: boolean;
  } = $props();

  const gmFields = $derived(
    record.visibility === "gm-only" ? [] : gmOnlyFieldsOf(record),
  );
</script>

<AdventureReviewSourceCitation sourceRef={record.sourceRef} />
<AdventureReviewUnresolvedMarker entityId={record.id} count={unresolvedCount} />
{#if showVisibility && record.visibility}
  <span
    class="rounded-full border border-theme-border bg-theme-surface px-2 py-0.5 text-xs font-medium text-theme-text"
  >
    {record.visibility === "gm-only" ? "GM-only" : "Player-visible"}
  </span>
{/if}
{#if gmFields.length > 0}
  <AdventureReviewFieldGmBadge
    label={`${gmFields.length} ${gmFields.length === 1 ? "field" : "fields"} GM-only`}
    testId="review-{collection}-field-visibility-badge-{index}"
  />
{/if}
<AdventureReviewEpistemicBadge status={record.epistemicStatus} />
