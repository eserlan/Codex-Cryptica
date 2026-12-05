<script lang="ts">
  import { isLiveSessionGuest } from "#lib/components/layout/live-session.js";
  import { handleActiveMapSelection } from "#lib/components/map/map-page-actions.js";
  import { p2pHost } from "#lib/cloud-bridge/p2p/host-service.svelte.js";
  import { mapStore } from "#lib/stores/map.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import { mapSession } from "#lib/stores/map-session.svelte.js";

  // A published-vault reader browses maps on their own (no host), unlike a
  // live VTT guest who only sees whatever map the host is currently sharing.
  const isPublishedVaultReader = $derived(
    sessionModeStore.isGuestMode && !!guestVault.publishId,
  );

  // On a phone the table's corner buttons share the top row: one for a GM
  // (#5462), Search and Leave for a live player (#5461). The map's selector
  // or name stops short of them.
  const cornerRoom = $derived.by(() => {
    if (!mapSession.vttEnabled) return "";
    return isLiveSessionGuest()
      ? "max-sm:max-w-[calc(100vw-14.5rem)] sm:max-w-full"
      : "max-sm:max-w-[calc(100vw-11.25rem)] sm:max-w-full";
  });

  const selectClass =
    "touch-target bg-theme-surface border border-theme-text text-theme-text px-3 py-1.5 rounded-lg text-xs focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none";
</script>

{#snippet mapOptions()}
  {#each vault.allMaps as map (map.id)}
    <option value={map.id}>
      {map.isWorldMap ? "★ " : ""}{map.name}
    </option>
  {/each}
{/snippet}

<div class="flex gap-2 {cornerRoom}">
  {#if mapStore.canGoBack}
    <button
      type="button"
      class="touch-target px-3 py-1.5 bg-theme-surface border border-theme-text text-theme-text text-xs font-bold rounded-lg hover:border-theme-primary transition-colors flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
      onclick={() => mapStore.goBack()}
      aria-label="Back to the previous map"
      title="Back to the previous map"
      data-testid="map-back-button"
    >
      <span class="icon-[lucide--arrow-left] w-3 h-3" aria-hidden="true"></span>
      <!-- Icon only on phones: the label cost a whole row there. -->
      <span class="hidden sm:inline">BACK</span>
    </button>
  {/if}

  {#if isPublishedVaultReader && vault.allMaps.length > 1}
    <select
      class={selectClass}
      aria-label="Select Map"
      value={mapStore.activeMapId}
      onchange={(e) => mapStore.selectMap(e.currentTarget.value)}
    >
      {@render mapOptions()}
    </select>
  {:else if sessionModeStore.isGuestMode}
    {#if mapStore.activeMap}
      <div
        class="touch-target truncate px-3 py-1.5 bg-theme-surface border border-theme-border text-theme-text rounded-lg text-xs font-bold"
        title={mapStore.activeMap.name}
      >
        {mapStore.activeMap.isWorldMap ? "★ " : ""}{mapStore.activeMap.name}
      </div>
    {/if}
  {:else}
    <select
      class="{selectClass} max-w-[13rem] sm:max-w-full"
      aria-label="Select Map"
      value={mapStore.activeMapId}
      onchange={(e) =>
        handleActiveMapSelection({
          mapId: e.currentTarget.value,
          selectMap: (mapId) => mapStore.selectMap(mapId),
          isHosting: p2pHost.isHosting,
          broadcastActiveMapSync: () => p2pHost.broadcastActiveMapSync(),
        })}
    >
      {@render mapOptions()}
    </select>
  {/if}
</div>
