import { describe, it, expect, vi, beforeEach } from "vitest";
import cytoscape from "cytoscape";
import { imageFocusBackgroundPosition } from "schema";
import { GraphContextMenuController } from "./graph-context-menu-controller.svelte";

describe("GraphContextMenuController", () => {
  let deps: any;
  let cy: any;
  let controller: GraphContextMenuController;

  beforeEach(() => {
    cy = {
      on: vi.fn(),
      off: vi.fn(),
      $: vi.fn().mockReturnValue({
        map: vi.fn().mockReturnValue([]),
      }),
      getElementById: vi.fn().mockReturnValue({ length: 0, data: vi.fn() }),
      style: vi.fn().mockReturnValue({ update: vi.fn() }),
    };

    deps = {
      graph: { setCentralNode: vi.fn() },
      vault: {
        entities: {},
        updateEntity: vi.fn(),
        batchUpdate: vi.fn(),
        bulkAddLabel: vi.fn(),
        bulkRemoveLabel: vi.fn(),
        deleteEntity: vi.fn(),
        resolveImageUrl: vi.fn(),
      },
      oracle: { drawEntity: vi.fn() },
      revisionService: { revise: vi.fn() },
      canvasRegistry: {
        addEntities: vi.fn(),
        createCanvas: vi.fn(),
        canvases: {},
      },
      modalUIStore: {
        openMergeDialog: vi.fn(),
        openBulkLabelDialog: vi.fn(),
        openCanvasSelection: vi.fn(),
        openLightbox: vi.fn(),
        openRevisionDialog: vi.fn(),
        openIntentCreateMenu: vi.fn(),
        openZenMode: vi.fn(),
      },
      connectionModeStore: { startSelectionConnection: vi.fn() },
      notificationStore: {
        notify: vi.fn(),
        confirm: vi.fn().mockResolvedValue(true),
      },
    };

    controller = new GraphContextMenuController(() => cy, deps);
  });

  it("should set central node and close menu", () => {
    controller.targetId = "node-1";
    controller.contextMenuOpen = true;

    controller.setCentralNode();

    expect(deps.graph.setCentralNode).toHaveBeenCalledWith("node-1");
    expect(controller.contextMenuOpen).toBe(false);
  });

  it("should open a single node in Zen Mode and close the menu", () => {
    controller.selectedNodes = ["node-1"];
    controller.contextMenuOpen = true;

    controller.handleOpenZenMode();

    expect(deps.modalUIStore.openZenMode).toHaveBeenCalledWith("node-1");
    expect(controller.contextMenuOpen).toBe(false);
  });

  it("should not open Zen Mode for multiple selected nodes", () => {
    controller.selectedNodes = ["node-1", "node-2"];
    controller.contextMenuOpen = true;

    controller.handleOpenZenMode();

    expect(deps.modalUIStore.openZenMode).not.toHaveBeenCalled();
    expect(controller.contextMenuOpen).toBe(true);
  });

  it("should open merge dialog for multiple nodes", () => {
    controller.selectedNodes = ["node-1", "node-2"];
    controller.handleMerge();

    expect(deps.modalUIStore.openMergeDialog).toHaveBeenCalledWith([
      "node-1",
      "node-2",
    ]);
  });

  it("should update entity category", async () => {
    controller.selectedNodes = ["node-1"];
    await controller.handleSetCategory("person");

    expect(deps.vault.updateEntity).toHaveBeenCalledWith("node-1", {
      type: "person",
    });
    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      "Category updated.",
      "success",
    );
  });

  it("should handle bulk category update", async () => {
    controller.selectedNodes = ["node-1", "node-2"];
    await controller.handleSetCategory("place");

    expect(deps.vault.batchUpdate).toHaveBeenCalled();
    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      "Updated 2 nodes.",
      "success",
    );
  });

  it("should update entity image focus, patch only the live node data without full graph restyle, then close the menu", async () => {
    const nodeData = vi.fn();
    cy.getElementById.mockReturnValue({ length: 1, data: nodeData });
    const styleUpdate = vi.fn();
    cy.style.mockReturnValue({ update: styleUpdate });
    controller.selectedNodes = ["node-1"];
    controller.imagePickerOpen = true;
    controller.contextMenuOpen = true;

    await controller.handleSetImageFocus("bottom");

    expect(deps.vault.updateEntity).toHaveBeenCalledWith("node-1", {
      imageFocus: "bottom",
    });
    expect(cy.getElementById).toHaveBeenCalledWith("node-1");
    expect(nodeData).toHaveBeenCalledWith("imageFocus", "bottom");
    expect(cy.style).not.toHaveBeenCalled();
    expect(styleUpdate).not.toHaveBeenCalled();
    expect(controller.imagePickerOpen).toBe(false);
    expect(controller.contextMenuOpen).toBe(false);
  });

  it("updates real Cytoscape crop position on the target node without dirtying untouched nodes or writing inline styles", async () => {
    const realCy = cytoscape({
      headless: true,
      styleEnabled: true,
      elements: [
        { data: { id: "target", imageFocus: "top" } },
        { data: { id: "untouched", imageFocus: "top" } },
      ],
      style: [
        {
          selector: "node",
          style: {
            "background-position-x": (ele: any) =>
              imageFocusBackgroundPosition(ele.data("imageFocus")).x,
            "background-position-y": (ele: any) =>
              imageFocusBackgroundPosition(ele.data("imageFocus")).y,
          },
        },
      ],
    });
    const target = realCy.$id("target");
    const untouched = realCy.$id("untouched");
    expect(target.style("background-position-y")).toBe("0%");
    expect(untouched.style("background-position-y")).toBe("0%");
    expect((target as any)._private.styleDirty).toBe(false);
    expect((untouched as any)._private.styleDirty).toBe(false);

    const styleUpdate = vi.spyOn(realCy.style(), "update");
    const styleEvents: string[] = [];
    realCy.on("style", "node", (evt) => styleEvents.push(evt.target.id()));

    const realController = new GraphContextMenuController(() => realCy, deps);
    realController.selectedNodes = ["target"];
    realController.imagePickerOpen = true;
    realController.contextMenuOpen = true;

    await realController.handleSetImageFocus("bottom");

    expect(deps.vault.updateEntity).toHaveBeenCalledWith("target", {
      imageFocus: "bottom",
    });
    expect(styleUpdate).not.toHaveBeenCalled();
    expect(styleEvents).toEqual(["target"]);
    expect((untouched as any)._private.styleDirty).toBe(false);
    expect(target.style("background-position-x")).toBe("50%");
    expect(target.style("background-position-y")).toBe("100%");

    // Must survive NodeHighlight.pulse()/clear() calling node.removeStyle().
    target.removeStyle();
    expect(target.style("background-position-y")).toBe("100%");
    expect(realController.imagePickerOpen).toBe(false);
    expect(realController.contextMenuOpen).toBe(false);
    realCy.destroy();
  });

  it("completes cleanly without writing node data or restyling when the node is missing from the graph (negative)", async () => {
    const nodeData = vi.fn();
    cy.getElementById.mockReturnValue({ length: 0, data: nodeData });
    controller.selectedNodes = ["missing-node"];
    controller.imagePickerOpen = true;
    controller.contextMenuOpen = true;

    await controller.handleSetImageFocus("bottom");

    expect(deps.vault.updateEntity).toHaveBeenCalledWith("missing-node", {
      imageFocus: "bottom",
    });
    expect(cy.getElementById).toHaveBeenCalledWith("missing-node");
    expect(nodeData).not.toHaveBeenCalled();
    expect(cy.style).not.toHaveBeenCalled();
    expect(controller.imagePickerOpen).toBe(false);
    expect(controller.contextMenuOpen).toBe(false);
  });

  it("returns without querying or restyling when the graph instance is destroyed or absent (negative)", async () => {
    cy.destroyed = vi.fn().mockReturnValue(true);
    controller.selectedNodes = ["node-1"];

    await controller.handleSetImageFocus("bottom");

    expect(deps.vault.updateEntity).toHaveBeenCalledWith("node-1", {
      imageFocus: "bottom",
    });
    expect(cy.getElementById).not.toHaveBeenCalled();
    expect(cy.style).not.toHaveBeenCalled();

    const nullCyController = new GraphContextMenuController(
      () => null as any,
      deps,
    );
    nullCyController.selectedNodes = ["node-1"];
    await nullCyController.handleSetImageFocus("top");
    expect(deps.notificationStore.notify).not.toHaveBeenCalled();
  });

  it("notifies and does not mutate the live node when vault.updateEntity rejects (negative)", async () => {
    const nodeData = vi.fn();
    cy.getElementById.mockReturnValue({ length: 1, data: nodeData });
    deps.vault.updateEntity.mockRejectedValue(new Error("save failed"));
    controller.selectedNodes = ["node-1"];
    controller.imagePickerOpen = true;
    controller.contextMenuOpen = true;

    await controller.handleSetImageFocus("bottom");

    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      "Failed to update image focus: save failed",
      "error",
    );
    expect(cy.getElementById).not.toHaveBeenCalled();
    expect(nodeData).not.toHaveBeenCalled();
    expect(cy.style).not.toHaveBeenCalled();
  });

  it("should not update image focus for a multi-node selection", async () => {
    controller.selectedNodes = ["node-1", "node-2"];

    await controller.handleSetImageFocus("top");

    expect(deps.vault.updateEntity).not.toHaveBeenCalled();
  });

  it("should read the single selected node's image focus", () => {
    deps.vault.entities = { "node-1": { imageFocus: "left" } };
    controller.selectedNodes = ["node-1"];

    expect(controller.currentImageFocus).toBe("left");
  });

  it("should have no image focus reading for a multi-node selection", () => {
    controller.selectedNodes = ["node-1", "node-2"];

    expect(controller.currentImageFocus).toBeUndefined();
  });

  it("should return correct labels and isImportant status", () => {
    controller.selectedNodes = [];
    expect(controller.isImportant).toBe(false);
    expect(controller.importantActionLabel).toBe("Mark Important");

    controller.selectedNodes = ["node-1", "node-2"];
    deps.vault.entities = {
      "node-1": { id: "node-1", labels: ["important"] },
      "node-2": { id: "node-2", labels: ["not-important"] },
    };
    expect(controller.isImportant).toBe(false);
    expect(controller.importantActionLabel).toBe("Mark Important");

    deps.vault.entities = {
      "node-1": { id: "node-1", labels: ["important"] },
      "node-2": { id: "node-2", labels: ["IMPORTANT"] },
    };
    // Mock deps.vault is a plain object (not $state), so reassign selectedNodes to invalidate $derived.
    controller.selectedNodes = ["node-1", "node-2"];
    expect(controller.isImportant).toBe(true);
    expect(controller.importantActionLabel).toBe("Remove Important");
  });

  it("should untoggle important status if nodes are already important", async () => {
    deps.vault.bulkRemoveLabel.mockResolvedValue(2);
    controller.contextMenuOpen = true;
    controller.selectedNodes = ["node-1", "node-2"];
    deps.vault.entities = {
      "node-1": { id: "node-1", labels: ["important"] },
      "node-2": { id: "node-2", labels: ["important"] },
    };

    await controller.handleMarkImportant();

    expect(deps.vault.bulkRemoveLabel).toHaveBeenCalledWith(
      ["node-1", "node-2"],
      "important",
    );
    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      'Removed "important" status from 2 nodes.',
      "success",
    );
    expect(controller.contextMenuOpen).toBe(false);
  });

  it("should mark selected nodes important", async () => {
    deps.vault.bulkAddLabel.mockResolvedValue(2);
    controller.contextMenuOpen = true;
    controller.selectedNodes = ["node-1", "node-2"];

    await controller.handleMarkImportant();

    expect(deps.vault.bulkAddLabel).toHaveBeenCalledWith(
      ["node-1", "node-2"],
      "important",
    );
    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      'Marked 2 nodes as "important".',
      "success",
    );
    expect(controller.contextMenuOpen).toBe(false);
  });

  it("should report when selected nodes are already important", async () => {
    deps.vault.bulkAddLabel.mockResolvedValue(0);
    controller.selectedNodes = ["node-1"];

    await controller.handleMarkImportant();

    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      'Already marked as "important".',
      "info",
    );
  });

  it("should report when multiple selected nodes are already important", async () => {
    deps.vault.bulkAddLabel.mockResolvedValue(0);
    controller.selectedNodes = ["node-1", "node-2"];

    await controller.handleMarkImportant();

    expect(deps.vault.bulkAddLabel).toHaveBeenCalledWith(
      ["node-1", "node-2"],
      "important",
    );
    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      'Selected nodes are already marked as "important".',
      "info",
    );
  });

  it("should close open graph submenus when marking nodes important", async () => {
    deps.vault.bulkAddLabel.mockResolvedValue(1);
    controller.contextMenuOpen = true;
    controller.canvasPickerOpen = true;
    controller.categoryPickerOpen = true;
    controller.imagePickerOpen = true;
    controller.selectedNodes = ["node-1"];

    await controller.handleMarkImportant();

    expect(controller.contextMenuOpen).toBe(false);
    expect(controller.canvasPickerOpen).toBe(false);
    expect(controller.categoryPickerOpen).toBe(false);
    expect(controller.imagePickerOpen).toBe(false);
  });

  it("keeps the context menu open when tap releases a long press", () => {
    let contextHandler: any;
    let tapStartHandler: any;
    let tapEndHandler: any;
    let tapHandler: any;
    let currentTime = 1_000;
    deps.clock = { now: () => currentTime };
    controller = new GraphContextMenuController(() => cy, deps);

    const scratchData: Record<string, any> = {};
    cy.scratch = vi.fn((key: string, val?: any) => {
      if (val !== undefined) scratchData[key] = val;
      return scratchData[key];
    });

    cy.on.mockImplementation((event: string, ...args: any[]) => {
      if (event === "cxttap taphold" && args[0] === "node") {
        contextHandler = args[1];
      } else if (event === "tapstart" && args.length === 1) {
        tapStartHandler = args[0];
      } else if (event === "tapend" && args.length === 1) {
        tapEndHandler = args[0];
      } else if (event === "tap" && args.length === 1) {
        tapHandler = args[0];
      }
    });

    controller.setupEvents();
    expect(contextHandler).toBeDefined();
    expect(tapStartHandler).toBeDefined();
    expect(tapEndHandler).toBeDefined();
    expect(tapHandler).toBeDefined();

    const mockNode = {
      id: () => "node-1",
      selected: () => false,
      renderedPosition: () => ({ x: 50, y: 50 }),
    };

    currentTime = 1_000;
    tapStartHandler({});
    contextHandler({
      type: "taphold",
      target: mockNode,
      renderedPosition: { x: 50, y: 50 },
    });
    expect(controller.contextMenuOpen).toBe(true);

    currentTime = 2_000;
    tapEndHandler({});
    currentTime = 2_001;
    tapHandler({});

    expect(controller.contextMenuOpen).toBe(true);
    expect(scratchData._lastCxtTap).toBe(2_000);
  });

  it("closes the context menu for an ordinary tap", () => {
    let tapHandler: any;
    const scratchData: Record<string, any> = {};
    cy.scratch = vi.fn((key: string, val?: any) => {
      if (val !== undefined) scratchData[key] = val;
      return scratchData[key];
    });
    cy.on.mockImplementation((event: string, ...args: any[]) => {
      if (event === "tap" && args.length === 1) {
        tapHandler = args[0];
      }
    });

    controller.setupEvents();
    controller.contextMenuOpen = true;
    tapHandler({});

    expect(controller.contextMenuOpen).toBe(false);
  });

  it("should not mark important when no nodes are selected", async () => {
    controller.selectedNodes = [];

    await controller.handleMarkImportant();

    expect(deps.vault.bulkAddLabel).not.toHaveBeenCalled();
    expect(deps.notificationStore.notify).not.toHaveBeenCalled();
  });

  it("should report important label failures", async () => {
    deps.vault.bulkAddLabel.mockRejectedValue(new Error("save failed"));
    controller.selectedNodes = ["node-1"];

    await controller.handleMarkImportant();

    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      "Failed to update important label: save failed",
      "error",
    );
  });

  it("should trigger image generation", async () => {
    controller.selectedNodes = ["node-1"];
    await controller.handleGenerateImage();

    expect(deps.oracle.drawEntity).toHaveBeenCalledWith("node-1");
  });

  it("should keep graph image generation on the central entity draw path", async () => {
    deps.vault.entities["node-1"] = {
      id: "node-1",
      title: "Glass Tower",
      type: "location",
    };
    controller.selectedNodes = ["node-1"];

    await controller.handleGenerateImage();

    expect(deps.oracle.drawEntity).toHaveBeenCalledTimes(1);
    expect(deps.oracle.drawEntity).toHaveBeenCalledWith("node-1");
  });

  it("should handle node deletion with confirmation", async () => {
    controller.selectedNodes = ["node-1"];
    await controller.deleteNodes();

    expect(deps.notificationStore.confirm).toHaveBeenCalled();
    expect(deps.vault.deleteEntity).toHaveBeenCalledWith("node-1");
  });

  it("should open context menu at cursor position when right clicking empty space", () => {
    let bgHandler: any;
    cy.on.mockImplementation((event: string, ...args: any[]) => {
      if (event === "cxttap taphold" && args.length === 1) {
        bgHandler = args[0];
      }
    });

    controller.setupEvents();

    expect(bgHandler).toBeDefined();

    bgHandler({ target: cy, renderedPosition: { x: 150, y: 250 } });

    expect(controller.targetId).toBeNull();
    expect(controller.selectedNodes).toEqual([]);
    expect(controller.position).toEqual({ x: 150, y: 250 });
    expect(controller.contextMenuOpen).toBe(true);
  });

  it("should handle handleCreateNewEntity by closing menu and opening create modal", () => {
    controller.contextMenuOpen = true;

    controller.handleCreateNewEntity();

    expect(controller.contextMenuOpen).toBe(false);
    expect(deps.modalUIStore.openIntentCreateMenu).toHaveBeenCalledTimes(1);
  });

  it("should not open create modal from handleCreateNewEntity in guest mode", () => {
    deps.vault.isGuest = true;
    controller.contextMenuOpen = true;

    controller.handleCreateNewEntity();

    expect(controller.contextMenuOpen).toBe(false);
    expect(deps.modalUIStore.openIntentCreateMenu).not.toHaveBeenCalled();
  });

  it("should open context menu for edge right-click with connection metadata", () => {
    let edgeHandler: any;
    cy.on.mockImplementation((event: string, ...args: any[]) => {
      if (event === "cxttap taphold" && args[0] === "edge") {
        edgeHandler = args[1];
      }
    });

    controller.setupEvents();
    expect(edgeHandler).toBeDefined();

    const mockEdge = {
      data: () => ({
        source: "node-a",
        target: "node-b",
        connectionType: "ally",
      }),
    };

    edgeHandler({ target: mockEdge, renderedPosition: { x: 100, y: 200 } });

    expect(controller.targetId).toBeNull();
    expect(controller.targetEdge).toEqual({
      source: "node-a",
      target: "node-b",
      type: "ally",
    });
    expect(controller.position).toEqual({ x: 100, y: 200 });
    expect(controller.contextMenuOpen).toBe(true);
  });

  it("should instantly delete edge connection via vault.removeConnection", async () => {
    deps.vault.removeConnection = vi.fn().mockResolvedValue(true);
    controller.targetEdge = {
      source: "node-a",
      target: "node-b",
      type: "ally",
      label: "Sworn",
    };
    controller.contextMenuOpen = true;

    await controller.handleDeleteEdge();

    expect(deps.vault.removeConnection).toHaveBeenCalledWith(
      "node-a",
      "node-b",
      "ally",
      "Sworn",
    );
    expect(controller.targetEdge).toBeNull();
    expect(controller.contextMenuOpen).toBe(false);
  });

  it("should not delete edge connection in guest mode", async () => {
    deps.vault.isGuest = true;
    deps.vault.removeConnection = vi.fn();
    controller.targetEdge = {
      source: "node-a",
      target: "node-b",
      type: "ally",
    };
    controller.contextMenuOpen = true;

    await controller.handleDeleteEdge();

    expect(deps.vault.removeConnection).not.toHaveBeenCalled();
  });

  it("hides the edge's connection instead of deleting it", async () => {
    deps.vault.isGuest = false;
    deps.vault.setConnectionHidden = vi.fn();
    deps.vault.removeConnection = vi.fn();
    controller.targetEdge = {
      source: "node-a",
      target: "node-b",
      type: "ally",
    };
    controller.contextMenuOpen = true;

    await controller.handleHideEdge();

    expect(deps.vault.setConnectionHidden).toHaveBeenCalledWith(
      "node-a",
      "node-b",
      "ally",
      true,
    );
    expect(deps.vault.removeConnection).not.toHaveBeenCalled();
    expect(controller.targetEdge).toBeNull();
    expect(controller.contextMenuOpen).toBe(false);
  });

  it("should not hide an edge in guest mode", async () => {
    deps.vault.isGuest = true;
    deps.vault.setConnectionHidden = vi.fn();
    controller.targetEdge = {
      source: "node-a",
      target: "node-b",
      type: "ally",
    };

    await controller.handleHideEdge();

    expect(deps.vault.setConnectionHidden).not.toHaveBeenCalled();
  });
});
