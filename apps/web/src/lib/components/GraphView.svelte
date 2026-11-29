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
  import { NodeHighlight } from "./graph/node-highlight";

  import { themeStore } from "#lib/stores/theme.svelte.js";
  import OrbitControls from "#lib/components/graph/OrbitControls.svelte";
  import ContextMenu from "#lib/components/graph/ContextMenu.svelte";
  import SelectionConnector from "#lib/components/graph/SelectionConnector.svelte";
  import GraphReportAction from "#lib/components/graph/GraphReportAction.svelte";
  import GraphTooltip from "./graph/GraphTooltip.svelte";
  import EdgeEditorModal from "./graph/EdgeEditorModal.svelte";
  import GraphHUD from "./graph/GraphHUD.svelte";
  import GraphToolbar from "./graph/GraphToolbar.svelte";
  import {
    handleGraphDeleteShortcut,
    handleGraphActionShortcut,
  } from "./graph/graph-keyboard";
  import { DEFAULT_SEARCH_ENTITY_ZOOM } from "./search/search-focus";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { connectionModeStore } from "#lib/stores/ui/connection-mode.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { debugStore } from "#lib/stores/debug.svelte.js";
  import { GraphViewController } from "./graph/graph-view-controller.svelte";
  import {
    MOBILE_ENTRY_MIN_ZOOM,
    resolveMobileEntryId,
  } from "./graph/mobile-entry";
  import {
    buildGraphSummary,
    buildSelectionAnnouncement,
  } from "./graph/graph-a11y";
  import { createHoverContentLoader } from "./graph/hover-content-loader";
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

  const controller = new GraphViewController(
    { selectedId: untrack(() => selectedId) },
    {
      graph,
      vault,
      debugStore,
      layoutUIStore,
      connectionModeStore,
      modalUIStore,
    },
  );

  let resizeObserver: ResizeObserver | undefined;
  let visibilityObserver: IntersectionObserver | undefined;
  let documentVisible = $state(
    typeof document === "undefined" ? true : !document.hidden,
  );
  let containerIntersecting = $state(true);
  const hoverContentLoader = createHoverContentLoader((entityId) =>
    vault.loadEntityContent(entityId),
  );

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

  const handleDocumentVisibilityChange = () => {
    documentVisible = !document.hidden;
  };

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
  let mobileEntryVaultId: string | null = null;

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

  $effect(() => {
    hoverContentLoader.schedule(controller.hoveredEntityId);
  });

  const handleKeyDown = async (e: KeyboardEvent) => {
    if (!e.key) return;
    if (modalUIStore.isAnyModalOpen) return;

    const handledDelete = await handleGraphDeleteShortcut(e, {
      cy: controller.cy,
      selectedId: controller.selectedId,
      isGuest: vault.isGuest,
      confirm: (params) => notificationStore.confirm(params),
      deleteEntity: (id) => vault.deleteEntity(id),
      clearSelectedId: () => {
        controller.selectedId = null;
      },
    });

    if (handledDelete) return;

    handleGraphActionShortcut(e, {
      isGuest: vault.isGuest,
      selectedCount: controller.selectedCount,
      isConnecting: connectionModeStore.isConnecting,
      toggleTimeline: () => graph.toggleTimeline(),
      applyTimelineLayout: () => {
        controller.applyCurrentLayout({
          reason: "Keyboard Shortcut (T)",
          isForced: true,
        });
      },
      toggleConnectMode: () => connectionModeStore.toggleConnectMode(),
      toggleSelectionConnector: () => {
        connectionModeStore.showSelectionConnector =
          !connectionModeStore.showSelectionConnector;
      },
      toggleLabels: () => graph.toggleLabels(),
      toggleImages: () => graph.toggleImages(),
    });
  };

  onMount(() => {
    documentVisible = !document.hidden;
    document.addEventListener(
      "visibilitychange",
      handleDocumentVisibilityChange,
    );
    // Funnel: reaching the graph is the final onboarding milestone. Guests are
    // visitors, not first-time GMs, so they don't count.
    if (!vault.isGuest) {
      onboardingFunnel.track("graph_opened");
    }
    void preloadGraphCore().catch((error: unknown) => {
      debugStore.log(
        "Graph core preload failed; it will load when opened",
        error,
      );
    });
    void graph.init();
    controller.init(container, graphStyle);
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (controller.cy && !controller.isSuspended) {
          controller.cy.resize();
        }
      });
      resizeObserver.observe(container);
    }
    if (typeof IntersectionObserver !== "undefined") {
      visibilityObserver = new IntersectionObserver(([entry]) => {
        containerIntersecting = entry?.isIntersecting === true;
      });
      visibilityObserver.observe(container);
    }
  });

  onDestroy(() => {
    hoverContentLoader.cancel();
    if (resizeObserver) {
      resizeObserver.disconnect();
    }
    visibilityObserver?.disconnect();
    visibilityObserver = undefined;
    document.removeEventListener(
      "visibilitychange",
      handleDocumentVisibilityChange,
    );
    controller.destroy();
  });

  $effect(() => {
    const inputs = {
      documentVisible,
      surfaceCovered,
      containerIntersecting,
    };
    untrack(() => controller.setVisibilityInputs(inputs));
  });

  $effect(() => {
    void controller.requiresReinitialization;
    if (controller.consumeReinitializationRequest() && container) {
      void controller.init(container, graphStyle);
    }
  });

  $effect(() => {
    void graph.communityMode;
    void graph.timelineMode;
    void graph.orbitMode;
    void controller.communityHulls;
    untrack(() => controller.syncCommunityHulls());
  });

  // Mode change triggers
  $effect(() => {
    void graph.orbitMode;
    void graph.centralNodeId;
    void graph.timelineMode;
    void controller.cy;
    untrack(() => controller.handleModeChange());
  });

  // Vault load state machine (loading reset + finalization in one effect)
  $effect(() => {
    void vault.status;
    void vault.allEntities.length;
    void vault.activeVaultId;
    void controller.loadPhase;
    void controller.cy;
    untrack(() => controller.reconcileLoadState());
  });

  // Style sync
  let activeStyleJson = "";
  $effect(() => {
    const currentStyle = graphStyle;
    if (controller.cy && currentStyle) {
      const styleJson = JSON.stringify(currentStyle);
      if (styleJson !== activeStyleJson) {
        activeStyleJson = styleJson;
        untrack(() => {
          controller.cy!.style(currentStyle);
        });
      }
    }
  });

  // Element Sync
  $effect(() => {
    void graph.elements;
    void graph.activeLabels;
    void graph.labelFilterMode;
    void graph.activeCategories;
    void controller.cy;
    void controller.isSuspended;
    untrack(() => controller.syncElements());
  });

  function centerOnNode(
    node: any,
    animate = true,
    customZoom: number | null = null,
  ) {
    const currentCy = controller.cy;
    if (!currentCy) return;

    const targetZoom = customZoom !== null ? customZoom : currentCy.zoom();
    const nodePos = node.position();

    // Adjust for desktop sidebar offset to center in the remaining visible area only if open
    const isSidebarVisible = !!vault.selectedEntityId;
    const sidebarWidth =
      !layoutUIStore.isMobile &&
      isSidebarVisible &&
      layoutUIStore.rightSidebarWidth
        ? layoutUIStore.rightSidebarWidth
        : 0;

    const targetPanX =
      (currentCy.width() - sidebarWidth) / 2 - targetZoom * nodePos.x;
    const targetPanY = currentCy.height() / 2 - targetZoom * nodePos.y;

    if (animate) {
      currentCy.animate({
        pan: { x: targetPanX, y: targetPanY },
        zoom: targetZoom,
        duration: 800,
        easing: "ease-out-cubic",
      });
    } else {
      currentCy.viewport({
        zoom: targetZoom,
        pan: { x: targetPanX, y: targetPanY },
      });
    }
  }

  const nodeHighlight = new NodeHighlight();

  // Selection & Search Focus
  $effect(() => {
    // Revalidate the root when graph membership changes, while a regular
    // selection remains outside this dependency path.
    void graph.elements;
    if (controller.cy && graph.focusViewActive) {
      graph.ensureFocusRoot();
    }
  });

  $effect(() => {
    void controller.pendingSearchFocus;
    // Re-apply focus after an explicit outside-focus navigation has synced the
    // newly rendered node into Cytoscape.
    void graph.focusRootId;
    const currentCy = controller.cy;
    const currentSelectedId = controller.selectedId;
    if (currentCy) {
      if (
        currentSelectedId &&
        graph.focusViewActive &&
        graph.focusRootId !== currentSelectedId &&
        currentCy.$id(currentSelectedId).length === 0
      ) {
        graph.navigateFocusTo(currentSelectedId);
      }
      controller.applyFocus(currentSelectedId);
      if (currentSelectedId) {
        const node = currentCy.$id(currentSelectedId);
        if (node.length > 0) {
          const focusZoom =
            controller.pendingSearchFocus?.entityId === currentSelectedId
              ? (controller.pendingSearchFocus?.zoom ??
                DEFAULT_SEARCH_ENTITY_ZOOM)
              : null;
          untrack(() => {
            centerOnNode(node, true, focusZoom);

            // Clear the previous pulse so highlight styles never stick.
            nodeHighlight.clear(currentCy);
            nodeHighlight.mark(currentSelectedId);

            // Capture original stylesheet values before running override animations
            const origPadding =
              node.style("underlay-padding") !== undefined
                ? node.style("underlay-padding")
                : 8;
            const origOpacity =
              node.style("underlay-opacity") !== undefined
                ? node.style("underlay-opacity")
                : 0.3;

            node.animate(
              {
                style: {
                  "underlay-padding": 24,
                  "underlay-opacity": 0.5,
                },
              },
              {
                duration: 250,
                easing: "ease-out",
                complete: () => {
                  node.animate(
                    {
                      style: {
                        "underlay-padding": origPadding,
                        "underlay-opacity": origOpacity,
                      },
                    },
                    {
                      duration: 250,
                      easing: "ease-in",
                      complete: () => {
                        // Crucial: remove override styles so they don't persist on node deselection!
                        node.removeStyle();
                      },
                    },
                  );
                },
              },
            );
          });
          if (focusZoom !== null) {
            controller.pendingSearchFocus = null;
          }
        } else if (
          controller.pendingSearchFocus?.entityId === currentSelectedId
        ) {
          controller.pendingSearchFocus = null;
        }
      } else {
        // No node is selected, clear any active node overrides and animations
        untrack(() => {
          nodeHighlight.clear(currentCy);
          currentCy.$("node:selected").unselect();
        });
        if (controller.pendingSearchFocus) {
          controller.pendingSearchFocus = null;
        }
      }
    }
  });

  const activeMobileVaultKey = $derived(
    vault.demoVaultName
      ? `demo:${vault.demoVaultName}`
      : (vault.activeVaultId ?? "default"),
  );
  const canApplyMobileEntryZoom = $derived(
    layoutUIStore.isMobile &&
      controller.loadPhase === "ready" &&
      !surfaceCovered &&
      mobileEntryVaultId !== activeMobileVaultKey,
  );

  // A phone should enter a useful local view once per vault/session, then
  // leave the camera entirely under the user's control. This follows the
  // selection effect so an initially selected node cannot replace the legible
  // entry zoom with the previous full-graph fit.
  $effect(() => {
    const currentCy = controller.cy;
    const entities = vault.allEntities;
    if (!canApplyMobileEntryZoom || !currentCy) return;

    const entryId = resolveMobileEntryId(
      entities,
      controller.selectedId,
      vault.inboundConnections,
    );
    if (!entryId) return;

    const node = currentCy.$id(entryId);
    if (node.length > 0) {
      mobileEntryVaultId = activeMobileVaultKey;
      untrack(() =>
        centerOnNode(
          node,
          true,
          Math.max(currentCy.zoom(), MOBILE_ENTRY_MIN_ZOOM),
        ),
      );
    }
  });

  // When focus mode takes over from outside the graph, clear stale graph
  // selection and dimming so both views don't claim ownership simultaneously.
  $effect(() => {
    if (layoutUIStore.mainViewMode === "focus") {
      untrack(() => {
        if (controller.selectedId) {
          controller.clearGraphSelection();
        }
      });
    }
  });

  // Connect Mode Visual Cleanup
  $effect(() => {
    if (!connectionModeStore.isConnecting && controller.cy) {
      controller.cy.$(".selected-source").removeClass("selected-source");
    }
  });

  // Find Node centering
  $effect(() => {
    const currentCy = controller.cy;
    const findCounter = layoutUIStore.findNodeCounter;
    const currentSelectedId = controller.selectedId;
    if (!currentCy || !currentSelectedId) return;

    const node = currentCy.$id(currentSelectedId);
    if (node.length === 0) return;

    if (findCounter >= 0) {
      untrack(() => {
        centerOnNode(node, false);
      });
    }
  });

  // Fit request
  $effect(() => {
    const currentCy = controller.cy;
    void controller.isSuspended;
    if (currentCy && graph.fitRequest > 0 && !controller.isSuspended) {
      untrack(() =>
        currentCy.animate({
          // Cytoscape includes edge-label bounds in fit calculations. Leave a
          // larger rendered margin so label backplates do not sit against the
          // graph frame or the desktop detail-panel boundary.
          fit: { eles: currentCy.elements(), padding: 48 },
          duration: 800,
          easing: "ease-out-cubic",
        }),
      );
    }
  });

  // Layout redraw request — e.g. from Quick Start after it bulk-creates
  // entities and connections. See `graph.requestLayout` for why the
  // incremental sync alone isn't enough here.
  //
  // reason MUST be exactly "UI Redraw Button": with Stable Layout on (the
  // default), LayoutManager's force-randomize solve is gated on that literal
  // string (see LayoutManager.applyForceLayout's `isManualRedraw` check) —
  // anything else silently falls through to a fit-only pass that re-centers
  // the camera without actually spreading piled-up nodes apart.
  $effect(() => {
    const currentCy = controller.cy;
    if (currentCy && graph.layoutRequest > 0) {
      untrack(() =>
        controller.applyCurrentLayout({
          reason: "UI Redraw Button",
          isForced: true,
          reseed: true,
        }),
      );
    }
  });

  // Image Sync
  $effect(() => {
    void graph.elements;
    void graph.showImages;
    void graph.perfStylingActive;
    void controller.cy;
    void controller.isSuspended;
    // Silhouettes are tinted from the theme's entity-type palette (issue
    // #2680), so a theme or category-colour change has to re-resolve them —
    // otherwise already-painted glyphs keep the previous theme's colour.
    void themeStore.activeTheme?.id;
    void categories.list;
    untrack(() => controller.syncImages());
  });

  // Large-graph render hints. cy is built while the vault is still empty, so
  // the renderer-level perf flags (hideEdgesOnViewport, motionBlur) can't be
  // set at init — re-apply them on the live renderer once isLargeGraph settles.
  $effect(() => {
    void graph.isLargeGraph;
    void controller.cy;
    void controller.isSuspended;
    untrack(() => controller.syncRenderHints());
  });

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
