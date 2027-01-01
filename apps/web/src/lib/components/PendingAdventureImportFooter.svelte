<script lang="ts">
  let {
    busy = false,
    isSwitchingVault = false,
    canImport = false,
    canFallbackSave = false,
    onDiscard,
    onKeepForLater,
    onFallbackSave = undefined,
    onImport,
  }: {
    busy?: boolean;
    isSwitchingVault?: boolean;
    canImport?: boolean;
    canFallbackSave?: boolean;
    onDiscard: () => void;
    onKeepForLater: () => void;
    onFallbackSave?: () => void;
    onImport: () => void;
  } = $props();

  const isBusy = $derived(busy || isSwitchingVault);
</script>

<div
  class="flex flex-wrap items-center justify-between gap-2 border-t border-chrome-border bg-chrome-bg px-5 py-3.5"
>
  <div class="flex flex-wrap items-center gap-2">
    <button
      type="button"
      disabled={isBusy}
      onclick={onDiscard}
      class="rounded-lg border border-chrome-danger bg-chrome-bg px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-danger transition-colors enabled:hover:bg-chrome-danger/10 disabled:cursor-not-allowed disabled:border-chrome-border disabled:bg-chrome-surface disabled:text-chrome-muted"
    >
      Discard
    </button>
    <button
      type="button"
      disabled={isBusy}
      onclick={onKeepForLater}
      class="rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-text transition-colors enabled:hover:border-chrome-accent disabled:cursor-not-allowed disabled:border-chrome-border disabled:bg-chrome-surface disabled:text-chrome-muted"
    >
      Keep for later
    </button>
  </div>

  <div class="flex flex-wrap items-center gap-2">
    {#if canFallbackSave && onFallbackSave}
      <button
        type="button"
        disabled={isBusy}
        onclick={onFallbackSave}
        class="rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-text transition-colors enabled:hover:border-chrome-accent disabled:cursor-not-allowed disabled:border-chrome-border disabled:bg-chrome-surface disabled:text-chrome-muted"
      >
        Save as single note
      </button>
    {/if}
    <button
      type="button"
      disabled={!canImport}
      aria-busy={busy}
      onclick={onImport}
      class="inline-flex items-center gap-2 rounded-lg border border-transparent bg-chrome-accent px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-on-accent transition-opacity enabled:hover:opacity-90 disabled:cursor-not-allowed disabled:border-chrome-border disabled:bg-chrome-surface disabled:text-chrome-muted"
    >
      {#if busy}
        <span
          aria-hidden="true"
          class="icon-[lucide--loader-2] h-3.5 w-3.5 animate-spin"
        ></span>
        Importing…
      {:else}
        Import adventure
      {/if}
    </button>
  </div>
</div>
