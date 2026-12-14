<script lang="ts">
  let {
    applyError,
    hasExistingImage,
    hasSelection,
    isSaving,
    isGuest,
    onCancel,
    onConfirm,
  }: {
    applyError: string | null;
    hasExistingImage: boolean;
    hasSelection: boolean;
    isSaving: boolean;
    isGuest: boolean;
    onCancel: () => void;
    onConfirm: () => void;
  } = $props();

  const isDisabled = $derived(!hasSelection || isSaving || isGuest);
  const confirmClass = $derived(
    isDisabled
      ? "touch-target inline-flex min-h-11 cursor-not-allowed items-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-surface px-4 py-2 text-xs font-semibold text-theme-text"
      : "touch-target inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-theme-primary px-4 py-2 text-xs font-semibold text-theme-on-primary shadow-xs transition-colors",
  );
  const confirmLabel = $derived(
    isSaving
      ? "Saving…"
      : hasExistingImage
        ? "Replace portrait"
        : "Use portrait",
  );
</script>

<div
  class="flex flex-wrap items-center justify-between gap-3 border-t border-theme-border bg-theme-bg/40 px-4 py-3 md:px-6 md:py-4"
>
  <div class="min-w-0 flex-1">
    {#if applyError}
      <p
        role="alert"
        class="inline-flex items-center gap-1.5 rounded border border-theme-border bg-theme-surface px-2.5 py-1 text-xs font-medium text-theme-text"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--alert-circle] h-4 w-4 shrink-0 text-theme-primary"
        ></span>
        <span>{applyError}</span>
      </p>
    {/if}
  </div>
  <div class="flex items-center gap-2.5">
    <button
      type="button"
      onclick={onCancel}
      class="touch-target min-h-11 rounded-lg px-4 py-2 text-xs font-medium text-theme-text transition-colors hover:bg-theme-border/40"
    >
      Cancel
    </button>
    <button
      type="button"
      onclick={onConfirm}
      disabled={isDisabled}
      data-testid="confirm-portrait-button"
      class={confirmClass}
    >
      <span
        aria-hidden="true"
        class="{isSaving
          ? 'icon-[lucide--loader-2] animate-spin'
          : 'icon-[lucide--check]'} h-4 w-4"
      ></span>
      {confirmLabel}
    </button>
  </div>
</div>
