<script lang="ts">
  import GraphSurface from "./GraphSurface.svelte";
  import FrontPageOverlay from "./FrontPageOverlay.svelte";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { focusEntity } from "#lib/stores/ui/navigation.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import type { PageComponents } from "./page-components.svelte.js";
  let {
    components,
    isGuestMode,
    isShowingAppSurface,
    isPickerOpen,
    showWorldPage = true,
  }: {
    components: PageComponents;
    isGuestMode: boolean;
    isShowingAppSurface: boolean;
    isPickerOpen: boolean;
    /** Off on pages that are only about the graph. */
    showWorldPage?: boolean;
  } = $props();
  const selectedEntity = $derived(
    vault.selectedEntityId ? vault.entities[vault.selectedEntityId] : null,
  );
  const dismissFrontPageOverlay = () => {
    onboardingStore.dismissWorldPage();
  };

  const handleFrontPageOverlayKeydown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // 0. Any open modal owns Escape. Modals attach their own window-level
      // listeners, and stopPropagation cannot help — every listener sits on
      // window — so this handler has to stand down, or it deselects the entity
      // behind whichever modal the user was actually dismissing. Reading the
      // store's own aggregate rather than naming modals keeps that true for
      // ones added later.
      if (modalUIStore.isAnyModalOpen || isPickerOpen) return;

      // 1. If an entity is focused (EmbeddedEntityView), close it
      if (layoutUIStore.mainViewMode === "focus") {
        focusEntity(null);
        return;
      }

      // 2. If an entity is selected in the graph (EntityDetailPanel), deselect it
      if (vault.selectedEntityId) {
        vault.selectedEntityId = null;
        return;
      }

      // 3. If the front page is visible, dismiss it
      if (
        showWorldPage &&
        !onboardingStore.isLandingPageVisible &&
        !onboardingStore.dismissedWorldPage &&
        !selectedEntity
      ) {
        dismissFrontPageOverlay();
      }
    }
  };
</script>

<svelte:window onkeydown={handleFrontPageOverlayKeydown} />

<div class="flex-1 relative overflow-hidden">
  {#if !layoutUIStore.isEntityExplorerWorkspace && layoutUIStore.mainViewMode === "focus" && layoutUIStore.focusedEntityId && components.EmbeddedEntityView}
    <components.EmbeddedEntityView entityId={layoutUIStore.focusedEntityId} />
  {:else if layoutUIStore.mainViewMode === "guest-chat" && components.GuestChatPanel}
    <div class="absolute inset-0 p-4 md:p-6 bg-chrome-bg">
      <components.GuestChatPanel />
    </div>
  {:else if isShowingAppSurface}
    <GraphSurface {components} {isGuestMode} />
  {/if}
</div>

{#if components.EntityDetailPanel}
  <components.EntityDetailPanel
    entity={selectedEntity}
    onClose={() => (vault.selectedEntityId = null)}
  />
{/if}

<!-- Vault Front Page Overlay -->
<FrontPageOverlay
  FrontPage={components.FrontPage}
  visible={showWorldPage &&
    !!components.FrontPage &&
    vault.isInitialized &&
    onboardingStore.skipWelcomeScreen &&
    !onboardingStore.dismissedWorldPage &&
    !selectedEntity}
/>
