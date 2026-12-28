<script lang="ts">
  import { soloThreads } from "#lib/stores/solo-session-instance.js";
  import type { SoloThreadsStore } from "#lib/stores/solo-threads.svelte.js";
  import { basePath } from "#lib/utils/base-path.js";

  const DEFAULT_MAX_VISIBLE = 5;

  interface Props {
    isGuest?: boolean;
    isEmpty?: boolean;
    maxVisible?: number;
    threadsStore?: Pick<SoloThreadsStore, "open">;
  }

  let {
    isGuest = false,
    isEmpty = false,
    maxVisible = DEFAULT_MAX_VISIBLE,
    threadsStore = soloThreads,
  }: Props = $props();

  const openThreads = $derived(threadsStore.open);
  const visibleThreads = $derived(openThreads.slice(0, maxVisible));
  const overflowCount = $derived(Math.max(0, openThreads.length - maxVisible));
  const isVisible = $derived(!isGuest && !isEmpty && openThreads.length > 0);
</script>

{#if isVisible}
  <section
    data-testid="front-page-open-threads"
    aria-labelledby="front-page-open-threads-heading"
    class="rounded-3xl border border-theme-border/70 bg-theme-surface/70 shadow-lg space-y-4 max-md:panel-flat md:p-6 md:backdrop-blur-sm"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <div
          class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-theme-primary text-theme-on-primary"
        >
          <span aria-hidden="true" class="icon-[lucide--list-todo] h-4 w-4"
          ></span>
        </div>
        <div class="flex items-center gap-2">
          <h2
            id="front-page-open-threads-heading"
            class="text-base font-bold text-theme-text font-header"
          >
            Open Threads
          </h2>
          <span
            class="rounded-full border border-theme-border bg-theme-bg px-2 py-0.5 text-xs font-medium text-theme-text"
          >
            {openThreads.length}
          </span>
        </div>
      </div>

      <a
        href="{basePath()}/play"
        class="inline-flex min-h-11 sm:min-h-8 items-center gap-1.5 rounded-full border border-theme-border bg-theme-bg px-4 py-1.5 text-xs font-semibold text-theme-text transition-colors hover:bg-theme-primary hover:text-theme-on-primary hover:border-theme-primary"
      >
        <span>Manage in Play</span>
        <span aria-hidden="true" class="icon-[lucide--arrow-right] h-3.5 w-3.5"
        ></span>
      </a>
    </div>

    <ul class="space-y-2">
      {#each visibleThreads as thread (thread.id)}
        <li
          class="flex items-center justify-between gap-3 rounded-xl border border-theme-border/60 bg-theme-bg/50 px-3.5 py-2.5"
        >
          <span class="min-w-0 truncate text-sm font-medium text-theme-text">
            {thread.title}
          </span>
          <span
            class="shrink-0 rounded-full border border-theme-border/70 bg-theme-surface px-2.5 py-0.5 text-xs capitalize text-theme-text"
          >
            {thread.kind}
          </span>
        </li>
      {/each}
    </ul>

    {#if overflowCount > 0}
      <p
        data-testid="front-page-open-threads-overflow"
        class="text-xs text-theme-text"
      >
        +{overflowCount} more open {overflowCount === 1 ? "thread" : "threads"} in
        Play
      </p>
    {/if}
  </section>
{/if}
