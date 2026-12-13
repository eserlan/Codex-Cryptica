<script lang="ts">
  import {
    isRecordFieldGmOnly,
    type AdventureJsonScene,
  } from "@codex/adventure-engine";

  let {
    packageId,
    hash,
    hash8,
    candidates,
    selected = $bindable(0),
  }: {
    packageId: string;
    hash: string;
    hash8: string;
    candidates: AdventureJsonScene[];
    selected?: number;
  } = $props();

  const pageSize = 20;
  let page = $state(0);
  const pageCount = $derived(Math.ceil(candidates.length / pageSize));
  const pageStart = $derived(page * pageSize);
  const visibleCandidates = $derived(
    candidates.slice(pageStart, pageStart + pageSize),
  );

  function startCandidateDisplay(scene: AdventureJsonScene): {
    detailsHidden: boolean;
    title: string;
    summary?: string;
  } {
    const hideTitle = isRecordFieldGmOnly(scene, "title");
    const hideSummary = isRecordFieldGmOnly(scene, "summary");
    if (scene.visibility === "gm-only" || (hideTitle && hideSummary)) {
      return {
        detailsHidden: true,
        title: "Alternative start (details hidden)",
      };
    }
    return {
      detailsHidden: false,
      title: hideTitle ? "Alternative start (title hidden)" : scene.title,
      summary: hideSummary ? undefined : scene.summary,
    };
  }
</script>

<fieldset class="min-w-0 space-y-1">
  <legend class="text-sm font-medium text-theme-text">Starting point</legend>
  {#each visibleCandidates as scene, offset (pageStart + offset)}
    {@const display = startCandidateDisplay(scene)}
    <label
      class="flex min-h-10 cursor-pointer items-start gap-2 rounded-md border border-theme-border p-2 text-sm text-theme-text"
    >
      <input
        type="radio"
        class="mt-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        name="approved-package-start-{hash}"
        value={String(pageStart + offset)}
        checked={selected === pageStart + offset}
        onchange={() => (selected = pageStart + offset)}
        data-testid="approved-package-start-option-{packageId}-{hash8}-{pageStart +
          offset}"
      />
      <span class="min-w-0 break-words">
        {#if display.detailsHidden}
          {display.title}
        {:else}
          <span class="font-medium">{display.title}</span>
          {#if display.summary}
            <span class="block text-xs">{display.summary}</span>
          {/if}
        {/if}
      </span>
    </label>
  {/each}
  {#if pageCount > 1}
    <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
      <p class="text-xs text-theme-text" aria-live="polite">
        Showing {pageStart + 1}–{Math.min(
          pageStart + pageSize,
          candidates.length,
        )}
        of {candidates.length} starting points
      </p>
      <div class="flex gap-2">
        <button
          type="button"
          class="min-h-10 rounded-md border border-theme-text px-3 text-sm text-theme-text disabled:cursor-not-allowed"
          disabled={page === 0}
          onclick={() => (page = Math.max(0, page - 1))}
        >
          Previous starts
        </button>
        <button
          type="button"
          class="min-h-10 rounded-md border border-theme-text px-3 text-sm text-theme-text disabled:cursor-not-allowed"
          disabled={page >= pageCount - 1}
          onclick={() => (page = Math.min(pageCount - 1, page + 1))}
        >
          Next starts
        </button>
      </div>
    </div>
  {/if}
</fieldset>
