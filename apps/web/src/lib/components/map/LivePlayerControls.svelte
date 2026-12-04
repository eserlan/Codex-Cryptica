<script lang="ts">
  import LeaveSessionButton from "#lib/components/layout/LeaveSessionButton.svelte";
  import { isLiveSessionGuest } from "#lib/components/layout/live-session.js";
  import { mapSession } from "#lib/stores/map-session.svelte.js";
  import { searchStore } from "#lib/stores/search.svelte.js";
  import { mapControlsUIStore } from "#lib/stores/ui/map-controls-ui.svelte.js";

  // The same test the layout uses to drop the header on the map.
  const shown = $derived(
    isLiveSessionGuest() &&
      (mapSession.vttEnabled || mapControlsUIStore.maximized),
  );

  const buttonClass =
    "h-11 w-11 rounded-lg border border-theme-border bg-theme-surface text-theme-text shadow-lg hover:border-theme-primary hover:text-theme-primary transition-colors focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none";
</script>

<!-- A live player has no header on a full-screen map, so Search and the way
     out come with the map (#5461). Above the VTT sidebars and level with
     their headers, clear of the collapse button and the collapsed strip. -->
{#if shown}
  <div
    class="absolute right-16 top-[calc(0.25rem+env(safe-area-inset-top,0px))] z-40 flex gap-2"
    data-testid="live-player-controls"
  >
    <button
      type="button"
      class="touch-target flex items-center justify-center {buttonClass}"
      onclick={() => searchStore.open()}
      aria-label="Search"
      title="Search"
      data-testid="live-player-search-button"
    >
      <span
        class="icon-[heroicons--magnifying-glass] h-5 w-5"
        aria-hidden="true"
      ></span>
    </button>
    <LeaveSessionButton class={buttonClass} />
  </div>
{/if}
