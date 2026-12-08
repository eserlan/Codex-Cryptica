import { afterEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import type { NodeSingular } from "cytoscape";
import { GraphViewSelection } from "./graph-view-selection.svelte";
import { DEFAULT_SEARCH_ENTITY_ZOOM } from "../search/search-focus";
import { MOBILE_ENTRY_MIN_ZOOM } from "./mobile-entry";

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));

function setup() {
  const node = {
    length: 1,
    position: () => ({ x: 20, y: 30 }),
    style: vi.fn(() => undefined),
    animate: vi.fn(),
    removeStyle: vi.fn(),
    stop: vi.fn().mockReturnThis(),
  };
  const cy = {
    $id: vi.fn(() => node),
    $: vi.fn(() => ({ unselect: vi.fn() })),
    nodes: vi.fn(() => ({ stop: vi.fn() })),
    width: () => 1000,
    height: () => 600,
    zoom: vi.fn(() => 0.5),
    animate: vi.fn(),
    viewport: vi.fn(),
  };
  const host = $state<any>({
    cy,
    selectedId: "a",
    loadPhase: "ready",
    pendingSearchFocus: null,
    applyFocus: vi.fn(),
    clearGraphSelection: vi.fn(),
  });
  const deps = $state<any>({
    graph: {
      elements: [],
      focusViewActive: false,
      focusRootId: null,
      ensureFocusRoot: vi.fn(),
      navigateFocusTo: vi.fn(),
    },
    vault: {
      selectedEntityId: "a",
      allEntities: [{ id: "a", connections: [] }],
      inboundConnections: {},
      activeVaultId: "vault-a",
      demoVaultName: null,
    },
    layoutUIStore: {
      isMobile: false,
      rightSidebarWidth: 300,
      mainViewMode: "graph",
      findNodeCounter: -1,
    },
  });
  return {
    node,
    cy,
    host,
    deps,
    selection: new GraphViewSelection(host, deps),
  };
}

