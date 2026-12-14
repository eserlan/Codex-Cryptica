<script lang="ts">
  /** Notice shown when operator custom edits are preserved alongside mode reset buttons. */
  import type { StudioPromptMode } from "./ArtworkPortraitIdentity.svelte";

  let {
    hasIdentity,
    showCompare,
    disabled = false,
    onapplymode,
  }: {
    hasIdentity: boolean;
    showCompare: boolean;
    disabled?: boolean;
    onapplymode: (mode: StudioPromptMode) => void;
  } = $props();
</script>

<div class="mt-2 flex flex-wrap items-center gap-2 text-theme-text">
  <span>Custom prompt edits preserved.</span>
  {#if !showCompare}
    {#if hasIdentity}
      <button
        type="button"
        {disabled}
        class="rounded border border-theme-text px-1.5 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed"
        onclick={() => onapplymode("enriched")}
      >
        Apply enriched
      </button>
    {/if}
    <button
      type="button"
      {disabled}
      class="rounded border border-theme-text px-1.5 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed"
      onclick={() => onapplymode("procedural")}
    >
      Use procedural
    </button>
  {/if}
</div>
