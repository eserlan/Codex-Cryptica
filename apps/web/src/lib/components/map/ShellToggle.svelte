<script lang="ts">
  import { mapSession } from "#lib/stores/map-session.svelte.js";
  import { mapStore } from "#lib/stores/map.svelte.js";
  import { mapControlsUIStore } from "#lib/stores/ui/map-controls-ui.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

  // Needs an open map: leaving or losing the map is what resets `maximized`.
  const shown = $derived(
    !sessionModeStore.isGuestMode &&
      mapSession.vttEnabled &&
      !!mapStore.activeMap,
  );
  const hidden = $derived(mapControlsUIStore.maximized);
  const label = $derived(hidden ? "Show interface" : "Hide interface");
</script>

<!-- One button in one place, whether the interface is shown or hidden, so the
     way back is where the way out was (#5462). Above the VTT sidebars and
     level with their headers, clear of the collapse button and strip. -->
{#if shown}
  <button
    type="button"
    class="touch-target absolute right-16 top-[calc(0.25rem+env(safe-area-inset-top,0px))] z-40 flex h-11 w-11 items-center justify-center rounded-lg border border-theme-text bg-theme-surface text-theme-text shadow-lg transition-colors hover:border-theme-primary focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
    onclick={() => mapControlsUIStore.toggleMaximized()}
    aria-label={label}
    title={label}
    data-testid="map-shell-toggle"
  >
    <span
      class="{hidden
        ? 'icon-[lucide--minimize-2]'
        : 'icon-[lucide--maximize-2]'} h-5 w-5"
      aria-hidden="true"
    ></span>
  </button>
{/if}
