<script lang="ts">
  import VTTControls from "#lib/components/map/VTTControls.svelte";
  import EntityList from "#lib/components/explorer/EntityList.svelte";
  import InitiativePanel from "#lib/components/vtt/InitiativePanel.svelte";
  import TokenDetail from "#lib/components/vtt/TokenDetail.svelte";
  import VTTChatSidebar from "#lib/components/vtt/VTTChatSidebar.svelte";
  import TileDeckPanel from "#lib/components/vtt/TileDeckPanel.svelte";
  import ResizerHandle from "#lib/components/layout/ResizerHandle.svelte";
  import { VTT_ENTITY_TYPES } from "#lib/components/map/vtt-ui.js";
  import {
    layoutUIStore,
    MIN_VTT_SIDEBAR_WIDTH,
    MAX_SIDEBAR_VW,
  } from "#lib/stores/ui/layout-ui.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import type { Entity } from "schema";

  let {
    isVttChatSidebarCollapsed,
    showInitiativePanel,
    hasSelectedToken,
    vttEntityCount,
    onVttChatSidebarCollapsed,
    onEntitySelect,
    onEntityDragStart,
    onEntityDragEnd,
    onShare,
  }: {
    isVttChatSidebarCollapsed: boolean;
    showInitiativePanel: boolean;
    hasSelectedToken: boolean;
    vttEntityCount: number;
    onVttChatSidebarCollapsed: (collapsed: boolean) => void;
    onEntitySelect: (entity: Entity) => void;
    onEntityDragStart: (event: DragEvent, entityId: string) => void;
    onEntityDragEnd: () => void;
    onShare: () => void;
  } = $props();
</script>

<VTTChatSidebar
  collapsed={isVttChatSidebarCollapsed}
  setCollapsed={onVttChatSidebarCollapsed}
/>

<aside
  class="absolute top-0 right-0 bottom-0 z-[30] flex overflow-hidden border-l border-theme-primary/20 bg-theme-surface/95 shadow-[0_0_30px_rgba(0,0,0,0.25)] backdrop-blur pointer-events-auto"
  class:w-12={layoutUIStore.vttSidebarCollapsed}
  style:width={layoutUIStore.vttSidebarCollapsed
    ? "3rem"
    : layoutUIStore.isMobile
      ? "100%"
      : `${layoutUIStore.vttSidebarWidth}px`}
  style:max-width="calc(100vw - 3rem)"
  data-testid="vtt-sidebar"
  aria-label="VTT Sidebar"
  onwheel={(e) => e.stopPropagation()}
