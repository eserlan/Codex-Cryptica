<script lang="ts">
  import { onMount, onDestroy, untrack } from "svelte";
  import { graph } from "#lib/stores/graph.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { categories } from "#lib/stores/categories.svelte.js";
  import {
    getGraphStyles,
    MAX_TRANSITION_ELEMENTS,
    preloadGraphCore,
  } from "graph-engine";
  import { GraphViewSelection } from "./graph/graph-view-selection.svelte";

  import { themeStore } from "#lib/stores/theme.svelte.js";
  import OrbitControls from "#lib/components/graph/OrbitControls.svelte";
  import ContextMenu from "#lib/components/graph/ContextMenu.svelte";
  import SelectionConnector from "#lib/components/graph/SelectionConnector.svelte";
  import GraphReportAction from "#lib/components/graph/GraphReportAction.svelte";
  import GraphTooltip from "./graph/GraphTooltip.svelte";
  import EdgeEditorModal from "./graph/EdgeEditorModal.svelte";
  import GraphHUD from "./graph/GraphHUD.svelte";
  import GraphToolbar from "./graph/GraphToolbar.svelte";
  import { createGraphKeyboardHandler } from "./graph/graph-keyboard";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { connectionModeStore } from "#lib/stores/ui/connection-mode.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { debugStore } from "#lib/stores/debug.svelte.js";
  import { GraphViewController } from "./graph/graph-view-controller.svelte";
  import {
    buildGraphSummary,
    buildSelectionAnnouncement,
  } from "./graph/graph-a11y";
  import { GraphViewLifecycle } from "./graph/graph-view-lifecycle.svelte";
  import {
    connectGraphRendering,
    connectGraphPresentation,
  } from "./graph/graph-view-rendering.svelte";
  import GraphEmptyState from "#lib/components/graph/GraphEmptyState.svelte";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { onboardingFunnel } from "#lib/app/onboarding/onboarding-funnel.js";
  import { helpStore } from "#lib/stores/help.svelte.js";
  import { openImportWindow } from "#lib/stores/ui/navigation.js";
  import GraphMobileCoachMarks from "./graph/GraphMobileCoachMarks.svelte";

  let {
    selectedId = $bindable(null),
  }: {
    selectedId: string | null;
  } = $props();

  const dependencies = {
    graph,
    vault,
    debugStore,
    layoutUIStore,
    connectionModeStore,
    modalUIStore,
    themeStore,
    categories,
    notificationStore,
    preloadGraphCore,
    trackGraphOpened: () => onboardingFunnel.track("graph_opened"),
  };
  const controller = new GraphViewController(
    { selectedId: untrack(() => selectedId) },
    dependencies,
  );

  const lifecycle = new GraphViewLifecycle(controller, dependencies);

  const surfaceCovered = $derived(
    onboardingStore.isLandingPageVisible ||
      modalUIStore.isAnyModalOpen ||
      (layoutUIStore.isEntityExplorerWorkspace &&
        !!layoutUIStore.focusedEntityId) ||
      (vault.isInitialized &&
        onboardingStore.skipWelcomeScreen &&
        !onboardingStore.dismissedWorldPage &&
        !vault.selectedEntityId),
  );

  // Sync prop -> controller
  $effect(() => {
    const currentPropId = selectedId;
    untrack(() => {
      if (controller.selectedId !== currentPropId) {
        controller.selectedId = currentPropId;
      }
    });
  });

  // Sync controller -> prop
  $effect(() => {
    const currentControllerId = controller.selectedId;
    untrack(() => {
      if (selectedId !== currentControllerId) {
        selectedId = currentControllerId;
      }
    });
  });

  let container: HTMLElement;

  const showCoachMarks = $derived(
    layoutUIStore.isMobile &&
      !onboardingStore.dismissedMobileGraphCoachMarks &&
      // Sequenced after the main initial-onboarding tour, never alongside it —
      // these teach touch-specific chrome navigation, a different story from
      // the tour's task-oriented steps. Without this, both could render at
      // once on a touch device (two competing cards), exactly what the
      // orchestrator (#1780) exists to prevent. The goal invitation and a
      // guided-setup journey hold them back for the same reason (spec 175).
      !helpStore.activeTour &&
      !onboardingStore.firstRunGuidanceActive,
  );

  let graphStyle = $derived(
    getGraphStyles(
      themeStore.activeTheme,
      categories.list,
      graph.showImages,
      graph.timelineMode,
      graph.showLabels,
      graph.perfStylingActive,
      graph.stats.nodeCount + graph.stats.edgeCount <= MAX_TRANSITION_ELEMENTS,
    ),
  );

  const handleKeyDown = createGraphKeyboardHandler(controller, dependencies);

  onMount(() => lifecycle.mount(container, graphStyle));
  onDestroy(() => lifecycle.destroy());
  lifecycle.connect(() => surfaceCovered);

  connectGraphRendering(
    controller,
    dependencies,
    () => container,
    () => graphStyle,
  );

  const selection = new GraphViewSelection(controller, dependencies);
  selection.connect(() => surfaceCovered);

  connectGraphPresentation(controller, dependencies);

  let selectedEntity = $derived(
    controller.selectedId ? vault.entities[controller.selectedId] : null,
  );
  let parentEntity = $derived(
    controller.selectedId
      ? vault.inboundConnections[controller.selectedId]?.[0]?.sourceId
        ? vault.entities[
            vault.inboundConnections[controller.selectedId][0].sourceId
          ]
        : null
      : null,
  );
  let hoveredEntity = $derived(
    controller.hoveredEntityId
      ? vault.entities[controller.hoveredEntityId]
      : null,
  );
  let hasNoEntities = $derived(
    vault.isInitialized &&
      vault.status !== "loading" &&
      vault.allEntities.length === 0,
  );

  // ── Canvas text alternatives (see graph-a11y.ts) ─────────────────────────
  let graphSummary = $derived(
    buildGraphSummary({
      totalEntities: graph.fullGraphSize.nodeCount,
      totalConnections: graph.fullGraphSize.edgeCount,
      renderedEntities: graph.stats.nodeCount,
      focusViewActive: graph.focusViewActive,
      filtersActive:
        graph.activeCategories.size > 0 ||
        graph.activeLabels.size > 0 ||
        graph.timelineMode,
    }),
  );
  let selectionAnnouncement = $derived(
    buildSelectionAnnouncement(
      selectedEntity,
      (selectedEntity?.connections?.length ?? 0) +
        (controller.selectedId
          ? (vault.inboundConnections[controller.selectedId]?.length ?? 0)
          : 0),
    ),
  );
