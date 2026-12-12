import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { untrack } from "svelte";
import { fitCamera, type getGraphStyles } from "graph-engine";
import type { GraphViewController } from "./graph-view-controller.svelte";
import type { GraphViewDependencies } from "./graph-view-types";
import type { themeStore as themeStoreType } from "#lib/stores/theme.svelte.js";
import type { categories as categoriesType } from "#lib/stores/categories.svelte.js";

/** Wires vault, graph and style changes to the rendering controller. */
export function connectGraphRendering(
  controller: GraphViewController,
  { graph, vault }: Pick<GraphViewDependencies, "graph" | "vault">,
  getContainer: () => HTMLElement | undefined,
  getStyle: () => ReturnType<typeof getGraphStyles>,
) {
  $effect(() => {
    void controller.requiresReinitialization;
    if (controller.consumeReinitializationRequest()) {
      const container = getContainer();
      if (container) void controller.init(container, getStyle());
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
    const currentStyle = getStyle();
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
}

/** Applied after selection so camera requests and presentation keep their ordering. */
export function connectGraphPresentation(
  controller: GraphViewController,
  {
    graph,
    connectionModeStore,
    themeStore,
    categories,
  }: Pick<GraphViewDependencies, "graph" | "connectionModeStore"> & {
    themeStore: typeof themeStoreType;
    categories: typeof categoriesType;
  },
) {
  // Connect Mode Visual Cleanup
  $effect(() => {
    if (!connectionModeStore.isConnecting && controller.cy) {
      controller.cy.$(".selected-source").removeClass("selected-source");
    }
  });

  // Fit request
  $effect(() => {
    const currentCy = controller.cy;
    void controller.isSuspended;
    if (currentCy && graph.fitRequest > 0 && !controller.isSuspended) {
      untrack(() =>
        currentCy.animate({
          // Omit explicit elements so fitCamera uses nodeFitBounds(cy)'s
          // NAMED_FIT_NODE_LIMIT fast path on large graphs while keeping a
          // comfortable margin around the frame.
          ...fitCamera(currentCy, 48),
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
    void vaultRegistry.activeVaultRecord?.artworkMode;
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
}
