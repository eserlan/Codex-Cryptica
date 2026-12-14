<script lang="ts">
  /**
   * Requested 8-axis portrait composition chips and variation control for NPC
   * proposals in ArtworkStudio.
   */
  import type { PortraitCompositionChip } from "@codex/adventure-artwork-engine/curation";

  let {
    chips,
    disabled = false,
    onvary,
  }: {
    chips: readonly PortraitCompositionChip[];
    disabled?: boolean;
    onvary: () => void;
  } = $props();
</script>

<div
  class="mt-3 rounded border border-theme-border p-2 text-xs"
  data-testid="portrait-composition"
>
  <div class="flex flex-wrap items-center gap-2">
    <span class="font-bold text-theme-text">Requested composition</span>
    <button
      type="button"
      {disabled}
      class="ml-auto inline-flex items-center gap-1 rounded border border-theme-text px-2 py-0.5 text-xs hover:underline disabled:cursor-not-allowed disabled:border-dashed"
      onclick={onvary}
    >
      <span class="icon-[lucide--shuffle] h-3 w-3" aria-hidden="true"></span>
      Vary composition
    </button>
  </div>
  <ul class="mt-2 flex flex-wrap gap-1.5" aria-label="Composition axes">
    {#each chips as chip (chip.axis)}
      <li
        class="rounded border border-theme-border px-1.5 py-0.5 text-xs text-theme-text"
        data-testid="portrait-composition-chip"
      >
        <span class="text-theme-text">{chip.axisLabel}:</span>
        <span class="font-medium">{chip.label}</span>
      </li>
    {/each}
  </ul>
</div>
