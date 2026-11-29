import { untrack } from "svelte";
import type { Core, NodeSingular } from "cytoscape";
import type { Entity } from "schema";
import type { GraphViewDependencies, GraphViewHost } from "./graph-view-types";
import { NodeHighlight } from "./node-highlight";
import { DEFAULT_SEARCH_ENTITY_ZOOM } from "../search/search-focus";
import { MOBILE_ENTRY_MIN_ZOOM, resolveMobileEntryId } from "./mobile-entry";

/** Selection owns camera navigation and the temporary node pulse. */
export class GraphViewSelection {
  private nodeHighlight = new NodeHighlight();
  private mobileEntryVaultId: string | null = null;

  constructor(
    private host: GraphViewHost,
    private deps: Pick<
      GraphViewDependencies,
      "graph" | "vault" | "layoutUIStore"
    >,
  ) {}

  connect(surfaceCovered: () => boolean) {
    const { graph, vault, layoutUIStore } = this.deps;
    // Membership changes revalidate the focus root; ordinary selections don't.
    $effect(() => {
      void graph.elements;
      if (this.host.cy && graph.focusViewActive) graph.ensureFocusRoot();
    });

    $effect(() => {
      void this.host.pendingSearchFocus;
      void graph.focusRootId;
      this.applySelection();
    });

    const activeMobileVaultKey = $derived(
      vault.demoVaultName
        ? `demo:${vault.demoVaultName}`
        : (vault.activeVaultId ?? "default"),
    );
    const canApplyMobileEntryZoom = $derived(
      layoutUIStore.isMobile &&
        this.host.loadPhase === "ready" &&
        !surfaceCovered() &&
        this.mobileEntryVaultId !== activeMobileVaultKey,
    );
    // Run after selection so its camera movement cannot undo the entry zoom.
    $effect(() => {
      const cy = this.host.cy;
      const entities = vault.allEntities;
      if (!canApplyMobileEntryZoom || !cy) return;
      this.applyMobileEntry(cy, entities, activeMobileVaultKey);
    });

    $effect(() => {
      if (layoutUIStore.mainViewMode === "focus") {
        untrack(() => {
          if (this.host.selectedId) this.host.clearGraphSelection();
        });
      }
    });

    $effect(() => {
      const cy = this.host.cy;
      const findCounter = layoutUIStore.findNodeCounter;
      const selectedId = this.host.selectedId;
      if (!cy || !selectedId) return;
      const node = cy.$id(selectedId);
      if (node.length > 0 && findCounter >= 0) {
        untrack(() => this.centerOnNode(node, false));
      }
    });
  }

  centerOnNode(
    node: NodeSingular,
    animate = true,
    customZoom: number | null = null,
  ) {
    const cy = this.host.cy;
    if (!cy) return;
    const { vault, layoutUIStore } = this.deps;
    const zoom = customZoom !== null ? customZoom : cy.zoom();
    const position = node.position();
    const sidebarWidth =
      !layoutUIStore.isMobile &&
      !!vault.selectedEntityId &&
      layoutUIStore.rightSidebarWidth
        ? layoutUIStore.rightSidebarWidth
        : 0;
    const pan = {
      x: (cy.width() - sidebarWidth) / 2 - zoom * position.x,
      y: cy.height() / 2 - zoom * position.y,
    };
    if (animate) {
      cy.animate({ pan, zoom, duration: 800, easing: "ease-out-cubic" });
    } else {
      cy.viewport({ pan, zoom });
    }
  }

  applySelection() {
    const cy = this.host.cy;
    const selectedId = this.host.selectedId;
    if (!cy) return;

    this.navigateOutsideFocus(selectedId);
    this.host.applyFocus(selectedId);
    if (!selectedId) {
      this.clearSelection();
      return;
    }

    const node = cy.$id(selectedId);
    if (node.length === 0) {
      if (this.host.pendingSearchFocus?.entityId === selectedId) {
        this.host.pendingSearchFocus = null;
      }
      return;
    }
    this.focusSelectedNode(node, selectedId);
  }

  private navigateOutsideFocus(selectedId: string | null) {
    const { graph } = this.deps;
    if (
      selectedId &&
      graph.focusViewActive &&
      graph.focusRootId !== selectedId &&
      this.host.cy!.$id(selectedId).length === 0
    ) {
      graph.navigateFocusTo(selectedId);
    }
  }

  private focusSelectedNode(node: NodeSingular, selectedId: string) {
    const pending = this.host.pendingSearchFocus;
    const zoom =
      pending?.entityId === selectedId
        ? (pending.zoom ?? DEFAULT_SEARCH_ENTITY_ZOOM)
        : null;
    untrack(() => {
      this.centerOnNode(node, true, zoom);
      this.nodeHighlight.pulse(this.host.cy!, node, selectedId);
    });
    if (zoom !== null) this.host.pendingSearchFocus = null;
  }

  private clearSelection() {
    untrack(() => {
      this.nodeHighlight.clear(this.host.cy!);
      this.host.cy!.$("node:selected").unselect();
    });
    if (this.host.pendingSearchFocus) this.host.pendingSearchFocus = null;
  }

  applyMobileEntry(cy: Core, entities: Entity[], vaultKey: string) {
    const entryId = resolveMobileEntryId(
      entities,
      this.host.selectedId,
      this.deps.vault.inboundConnections,
    );
    if (!entryId) return;
    const node = cy.$id(entryId);
    if (node.length === 0) return;

    this.mobileEntryVaultId = vaultKey;
    untrack(() =>
      this.centerOnNode(node, true, Math.max(cy.zoom(), MOBILE_ENTRY_MIN_ZOOM)),
    );
  }
}
