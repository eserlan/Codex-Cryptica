<script lang="ts">
  import {
    MAGIC_STATUS_LABELS,
    type MagicPriorityItem,
  } from "generator-engine/magic-evaluator";
  import type { MagicEvaluatorStore } from "#lib/stores/magic-evaluator.svelte.js";

  let {
    store,
    items,
  }: {
    store: MagicEvaluatorStore;
    items: MagicPriorityItem[];
  } = $props();
</script>

<div class="space-y-2.5">
  <h3 class="font-header text-base font-bold text-theme-text">
    Revision priorities ({items.length})
  </h3>
  {#if items.length === 0}
    <p
      class="rounded-xl border border-theme-border bg-theme-bg p-3 text-sm text-theme-text"
    >
      Mark any dimension <strong>Needs revision</strong> or pin an untested dimension
      to build your revision queue.
    </p>
  {:else}
    <ol class="space-y-2.5" data-testid="revision-priority-list">
      {#each items as item, index (item.dimensionId)}
        <li
          class="rounded-xl border border-theme-border bg-theme-bg p-3 space-y-2"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0 space-y-0.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="font-mono text-xs font-bold text-theme-text">
                  #{index + 1}
                </span>
                <a
                  href="#dimension-{item.dimensionId}"
                  class="rounded font-header text-sm font-bold text-theme-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
                >
                  {item.title}
                </a>
                <span
                  class="rounded border border-theme-border px-1.5 py-0.5 text-xs text-theme-text"
                >
                  {MAGIC_STATUS_LABELS[item.status]}
                </span>
              </div>
              {#if item.revisionAction}
                <p class="text-xs leading-relaxed text-theme-text">
                  <strong>Next:</strong>
                  {item.revisionAction}
                </p>
              {:else if item.openQuestions}
                <p class="text-xs leading-relaxed text-theme-text">
                  <strong>Question:</strong>
                  {item.openQuestions}
                </p>
              {/if}
            </div>

            <div class="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={index === 0}
                onclick={() => store.movePriority(item.dimensionId, "up")}
                aria-label="Move {item.title} up in revision priorities"
                title="Move up"
                class="rounded border border-theme-border-interactive bg-theme-surface p-1.5 text-theme-text hover:border-theme-primary disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
              >
                <span
                  class="icon-[lucide--arrow-up] h-3.5 w-3.5"
                  aria-hidden="true"
                ></span>
              </button>
              <button
                type="button"
                disabled={index === items.length - 1}
                onclick={() => store.movePriority(item.dimensionId, "down")}
                aria-label="Move {item.title} down in revision priorities"
                title="Move down"
                class="rounded border border-theme-border-interactive bg-theme-surface p-1.5 text-theme-text hover:border-theme-primary disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
              >
                <span
                  class="icon-[lucide--arrow-down] h-3.5 w-3.5"
                  aria-hidden="true"
                ></span>
              </button>
              {#if item.isPinned && item.status !== "needs-revision"}
                <button
                  type="button"
                  onclick={() => store.togglePriorityPin(item.dimensionId)}
                  aria-label="Remove {item.title} from revision priorities"
                  title="Unpin"
                  class="rounded border border-theme-border-interactive bg-theme-surface p-1.5 text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
                >
                  <span class="icon-[lucide--x] h-3.5 w-3.5" aria-hidden="true"
                  ></span>
                </button>
              {/if}
            </div>
          </div>
        </li>
      {/each}
    </ol>
  {/if}
</div>
