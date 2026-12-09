<script lang="ts">
  import type { MirrorPendingEntry } from "@codex/sync-engine";

  let {
    conflicts,
    errors,
    isBusy,
    onLoadFromFolder,
    onSaveToFolder,
    onRetryPending,
    onDismiss,
  }: {
    conflicts: MirrorPendingEntry[];
    errors: MirrorPendingEntry[];
    isBusy: boolean;
    onLoadFromFolder: () => void;
    onSaveToFolder: () => void;
    onRetryPending?: () => void;
    onDismiss?: (filePath: string) => void;
  } = $props();

  const items = $derived([...conflicts, ...errors]);

  function describeReason(entry: MirrorPendingEntry): string {
    if (entry.status === "error") {
      return entry.lastError || "Could not write to folder";
    }
    switch (entry.conflictReason) {
      case "external_edit":
        return "Modified outside Codex";
      case "external_delete":
        return "Deleted outside Codex";
      case "external_create":
        return "Already exists in folder";
      default:
        return "Differs from folder copy";
    }
  }
</script>

{#if items.length > 0}
  <div
    class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-3"
  >
    <div class="flex items-center gap-2 text-xs font-bold text-theme-text">
      <span
        class="icon-[lucide--alert-triangle] w-4 h-4 text-theme-text shrink-0"
        aria-hidden="true"
      ></span>
      <span>
        Automatic mirroring paused for {items.length}
        {items.length === 1 ? "file" : "files"}
      </span>
    </div>

    <ul class="space-y-1.5 text-xs">
      {#each items as entry (entry.filePath)}
        <li
          class="flex flex-wrap items-center justify-between gap-2 rounded bg-theme-surface px-2.5 py-1.5 border border-theme-border/40"
        >
          <span class="font-mono text-theme-text truncate min-w-0 max-w-full"
            >{entry.filePath}</span
          >
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-theme-text">{describeReason(entry)}</span>
            {#if onDismiss}
              <button
                type="button"
                disabled={isBusy}
                onclick={() => onDismiss(entry.filePath)}
                class="px-2 py-0.5 rounded border border-theme-text/60 bg-theme-surface text-xs font-medium text-theme-text hover:border-theme-primary disabled:cursor-not-allowed"
              >
                Dismiss
              </button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>

    <div class="flex flex-wrap items-center gap-2 pt-1">
      <button
        type="button"
        disabled={isBusy}
        onclick={onLoadFromFolder}
        class="px-3 py-1.5 rounded border border-theme-text/70 bg-theme-surface text-xs font-semibold text-theme-text hover:border-theme-primary"
      >
        Load from folder
      </button>
      <button
        type="button"
        disabled={isBusy}
        onclick={onSaveToFolder}
        class="px-3 py-1.5 rounded bg-theme-primary text-theme-on-primary text-xs font-semibold hover:brightness-110"
      >
        Save to folder
      </button>
      {#if errors.length > 0 && onRetryPending}
        <button
          type="button"
          disabled={isBusy}
          onclick={onRetryPending}
          class="px-3 py-1.5 rounded border border-theme-text/70 bg-theme-surface text-xs font-semibold text-theme-text hover:border-theme-primary"
        >
          Retry pending
        </button>
      {/if}
    </div>
  </div>
{/if}