describe("GraphViewSelection", () => {
  it("centres a selected node beside the desktop sidebar and pulses it", () => {
    const { host, cy, node, selection } = setup();
    selection.applySelection();

    expect(host.applyFocus).toHaveBeenCalledWith("a");
    expect(cy.animate).toHaveBeenCalledWith({
      pan: { x: 340, y: 285 },
      zoom: 0.5,
      duration: 800,
      easing: "ease-out-cubic",
    });
    expect(node.animate).toHaveBeenCalledWith(
      { style: { "underlay-padding": 24, "underlay-opacity": 0.5 } },
      expect.objectContaining({ duration: 250, easing: "ease-out" }),
    );
  });

  it.each(["mobile", "closed sidebar"])(
    "uses the whole viewport with a %s",
    (mode) => {
      const { deps, cy, node, selection } = setup();
      deps.layoutUIStore.isMobile = mode === "mobile";
      if (mode === "closed sidebar") deps.vault.selectedEntityId = null;
      selection.centerOnNode(node as unknown as NodeSingular, false, 2);

      expect(cy.viewport).toHaveBeenCalledWith({
        pan: { x: 460, y: 240 },
        zoom: 2,
      });
      expect(cy.animate).not.toHaveBeenCalled();
    },
  );

  it("consumes search zoom only after centring the matching node", () => {
    const { host, cy, selection } = setup();
    host.pendingSearchFocus = { entityId: "a", zoom: 1.5 };
    selection.applySelection();
    expect(cy.animate).toHaveBeenCalledWith(
      expect.objectContaining({ zoom: 1.5 }),
    );
    expect(host.pendingSearchFocus).toBeNull();

    host.pendingSearchFocus = { entityId: "a" };
    selection.applySelection();
    expect(cy.animate).toHaveBeenLastCalledWith(
      expect.objectContaining({ zoom: DEFAULT_SEARCH_ENTITY_ZOOM }),
    );
  });

  it("preserves a pending search for a different entity", () => {
    const { host, cy, selection } = setup();
    host.pendingSearchFocus = { entityId: "b", zoom: 2 };
    selection.applySelection();
    expect(host.pendingSearchFocus.entityId).toBe("b");
    expect(cy.animate).toHaveBeenCalledWith(
      expect.objectContaining({ zoom: 0.5 }),
    );
  });

  it("navigates outside the current focus before applying selection", () => {
    const { deps, node, host, cy, selection } = setup();
    deps.graph.focusViewActive = true;
    deps.graph.focusRootId = "b";
    cy.$id.mockReturnValueOnce({ ...node, length: 0 });
    selection.applySelection();
    expect(deps.graph.navigateFocusTo).toHaveBeenCalledWith("a");
    expect(deps.graph.navigateFocusTo.mock.invocationCallOrder[0]).toBeLessThan(
      host.applyFocus.mock.invocationCallOrder[0],
    );
  });

  it("clears an unavailable search target without moving the camera", () => {
    const { node, host, cy, selection } = setup();
    node.length = 0;
    host.pendingSearchFocus = { entityId: "a", zoom: 2 };
    selection.applySelection();
    expect(host.pendingSearchFocus).toBeNull();
    expect(cy.animate).not.toHaveBeenCalled();
    expect(node.animate).not.toHaveBeenCalled();
  });

  it("clears the prior pulse, graph selection and search when deselected", () => {
    const { host, cy, node, selection } = setup();
    selection.applySelection();
    const unselect = vi.fn();
    cy.$.mockReturnValue({ unselect });
    host.selectedId = null;
    host.pendingSearchFocus = { entityId: "a", zoom: 2 };
    selection.applySelection();
    expect(node.stop).toHaveBeenCalled();
    expect(node.removeStyle).toHaveBeenCalled();
    expect(cy.$).toHaveBeenCalledWith("node:selected");
    expect(unselect).toHaveBeenCalledOnce();
    expect(host.pendingSearchFocus).toBeNull();
  });

  it("does nothing without a graph instance", () => {
    const { host, node, cy, selection } = setup();
    host.cy = undefined;
    selection.applySelection();
    selection.centerOnNode(node as unknown as NodeSingular);
    expect(cy.animate).not.toHaveBeenCalled();
    expect(host.applyFocus).not.toHaveBeenCalled();
  });

  it("sets a legible mobile entry zoom for each vault or demo", () => {
    const { deps, cy, selection } = setup();
    deps.layoutUIStore.isMobile = true;
    const stop = $effect.root(() => selection.connect(() => false));
    cleanups.push(stop);
    flushSync();
    expect(cy.animate).toHaveBeenLastCalledWith(
      expect.objectContaining({ zoom: MOBILE_ENTRY_MIN_ZOOM }),
    );
    cy.animate.mockClear();
    flushSync();
    expect(cy.animate).not.toHaveBeenCalled();

    deps.vault.activeVaultId = "vault-b";
    cy.zoom.mockReturnValue(2);
    flushSync();
    expect(cy.animate).toHaveBeenLastCalledWith(
      expect.objectContaining({ zoom: 2 }),
    );
    deps.vault.demoVaultName = "demo";
    flushSync();
    expect(cy.animate).toHaveBeenCalledTimes(2);
  });

  it("waits for a visible, ready mobile graph before entry zoom", () => {
    const { deps, host, cy, selection } = setup();
    host.selectedId = null;
    host.loadPhase = "elements";
    let covered = $state(true);
    const stop = $effect.root(() => selection.connect(() => covered));
    cleanups.push(stop);
    flushSync();
    deps.layoutUIStore.isMobile = true;
    flushSync();
    host.loadPhase = "ready";
    flushSync();
    expect(cy.animate).not.toHaveBeenCalled();
    covered = false;
    flushSync();
    expect(cy.animate).toHaveBeenCalledOnce();
  });

  it("does not consume mobile entry when no entry node is rendered", () => {
    const { deps, node, cy, selection } = setup();
    selection.applyMobileEntry(cy as any, [], "a");
    node.length = 0;
    selection.applyMobileEntry(cy as any, deps.vault.allEntities, "a");
    expect(cy.animate).not.toHaveBeenCalled();
    node.length = 1;
    selection.applyMobileEntry(cy as any, deps.vault.allEntities, "a");
    expect(cy.animate).toHaveBeenCalledOnce();
  });

  it("connects selection, find and focus-mode effects and releases them with their owner", () => {
    const { deps, host, cy, selection } = setup();
    deps.graph.focusViewActive = true;
    const stop = $effect.root(() => selection.connect(() => false));
    cleanups.push(stop);
    flushSync();
    expect(deps.graph.ensureFocusRoot).toHaveBeenCalledOnce();
    expect(cy.viewport).not.toHaveBeenCalled();

    deps.layoutUIStore.findNodeCounter = 1;
    flushSync();
    expect(cy.viewport).toHaveBeenCalledOnce();
    deps.layoutUIStore.mainViewMode = "focus";
    flushSync();
    expect(host.clearGraphSelection).toHaveBeenCalledOnce();
    stop();
    deps.layoutUIStore.findNodeCounter = 2;
    flushSync();
    expect(cy.viewport).toHaveBeenCalledOnce();
  });
});
