<script lang="ts">
  import GuestInfoOverlay from "#lib/components/vtt/GuestInfoOverlay.svelte";
  import { mapStore } from "#lib/stores/map.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { mapControlsUIStore } from "#lib/stores/ui/map-controls-ui.svelte.js";
  import { mapSession } from "#lib/stores/map-session.svelte.js";
  import PinNoteButton from "./PinNoteButton.svelte";
  import MapSwitcher from "./MapSwitcher.svelte";

  // On phones the map switcher stays put and the other actions live behind
  // the same "Map Controls" button as the bottom bar.
  const showSecondaryActions = $derived(
    !layoutUIStore.isMobile || mapControlsUIStore.open,
  );

  // On tablet/desktop in VTT, keep the top HUD clear of the top-right shell toggle.
  const vttRightClearance = $derived(
    mapSession.vttEnabled ? "sm:right-[7.5rem]" : "",
  );
  const actionsRow = $derived(
    mapSession.vttEnabled
      ? "contents max-sm:mt-11 max-sm:flex max-sm:max-w-[calc(100vw-7.5rem)] max-sm:basis-full max-sm:flex-wrap max-sm:gap-2"
      : "contents",
  );

  let {
    chatSidebarOffset,
    onShowUpload,
  }: {
    chatSidebarOffset: string;
    onShowUpload: () => void;
  } = $props();

  let savingWorldMapId = $state<string | null>(null);
  const isSavingWorldMap = $derived(
    savingWorldMapId !== null && savingWorldMapId === mapStore.activeMapId,
  );

  async function handleSetWorldMap() {
    const mapId = mapStore.activeMapId;
    if (!mapId || savingWorldMapId !== null) return;
    savingWorldMapId = mapId;
    try {
      await mapStore.setAsWorldMap(mapId);
    } catch (err) {
      console.error("[MapHUD] Failed to set world map", err);
    } finally {
      if (savingWorldMapId === mapId) {
        savingWorldMapId = null;
      }
    }
  }
</script>

<!-- On phones, past the collapsed chat strip but no further: an open chat
     covers this corner, and its full width would push it off screen (#5515). -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="absolute top-4 left-[min(var(--map-hud-left),4rem)] z-10 flex flex-col items-start gap-2 sm:left-[var(--map-hud-left)] {vttRightClearance}"
  style="--map-hud-left: calc({chatSidebarOffset} + 1rem);"
  role="presentation"
  onmousedown={(e) => e.stopPropagation()}
>
  <div class="flex max-w-full flex-wrap gap-2">
    <MapSwitcher />

    {#if !sessionModeStore.isGuestMode && showSecondaryActions}
      <div class={actionsRow}>
        {#if mapStore.activeMap && (isSavingWorldMap || !mapStore.activeMap.isWorldMap)}
          <button
            type="button"
            class="touch-target px-3 py-1.5 bg-theme-surface border border-theme-text text-theme-text text-micro font-bold rounded-lg hover:text-theme-link hover:border-theme-primary transition-colors flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none disabled:bg-theme-bg disabled:cursor-wait"
            onclick={handleSetWorldMap}
            disabled={savingWorldMapId !== null}
            aria-busy={isSavingWorldMap}
            title="Set as World Map"
          >
            <span class="icon-[lucide--star] w-3 h-3" aria-hidden="true"></span>
            {isSavingWorldMap ? "SAVING..." : "SET WORLD"}
          </button>
        {:else if mapStore.activeMap?.isWorldMap}
          <div
            class="touch-target px-3 py-1.5 bg-theme-primary/10 border border-theme-primary/30 text-theme-primary text-micro font-bold rounded-lg flex items-center gap-2"
          >
            <span
              class="icon-[lucide--star] w-3 h-3 fill-theme-primary"
              aria-hidden="true"
            ></span>
            WORLD MAP
          </div>
        {/if}

        <button
          type="button"
          class="touch-target px-3 py-1.5 bg-theme-surface border border-theme-border text-red-500/70 text-micro font-bold rounded-lg hover:text-red-400 hover:border-red-400 transition-colors flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
          onclick={async () => {
            if (
              await notificationStore.confirm({
                title: "Clear Map",
                message:
                  "Are you sure you want to delete this map? This action cannot be undone.",
                isDangerous: true,
              })
            ) {
              await vault.deleteMap(mapStore.activeMapId!);
            }
          }}
          title="Delete Map"
        >
          <span class="icon-[lucide--trash-2] w-3 h-3" aria-hidden="true"
          ></span>
          DELETE
        </button>

        <!-- In play the note button lives in the VTT toolbar; out of play this
           is the only place it can be reached from. -->
        {#if !mapSession.vttEnabled && !sessionModeStore.isGuestMode}
          <PinNoteButton />
        {/if}

        <button
          type="button"
          class="touch-target px-3 py-1.5 bg-theme-primary text-theme-bg text-xs font-bold rounded-lg uppercase font-header tracking-wider focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
          onclick={onShowUpload}
        >
          Add Map
        </button>
      </div>
    {/if}
  </div>

  <GuestInfoOverlay />
</div>
