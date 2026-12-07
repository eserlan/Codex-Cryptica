<script lang="ts">
  let {
    showGenerateAction = false,
    isSaving = false,
    isRevising = false,
    onEdit,
    onGenerate,
  }: {
    showGenerateAction?: boolean;
    isSaving?: boolean;
    isRevising?: boolean;
    onEdit: () => void;
    onGenerate: () => Promise<void>;
  } = $props();

  const generateIconClass = $derived(
    isRevising
      ? "icon-[lucide--loader-2] h-4 w-4 animate-spin"
      : "icon-[lucide--sparkles] h-4 w-4",
  );
</script>

<div
  data-testid="front-page-briefing-prompt"
  class="flex flex-wrap items-center gap-2"
>
  <button
    type="button"
    class="touch-target inline-flex items-center gap-2 rounded-full border border-dashed border-theme-text/75 bg-theme-surface/80 px-3.5 py-1.5 text-xs font-medium text-theme-text transition-colors hover:border-theme-primary/70 hover:bg-theme-surface disabled:cursor-not-allowed"
    onclick={onEdit}
    disabled={isSaving}
  >
    <span aria-hidden="true" class="icon-[lucide--plus] h-4 w-4"></span>
    Write world briefing
  </button>
  {#if showGenerateAction}
    <button
      type="button"
      class="touch-target inline-flex items-center gap-2 rounded-full border border-theme-text/75 bg-theme-bg/85 px-3.5 py-1.5 text-xs font-medium text-theme-text transition-colors hover:border-theme-primary/70 hover:bg-theme-surface disabled:cursor-not-allowed"
      onclick={onGenerate}
      disabled={isSaving || isRevising}
      aria-label="Generate briefing"
      aria-busy={isRevising}
    >
      <span aria-hidden="true" class={generateIconClass}></span>
      Generate briefing
    </button>
  {/if}
</div>