>
  {#if !layoutUIStore.vttSidebarCollapsed && !layoutUIStore.isMobile}
    <ResizerHandle
      side="right"
      minWidth={MIN_VTT_SIDEBAR_WIDTH}
      maxWidthVW={MAX_SIDEBAR_VW}
      currentWidth={layoutUIStore.vttSidebarWidth}
      onResize={(w) => layoutUIStore.setVttSidebarWidth(w)}
    />
  {/if}
  {#if layoutUIStore.vttSidebarCollapsed}
    <div
      class="flex h-full w-full flex-col items-center justify-between p-2"
      style="background-image: var(--bg-texture-overlay)"
    >
      <button
        class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-theme-border bg-theme-bg/70 text-theme-muted transition-colors hover:border-theme-primary hover:text-theme-text hover:bg-theme-primary/10"
        onclick={() => layoutUIStore.toggleVttSidebar(false)}
        aria-label="Expand VTT Sidebar"
        aria-expanded="false"
        type="button"
      >
        <span aria-hidden="true" class="icon-[lucide--panel-right-open] w-4 h-4"
        ></span>
      </button>

      <div class="flex flex-1 items-center justify-center">
        <span
          class="rotate-180 text-micro font-black uppercase tracking-[0.4em] text-theme-muted [writing-mode:vertical-rl]"
        >
          VTT
        </span>
      </div>
    </div>
  {:else}
    <div
      class="flex h-full min-h-0 w-full flex-col relative"
      style="background-image: var(--bg-texture-overlay)"
    >
      <div
        class="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-theme-primary/30 rounded-tl pointer-events-none hidden md:block"
      ></div>
      <div
        class="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-theme-primary/30 rounded-tr pointer-events-none hidden md:block"
      ></div>
      <div
        class="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-theme-primary/30 rounded-bl pointer-events-none hidden md:block"
      ></div>
      <div
        class="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-theme-primary/30 rounded-br pointer-events-none hidden md:block"
      ></div>

      <div
        class="flex items-center justify-between gap-3 border-b border-theme-primary/20 px-3 py-2.5 shrink-0"
      >
        <div>
          <div
            class="text-nano font-black uppercase tracking-[0.35em] text-theme-primary/70 font-header"
          >
            VTT Sidebar
          </div>
        </div>

        <button
          class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-theme-border bg-theme-bg/70 text-theme-muted transition-colors hover:border-theme-primary hover:text-theme-text hover:bg-theme-primary/10"
          onclick={() => layoutUIStore.toggleVttSidebar(true)}
          aria-label="Collapse VTT Sidebar"
          aria-expanded="true"
          type="button"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--panel-right-close] w-4 h-4"
          ></span>
        </button>
      </div>

      <div class="border-b border-theme-primary/20 px-3 py-2.5 shrink-0">
        <VTTControls />
      </div>

      {#if showInitiativePanel}
        <div
          class="border-b border-theme-primary/20 bg-theme-bg/60 p-3 max-h-48 overflow-y-auto shrink-0 shadow-xs custom-scrollbar"
          data-testid="vtt-sticky-initiative"
        >
          <InitiativePanel />
        </div>
      {/if}

      <div
        class="flex-1 min-h-[240px] overflow-y-auto custom-scrollbar space-y-3 p-3 pr-2"
        data-testid="vtt-middle-workspace"
      >
        {#if !sessionModeStore.isGuestMode}
          <TileDeckPanel />

          <section
            class="rounded-xl border border-theme-primary/20 bg-theme-bg/50"
            data-testid="vtt-entity-list-section"
          >
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
              onclick={() =>
                layoutUIStore.toggleVttEntityList(
                  !layoutUIStore.vttEntityListCollapsed,
                )}
              aria-expanded={!layoutUIStore.vttEntityListCollapsed}
              aria-controls="vtt-entity-list"
            >
              <div>
                <div
                  class="text-nano font-black uppercase tracking-[0.35em] text-theme-primary/70 font-header"
                >
                  Vault Entities
                </div>
                <div class="text-xs text-theme-muted">
                  Drag characters, creatures, and items onto the map.
                </div>
              </div>
              <div class="flex items-center gap-2">
                <span
                  class="rounded-full border border-theme-border px-2 py-1 text-nano font-bold uppercase tracking-[0.2em] text-theme-muted"
                >
                  {vttEntityCount}
                </span>
                <span
                  class="icon-[lucide--chevron-down] h-4 w-4 text-theme-muted transition-transform {layoutUIStore.vttEntityListCollapsed
                    ? '-rotate-90'
                    : ''}"
                ></span>
              </div>
            </button>

            {#if !layoutUIStore.vttEntityListCollapsed}
              <div
                id="vtt-entity-list"
                class="border-t border-theme-primary/20 flex flex-col max-h-[40vh]"
                role="presentation"
                onmousedown={(event) => event.stopPropagation()}
              >
                <EntityList
                  allowedTypes={VTT_ENTITY_TYPES}
                  onSelect={onEntitySelect}
                  onDragStart={onEntityDragStart}
                  onDragEnd={onEntityDragEnd}
                  onOpenZen={(entity) => modalUIStore.openZenMode(entity.id)}
                />
              </div>
            {/if}
          </section>
        {/if}
      </div>

      {#if hasSelectedToken}
        <div
          class="border-t border-theme-primary/30 bg-theme-surface/95 shadow-xl max-h-[45%] min-h-[160px] overflow-y-auto custom-scrollbar p-3 shrink-0"
          data-testid="vtt-pinned-inspector"
        >
          <TokenDetail />
        </div>
      {/if}

      {#if !sessionModeStore.isGuestMode}
        <!-- Where the Map Controls button floats over the bottom right
             corner, Share moves to the left (#5514). -->
        <div
          class="relative z-20 border-t border-theme-primary/20 p-2.5 flex shrink-0 pointer-events-auto {layoutUIStore.isMobile
            ? 'justify-start'
            : 'justify-end'}"
          role="presentation"
          onmousedown={(e) => e.stopPropagation()}
        >
          <button
            class="w-8 h-8 flex flex-shrink-0 items-center justify-center border border-theme-border bg-theme-surface/80 text-theme-muted transition hover:text-theme-primary rounded-md"
            onclick={onShare}
            type="button"
            title="Share Campaign"
            aria-label="Share Campaign"
            data-help-target="vtt-share-button"
          >
            <span aria-hidden="true" class="icon-[lucide--share-2] w-4 h-4"
            ></span>
          </button>
        </div>
      {/if}
    </div>
  {/if}
</aside>