</script>

<div
  data-testid="graph-view-root"
  class="absolute inset-0 w-full h-full bg-theme-bg overflow-hidden shadow-2xl border-y border-theme-border/30"
>
  <div
    class="absolute inset-0 pointer-events-none opacity-20"
    style="background-image: radial-gradient(var(--color-theme-secondary) 1px, transparent 1px); background-size: 30px 30px;"
  ></div>

  <!-- The canvas below is aria-hidden (cytoscape paints pixels, not DOM), so
       these two regions carry the view's meaning: a static description with
       the operable alternatives, and the single polite announcer for
       selection. Wording and the reasoning behind it live in graph-a11y.ts. -->
  <section
    class="sr-only"
    aria-labelledby="graph-a11y-heading"
    data-testid="graph-a11y-summary"
  >
    <h2 id="graph-a11y-heading">Knowledge graph</h2>
    {#each graphSummary as line}
      <p>{line}</p>
    {/each}
  </section>
  <div
    class="sr-only"
    role="status"
    aria-live="polite"
    aria-atomic="true"
    data-testid="graph-a11y-announcer"
  >
    {selectionAnnouncement}
  </div>

  <GraphHUD
    {selectedEntity}
    {parentEntity}
    selectedId={controller.selectedId}
    isLayoutRunning={controller.isLayoutRunning}
    cy={controller.cy}
  />

  <GraphToolbar
    cy={controller.cy}
    isLayoutRunning={controller.isLayoutRunning}
    isSuspended={controller.isSuspended}
    onApplyLayout={controller.applyCurrentLayout}
    selectedCount={controller.selectedCount}
  />

  <OrbitControls />

  <div
    bind:this={container}
    data-testid="graph-canvas"
    aria-hidden="true"
    class="w-full h-full {controller.graphVisible
      ? 'opacity-100'
      : 'opacity-0'} transition-opacity duration-1000"
  >
    <!-- Community backgrounds; first child so Cytoscape's layer paints above. -->
    <canvas
      data-community-hulls
      class="absolute inset-0 w-full h-full pointer-events-none"
    ></canvas>
  </div>

  <GraphTooltip {hoveredEntity} hoverPosition={controller.hoverPosition} />
  <EdgeEditorModal bind:editingEdge={controller.editingEdge} />

  {#if controller.cy}
    <ContextMenu cy={controller.cy} />
    <SelectionConnector cy={controller.cy} />
    <GraphReportAction cy={controller.cy} />
  {/if}
  {#if hasNoEntities}
    <GraphEmptyState
      isGuest={vault.isGuest}
      onCreate={() => modalUIStore.openIntentCreateMenu()}
      onImport={() => openImportWindow()}
    />
  {/if}

  {#if !vault.isGuest}
    <!-- Mobile "+ Create" FAB — the header's own Create button (AppHeader,
         `hidden lg:flex`) is desktop-only, so below lg this was previously
         the only place in the primary Graph view without a route into the
         Guided Mode intent-first create flow (mirrors CanvasHUD's FAB). -->
    <button
      type="button"
      onclick={() => modalUIStore.openIntentCreateMenu()}
      title="Create"
      aria-label="Create new entity"
      data-testid="graph-fab-create"
      data-help-target="create-entry"
      class="absolute bottom-6 right-6 z-40 flex lg:hidden items-center justify-center w-14 h-14 rounded-full bg-theme-primary text-theme-bg shadow-[0_4px_20px_rgba(var(--theme-primary-rgb),0.4)] hover:brightness-110 transition-all"
    >
      <span class="icon-[lucide--plus] w-6 h-6" aria-hidden="true"></span>
    </button>
  {/if}

  <GraphMobileCoachMarks
    visible={showCoachMarks}
    onDismiss={() => onboardingStore.dismissMobileGraphCoachMarks()}
  />
</div>

<svelte:window onkeydown={handleKeyDown} />

<style>
  :global(.selected-source) {
    box-shadow: 0 0 20px #facc15;
    z-index: 1000;
  }

  /* Discovery Pulse Animation */
  @keyframes discovery-pulse {
    0% {
      opacity: 0.15;
    }
    50% {
      opacity: 0.35;
    }
    100% {
      opacity: 0.15;
    }
  }

  :global(node[status="draft"]) {
    animation: discovery-pulse 2s infinite ease-in-out;
  }
</style>
