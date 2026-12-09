<script lang="ts">
  let {
    isRetrying = false,
    message = null,
    actionLabel = "Retry",
    primaryButtonRef = $bindable<HTMLButtonElement | null>(null),
    onRetry,
    onDiscard,
  }: {
    isRetrying?: boolean;
    message?: string | null;
    actionLabel?: string;
    primaryButtonRef?: HTMLButtonElement | null;
    onRetry: () => void;
    onDiscard: () => void;
  } = $props();
</script>

<div
  role="alert"
  class="fixed bottom-4 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 flex-col gap-3 rounded-xl border border-theme-danger/40 bg-theme-surface p-4 text-sm text-theme-text shadow-xl"
>
  <div class="flex items-start gap-2">
    <span
      class="icon-[lucide--alert-circle] mt-0.5 h-4 w-4 shrink-0 text-theme-text"
      aria-hidden="true"
    ></span>
    <div class="space-y-1">
      <p class="font-medium text-theme-text">
        Your generated draft hasn't been added yet.
      </p>
      <p class="text-xs text-theme-text">
        {message ?? "It's still saved in this browser."}
      </p>
    </div>
  </div>
  <div class="flex justify-end gap-2">
    <button
      type="button"
      onclick={onDiscard}
      disabled={isRetrying}
      class="rounded-lg border border-theme-text px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-text hover:bg-theme-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text disabled:cursor-not-allowed disabled:opacity-100"
    >
      Discard
    </button>
    <button
      bind:this={primaryButtonRef}
      type="button"
      onclick={onRetry}
      disabled={isRetrying}
      class="rounded-lg bg-theme-primary px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text disabled:cursor-not-allowed disabled:opacity-100"
    >
      {actionLabel}
    </button>
  </div>
</div>
