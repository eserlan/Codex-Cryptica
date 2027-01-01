<script lang="ts">
  let {
    isCompleted,
    kindLabel,
    subtitleSubject,
    activeVaultName,
    closeAriaLabel,
    busy,
    onClose,
  }: {
    isCompleted: boolean;
    kindLabel: string;
    subtitleSubject: string;
    activeVaultName: string;
    closeAriaLabel: string;
    busy: boolean;
    onClose: () => void;
  } = $props();
</script>

<div
  class="flex items-start justify-between gap-3 border-b border-chrome-border bg-chrome-bg px-5 py-4"
>
  <div class="min-w-0 flex-1">
    <div class="flex flex-wrap items-center gap-2">
      <span
        aria-hidden="true"
        class="icon-[lucide--compass] h-5 w-5 shrink-0 text-chrome-accent"
      ></span>
      <h2
        id="pending-adventure-import-title"
        class="font-header text-lg font-bold text-chrome-text"
      >
        {isCompleted ? "Adventure imported" : "Import adventure"}
      </h2>
      <span
        class="rounded border border-chrome-muted bg-chrome-surface px-2 py-0.5 text-helper text-chrome-text"
      >
        {kindLabel}
      </span>
    </div>
    <p
      id="pending-adventure-import-description"
      class="mt-1 text-xs text-chrome-muted"
    >
      {#if isCompleted}
        <strong>{subtitleSubject}</strong> is ready in {activeVaultName}.
      {:else}
        Review how <strong>{subtitleSubject}</strong> will be added to your vault
        before anything is written.
      {/if}
    </p>
  </div>
  <button
    type="button"
    onclick={onClose}
    disabled={busy}
    class="rounded-lg p-1.5 text-chrome-text transition-colors enabled:hover:bg-chrome-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent disabled:cursor-not-allowed disabled:bg-chrome-surface disabled:text-chrome-muted"
    aria-label={closeAriaLabel}
    title={closeAriaLabel}
  >
    <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
  </button>
</div>
