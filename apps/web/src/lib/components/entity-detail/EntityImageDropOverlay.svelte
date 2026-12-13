<script lang="ts">
  import { fade } from "svelte/transition";

  let {
    isDraggingOver,
    isSaving,
    title,
  }: {
    isDraggingOver: boolean;
    isSaving: boolean;
    title: string;
  } = $props();
</script>

{#if isDraggingOver || isSaving}
  <div
    transition:fade={{ duration: 120 }}
    class="pointer-events-none absolute inset-2 z-[60] flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-theme-primary bg-theme-bg/85 p-6 text-center backdrop-blur-sm"
    data-testid="entity-image-drop-overlay"
    role="status"
    aria-live="polite"
  >
    {#if isSaving}
      <span
        class="icon-[lucide--loader-circle] h-8 w-8 animate-spin text-theme-primary"
        aria-hidden="true"
      ></span>
      <p class="text-sm font-bold text-theme-text">Saving image…</p>
    {:else}
      <span
        class="icon-[lucide--image-plus] h-10 w-10 text-theme-primary"
        aria-hidden="true"
      ></span>
      <p class="text-sm font-bold text-theme-text">
        Drop to set the image for {title}
      </p>
      <p class="text-xs text-theme-text">Replaces the current image</p>
    {/if}
  </div>
{/if}
