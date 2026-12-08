import { afterEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import {
  connectGraphRendering,
  connectGraphPresentation,
} from "./graph-view-rendering.svelte";

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((stop) => stop()));

function setup() {
  const cy = {
    style: vi.fn(),
    animate: vi.fn(),
    elements: vi.fn(() => []),
    nodes: vi.fn(() => ({})),
    $: vi.fn(() => ({ removeClass: vi.fn() })),
  };
  const controller = $state({
    cy: cy as typeof cy | undefined,
    isSuspended: false,
    requiresReinitialization: false,
    communityHulls: undefined,
    loadPhase: "ready",
    init: vi.fn(),
    syncCommunityHulls: vi.fn(),
    handleModeChange: vi.fn(),
    reconcileLoadState: vi.fn(),
    syncElements: vi.fn(),
    syncImages: vi.fn(),
    syncRenderHints: vi.fn(),
    applyCurrentLayout: vi.fn(),
    consumeReinitializationRequest: vi.fn<() => boolean>(),
  });
  controller.consumeReinitializationRequest.mockImplementation(() => {
    const requested = controller.requiresReinitialization;
    controller.requiresReinitialization = false;
    return requested;
  });
  const graph = $state({
    communityMode: "soft",
    timelineMode: false,
    orbitMode: false,
    centralNodeId: null,
    elements: [] as unknown[],
    activeLabels: new Set(),
    activeCategories: new Set(),
    labelFilterMode: "OR",
    showImages: true,
    perfStylingActive: false,
    isLargeGraph: false,
    fitRequest: 0,
    layoutRequest: 0,
  });
  const deps = $state({
    graph,
    vault: {
      status: "idle",
      allEntities: [] as unknown[],
      activeVaultId: "a",
    },
    themeStore: { activeTheme: { id: "day" } },
    categories: { list: [] as unknown[] },
    connectionModeStore: { isConnecting: true },
  });
  const styles = $state({
    value: [{ selector: "node", style: { opacity: 1 } }],
  });
  const container = document.createElement("div");
  const stop = $effect.root(() => {
    connectGraphRendering(
      controller as any,
      deps as any,
      () => container,
      () => styles.value as any,
    );
    connectGraphPresentation(controller as any, deps as any);
  });
  cleanups.push(stop);
  flushSync();
  return { controller, deps, styles, cy, container, stop };
}

describe("graph view rendering subscriptions", () => {
  it("synchronises elements, load state, modes and appearance initially and when their inputs change", () => {
    const { controller, deps } = setup();
    for (const sync of [
      controller.syncElements,
      controller.syncCommunityHulls,
      controller.handleModeChange,
      controller.reconcileLoadState,
      controller.syncImages,
      controller.syncRenderHints,
    ])
      expect(sync).toHaveBeenCalledOnce();
    deps.graph.activeLabels = new Set(["a"]);
    deps.graph.centralNodeId = "a" as any;
    deps.graph.communityMode = "strong";
    deps.vault.status = "loading";
    deps.graph.isLargeGraph = true;
    flushSync();
    expect(controller.syncElements).toHaveBeenCalledTimes(2);
    expect(controller.handleModeChange).toHaveBeenCalledTimes(2);
    expect(controller.syncCommunityHulls).toHaveBeenCalledTimes(2);
    expect(controller.reconcileLoadState).toHaveBeenCalledTimes(2);
    expect(controller.syncRenderHints).toHaveBeenCalledTimes(2);
  });

  it("deduplicates equivalent styles and applies changed styles", () => {
    const { cy, styles } = setup();
    expect(cy.style).toHaveBeenCalledOnce();
    styles.value = [{ selector: "node", style: { opacity: 1 } }];
    flushSync();
    expect(cy.style).toHaveBeenCalledOnce();
    styles.value = [{ selector: "node", style: { opacity: 0.5 } }];
    flushSync();
    expect(cy.style).toHaveBeenCalledTimes(2);
    expect(cy.style).toHaveBeenLastCalledWith(styles.value);
  });

  it("reinitialises only on a consumed request using the current container and style", () => {
    const { controller, container, styles } = setup();
    expect(controller.init).not.toHaveBeenCalled();
    controller.requiresReinitialization = true;
    flushSync();
    expect(controller.init).toHaveBeenCalledExactlyOnceWith(
      container,
      styles.value,
    );
    expect(controller.requiresReinitialization).toBe(false);
  });

  it("refreshes images for theme and category changes", () => {
    const { controller, deps } = setup();
    deps.themeStore.activeTheme.id = "night";
    flushSync();
    deps.categories.list = [{}];
    flushSync();
    expect(controller.syncImages).toHaveBeenCalledTimes(3);
  });

  it("defers fit while suspended and preserves the redraw reason and reseed option", () => {
    const { cy, controller, deps } = setup();
    controller.isSuspended = true;
    deps.graph.fitRequest++;
    flushSync();
    expect(cy.animate).not.toHaveBeenCalled();
    controller.isSuspended = false;
    deps.graph.layoutRequest++;
    flushSync();
    expect(cy.animate).toHaveBeenCalledWith({
      fit: { eles: [], padding: 48 },
      duration: 800,
      easing: "ease-out-cubic",
    });
    expect(controller.applyCurrentLayout).toHaveBeenCalledWith({
      reason: "UI Redraw Button",
      isForced: true,
      reseed: true,
    });
  });

  it("fits above the toolbar using nodeFitBounds when the graph reserves room for it (#5523, #5594)", () => {
    const { cy, deps } = setup();
    const bb = { x1: 0, y1: 0, x2: 100, y2: 100, w: 100, h: 100 };
    const visibleNodes = Object.assign([], { boundingBox: () => bb });
    Object.assign(cy, {
      scratch: () => 56,
      nodes: vi.fn((selector?: string) =>
        selector === ":visible" ? visibleNodes : { boundingBox: () => bb },
      ),
      width: () => 496,
      height: () => 452,
      minZoom: () => 0.1,
      maxZoom: () => 9,
    });
    deps.graph.fitRequest++;
    flushSync();
    expect(cy.elements).not.toHaveBeenCalled();
    expect(cy.nodes).toHaveBeenCalled();
    expect(cy.animate).toHaveBeenLastCalledWith({
      zoom: 3,
      pan: { x: 98, y: 48 },
      duration: 800,
      easing: "ease-out-cubic",
    });
  });

  it("clears connection styling only after connection mode ends", () => {
    const { cy, deps } = setup();
    expect(cy.$).not.toHaveBeenCalled();
    deps.connectionModeStore.isConnecting = false;
    flushSync();
    expect(cy.$).toHaveBeenCalledWith(".selected-source");
    expect(cy.$.mock.results[0].value.removeClass).toHaveBeenCalledWith(
      "selected-source",
    );
  });

  it("skips camera and stylesheet work without a graph and stops subscriptions on teardown", () => {
    const { controller, deps, cy, styles, stop } = setup();
    controller.cy = undefined;
    deps.graph.fitRequest++;
    deps.graph.layoutRequest++;
    styles.value = [{ selector: "node", style: { opacity: 0.25 } }];
    flushSync();
    expect(cy.style).toHaveBeenCalledOnce();
    expect(cy.animate).not.toHaveBeenCalled();
    expect(controller.applyCurrentLayout).not.toHaveBeenCalled();
    const count = controller.syncElements.mock.calls.length;
    stop();
    deps.graph.elements = [{}];
    flushSync();
    expect(controller.syncElements).toHaveBeenCalledTimes(count);
  });
});
