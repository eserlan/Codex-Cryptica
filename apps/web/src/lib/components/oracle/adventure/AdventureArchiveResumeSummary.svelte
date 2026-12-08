<script lang="ts">
  import type { AdventureArchiveEntry } from "#lib/services/adventure/adventure-session-repository.js";

  let {
    entry,
    isReadable,
  }: {
    entry: AdventureArchiveEntry;
    isReadable: boolean;
  } = $props();

  const openThreads = $derived(entry.openThreads ?? []);
  const openThreadCount = $derived(entry.openThreadCount ?? openThreads.length);
  const visible = $derived(
    isReadable &&
      Boolean(entry.lastLocation || entry.recapSnippet || openThreadCount > 0),
  );
</script>

{#if visible}
  <span
    class="mt-0.5 flex w-full min-w-0 flex-col gap-1 text-xs text-theme-text/90"
    data-testid="archive-entry-resume-summary"
  >
    {#if entry.lastLocation}
      <span
        class="inline-flex min-w-0 items-center gap-1 font-medium text-theme-text"
        data-testid="archive-entry-location"
      >
        <span
          class="icon-[lucide--map-pin] h-3.5 w-3.5 shrink-0"
          aria-hidden="true"
        ></span>
        <span class="truncate">{entry.lastLocation}</span>
      </span>
    {/if}
    {#if entry.recapSnippet}
      <span
        class="line-clamp-2 break-words leading-snug text-theme-text/85"
        data-testid="archive-entry-recap"
      >
        {entry.recapSnippet}
      </span>
    {/if}
    {#if openThreadCount > 0}
      <span
        class="flex flex-wrap items-center gap-1.5 pt-0.5"
        data-testid="archive-entry-open-threads"
      >
        <span
          class="inline-flex items-center gap-1 rounded-full border border-theme-border bg-theme-bg/70 px-2 py-0.5 text-xs font-medium text-theme-text"
        >
          <span
            class="icon-[lucide--bookmark] h-3 w-3 shrink-0"
            aria-hidden="true"
          ></span>
          <span>
            {`${openThreadCount} ${openThreadCount === 1 ? "open thread" : "open threads"}`}
          </span>
        </span>
        {#each openThreads as thread (thread)}
          <span
            class="max-w-full truncate rounded border border-theme-border/80 bg-theme-surface px-1.5 py-0.5 text-xs text-theme-text/90"
          >
            {thread}
          </span>
        {/each}
      </span>
    {/if}
  </span>
{/if}
