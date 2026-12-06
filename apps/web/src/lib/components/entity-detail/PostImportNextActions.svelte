<script lang="ts">
  import type { PostImportAction } from "#lib/services/post-import-actions.js";

  let {
    actions,
    importedCount,
    isFirstRunVault,
    onAction,
    onDismiss,
  }: {
    actions: PostImportAction[];
    importedCount: number;
    isFirstRunVault: boolean;
    onAction: (action: PostImportAction) => void;
    onDismiss: () => void;
  } = $props();
</script>

<section
  aria-label="Continue building"
  data-testid="post-import-next-actions"
  class="mx-4 mt-3 rounded-xl border border-theme-border bg-theme-surface p-3 md:mx-6"
>
  <div class="flex items-start justify-between gap-2">
    <div class="min-w-0">
      <div class="flex flex-wrap items-center gap-2">
        <span
          aria-hidden="true"
          class="icon-[lucide--sparkles] h-4 w-4 shrink-0 text-theme-primary"
        ></span>
        <h3 class="text-xs font-semibold text-theme-text">Continue building</h3>
        {#if importedCount > 1}
          <span
            class="rounded-full bg-theme-primary px-2 py-0.5 text-xs font-medium text-theme-on-primary"
          >
            {importedCount} entries imported
          </span>
        {/if}
      </div>
      {#if isFirstRunVault}
        <p class="mt-1 text-xs text-theme-text">
          Saved locally in this browser — no account needed.
        </p>
      {/if}
    </div>

    <button
      type="button"
      onclick={onDismiss}
      aria-label="Dismiss next actions"
      title="Dismiss next actions"
      class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-theme-icon-interactive transition hover:bg-theme-primary/10 hover:text-theme-text md:min-h-6 md:min-w-6 cursor-pointer"
    >
      <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
    </button>
  </div>

  <div class="mt-2.5 flex flex-col gap-1.5">
    {#each actions as action (action.id)}
      <button
        type="button"
        onclick={() => onAction(action)}
        data-testid={`post-import-action-${action.id}`}
        class="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-left transition hover:border-theme-primary hover:bg-theme-primary/10 md:min-h-9 cursor-pointer"
      >
        <span
          aria-hidden="true"
          class="{action.icon} h-4 w-4 shrink-0 text-theme-text"
        ></span>
        <span class="min-w-0 flex-1">
          <span class="block text-xs font-medium text-theme-text">
            {action.label}
          </span>
          <span class="block text-xs text-theme-text">
            {action.description}
          </span>
        </span>
        <span
          aria-hidden="true"
          class="icon-[lucide--chevron-right] h-4 w-4 shrink-0 text-theme-icon-interactive"
        ></span>
      </button>
    {/each}
  </div>
</section>
