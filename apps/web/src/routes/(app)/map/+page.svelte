<script lang="ts">
  import EntityDetailPanel from "#lib/components/EntityDetailPanel.svelte";
  import EmptyState from "#lib/components/ui/EmptyState.svelte";
  import MapHUD from "#lib/components/map/MapHUD.svelte";
  import LivePlayerControls from "#lib/components/map/LivePlayerControls.svelte";
  import ShellToggle from "#lib/components/map/ShellToggle.svelte";
  import HelpVttMapSurface from "#lib/components/help-assistant/HelpVttMapSurface.svelte";
  import MapUploadOverlay from "#lib/components/map/MapUploadOverlay.svelte";
  import MapView from "#lib/components/map/MapView.svelte";
  import MapVTTControlsHUD from "#lib/components/map/MapVTTControlsHUD.svelte";
  import VTTGridColorMenu from "#lib/components/map/VTTGridColorMenu.svelte";
  import VTTGridSettings from "#lib/components/map/VTTGridSettings.svelte";
  import { createHexCrawlServices } from "#lib/components/map/hex-crawl/hex-crawl-services.svelte.js";
  import { provideHexCrawlStore } from "#lib/components/map/hex-crawl/hex-crawl-context.js";
  import TokenAddDialog from "#lib/components/vtt/TokenAddDialog.svelte";
  import NoteAddDialog from "#lib/components/vtt/NoteAddDialog.svelte";
  import MapVTTSidebar from "#lib/components/vtt/MapVTTSidebar.svelte";
  import {
    MapPageController,
    type MapPageControllerDependencies,
  } from "#lib/stores/map/map-page-controller.svelte.js";
  import { mapStore } from "#lib/stores/map.svelte.js";

  // Hex crawl state for the page: the map view and the grid settings both read it.
  const hexCrawl = createHexCrawlServices();
  provideHexCrawlStore(hexCrawl.store);
  import { mapSession } from "#lib/stores/map-session.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import type { Entity } from "schema";

  const controller = new MapPageController({
    mapStore,
    mapSession,
    vault,
    notificationStore,
    sessionModeStore,
    layoutUIStore,
  } satisfies MapPageControllerDependencies);

  // A published-vault reader browses maps on their own (no host), unlike a
  // live VTT guest who only sees whatever map the host is currently sharing.
  const isPublishedVaultReader = $derived(
    sessionModeStore.isGuestMode && !!guestVault.publishId,
  );

  const selectedEntity = $derived.by(() => {
    const id = vault.selectedEntityId;
    return id ? vault.entities[id] : null;
  });

  function handleEntitySelect(entity: Entity) {
    modalUIStore.openZenMode(entity.id);
  }

  $effect(() => {
    controller.syncActiveVault(vault.activeVaultId);
  });
</script>

<svelte:head>
  <title>Battle Map | Codex Cryptica</title>
  <meta
    name="description"
    content="Interactive battle maps, fog of war, and tactical token management for tabletop RPGs."
  />
</svelte:head>

<div
  class="w-full h-full min-h-0 flex-1 flex flex-col bg-theme-bg overflow-hidden relative"
>
  <HelpVttMapSurface />
  <LivePlayerControls />
  <ShellToggle />
  {#if !mapStore.activeMap}
    <header
      class="p-4 border-b border-theme-border bg-theme-surface flex items-center justify-between gap-4 shrink-0"
    >
      <div class="flex items-center gap-3">
        <span
          aria-hidden="true"
          class="icon-[lucide--map] text-theme-primary w-6 h-6"
        ></span>
        <h1 class="font-header text-lg font-bold text-theme-text">Map</h1>
      </div>
    </header>
  {/if}
  {#if mapStore.activeMap}
    <MapView
      {hexCrawl}
      onMapDragOver={(event) => controller.onDragOver(event)}
      onMapDragLeave={(event) => controller.onDragLeave(event)}
      onMapDrop={(event) => controller.onDrop(event)}
    >
      {#if mapSession.vttEnabled}
        <MapVTTSidebar
          isVttChatSidebarCollapsed={layoutUIStore.vttChatSidebarCollapsed}
          showInitiativePanel={controller.showInitiativePanel}
          hasSelectedToken={controller.hasSelectedToken}
          vttEntityCount={controller.vttEntityCount}
          onVttChatSidebarCollapsed={(collapsed) =>
            controller.setVttChatSidebarCollapsed(collapsed)}
          onEntitySelect={handleEntitySelect}
          onEntityDragStart={(event, entityId) =>
            controller.handleEntityDragStart(event, entityId)}
          onEntityDragEnd={() => controller.handleEntityDragEnd()}
          onShare={() => controller.openShareModal()}
        />
      {/if}

      <MapHUD
        chatSidebarOffset={controller.chatSidebarOffset}
        onShowUpload={() => (controller.showUpload = true)}
      />
      <MapVTTControlsHUD chatSidebarOffset={controller.chatSidebarOffset} />
      <TokenAddDialog />
      <NoteAddDialog />
    </MapView>

    <VTTGridColorMenu />
    {#if !sessionModeStore.isGuestMode && mapSession.showGridSettings}
      <VTTGridSettings
        hexCrawlStore={hexCrawl.store}
        close={() => (mapSession.showGridSettings = false)}
      />
    {/if}
  {:else if isPublishedVaultReader}
    <div class="flex-1 flex flex-col items-center justify-center p-8">
      <EmptyState
        icon="icon-[lucide--map]"
        headline="No maps published"
        body="This world hasn't published any maps yet."
      />
    </div>
  {:else if sessionModeStore.isGuestMode}
    <div class="flex-1 flex flex-col items-center justify-center p-8">
      <EmptyState
        icon="icon-[lucide--map]"
        headline="Waiting for host"
        body="The host hasn't shared a map yet. Once they do, it will appear here."
      />
    </div>
  {:else}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="flex-1 flex flex-col items-center justify-center p-8 transition-colors duration-200 {controller.isDragging
        ? 'bg-theme-primary/10'
        : ''}"
      ondragover={(event) => controller.onDragOver(event)}
      ondragleave={(event) => controller.onDragLeave(event)}
      ondrop={(event) => controller.onDrop(event)}
    >
      <EmptyState
        icon="icon-[lucide--map]"
        headline="No active map"
        body="Drag and drop a world image or tactical layout here, or upload one to start mapping your world."
        cta="Upload world image"
        onCta={() => (controller.showUpload = true)}
        ctaTestId="map-upload-cta"
      />
    </div>
  {/if}

  {#if controller.showUpload}
    <MapUploadOverlay
      bind:mapName={controller.mapName}
      bind:files={controller.files}
      isDragging={controller.isDragging}
      onDragOver={(event) => controller.onDragOver(event)}
      onDragLeave={(event) => controller.onDragLeave(event)}
      onDrop={(event) => controller.onDrop(event)}
      onUpload={() => controller.handleUpload()}
      onCreateBlank={() => controller.handleCreateBlank()}
      onCancel={() => controller.cancelUpload()}
    />
  {/if}

  {#if selectedEntity}
    <EntityDetailPanel
      entity={selectedEntity}
      onClose={() => (vault.selectedEntityId = null)}
    />
  {/if}
</div>
