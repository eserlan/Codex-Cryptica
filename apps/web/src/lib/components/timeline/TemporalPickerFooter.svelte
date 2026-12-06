<script lang="ts">
  let {
    isDisabled = false,
    onCancel,
    onApply,
  }: {
    isDisabled?: boolean;
    onCancel: () => void;
    onApply: () => void;
  } = $props();
</script>

<div
  class="p-3 border-t border-theme-border flex gap-2 bg-theme-bg/30 shrink-0"
>
  <button
    type="button"
    class="flex-1 py-1.5 text-xs font-semibold font-header border border-theme-text/70 text-theme-text hover:bg-theme-surface transition-colors rounded"
    onclick={onCancel}
  >
    Cancel
  </button>
  <button
    type="button"
    class="flex-1 py-1.5 text-xs font-semibold font-header bg-theme-primary text-theme-on-primary hover:brightness-110 transition-all rounded"
    data-testid="apply-date-button"
    disabled={isDisabled}
    onclick={() => {
      if (!isDisabled) onApply();
    }}
  >
    Apply
  </button>
</div>
