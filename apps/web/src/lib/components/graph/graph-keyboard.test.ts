import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  handleGraphDeleteShortcut,
  handleGraphActionShortcut,
  createGraphKeyboardHandler,
} from "./graph-keyboard";

describe("graph view keyboard wiring", () => {
  function setup() {
    const controller: any = {
      cy: { $: () => [], elements: () => ({ unselect: vi.fn() }) },
      selectedId: "a",
      selectedCount: 1,
      applyCurrentLayout: vi.fn(),
    };
    const deps: any = {
      vault: { isGuest: false, deleteEntity: vi.fn() },
      graph: {
        toggleTimeline: vi.fn(),
        toggleLabels: vi.fn(),
        toggleImages: vi.fn(),
        requestFit: vi.fn(),
        toggleCommunities: vi.fn(),
      },
      modalUIStore: { isAnyModalOpen: false },
      notificationStore: { confirm: vi.fn().mockResolvedValue(true) },
      connectionModeStore: {
        isConnecting: false,
        showSelectionConnector: false,
        toggleConnectMode: vi.fn(),
      },
    };
    return {
      controller,
      deps,
      handle: createGraphKeyboardHandler(controller, deps),
    };
  }

  it("uses the current selection and clears it after confirmed deletion", async () => {
    const { controller, deps, handle } = setup();
    controller.selectedId = "b";
    await handle(new KeyboardEvent("keydown", { key: "Delete" }));
    expect(deps.vault.deleteEntity).toHaveBeenCalledWith("b");
    expect(controller.selectedId).toBeNull();
  });

  it("keeps selection when deletion is cancelled", async () => {
    const { controller, deps, handle } = setup();
    deps.notificationStore.confirm.mockResolvedValue(false);
    await handle(new KeyboardEvent("keydown", { key: "Delete" }));
    expect(deps.vault.deleteEntity).not.toHaveBeenCalled();
    expect(controller.selectedId).toBe("a");
  });

  it("blocks shortcuts while a modal is open and tolerates missing keys", async () => {
    const { deps, handle } = setup();
    await handle({} as KeyboardEvent);
    deps.modalUIStore.isAnyModalOpen = true;
    await handle(new KeyboardEvent("keydown", { key: "t" }));
    await handle(new KeyboardEvent("keydown", { key: "Delete" }));
    expect(deps.graph.toggleTimeline).not.toHaveBeenCalled();
    expect(deps.notificationStore.confirm).not.toHaveBeenCalled();
  });

  it("wires timeline, labels, images, fit, communities and connection controls", async () => {
    const { controller, deps, handle } = setup();
    for (const key of ["t", "l", "i", "f", "g", "c"])
      await handle(new KeyboardEvent("keydown", { key }));
    expect(deps.graph.toggleTimeline).toHaveBeenCalledOnce();
    expect(controller.applyCurrentLayout).toHaveBeenCalledWith({
      reason: "Keyboard Shortcut (T)",
      isForced: true,
    });
    expect(deps.graph.toggleLabels).toHaveBeenCalledOnce();
    expect(deps.graph.toggleImages).toHaveBeenCalledOnce();
    expect(deps.graph.requestFit).toHaveBeenCalledOnce();
    expect(deps.graph.toggleCommunities).toHaveBeenCalledOnce();
    expect(deps.connectionModeStore.toggleConnectMode).toHaveBeenCalledOnce();
    controller.selectedCount = 2;
    await handle(new KeyboardEvent("keydown", { key: "c" }));
    expect(deps.connectionModeStore.showSelectionConnector).toBe(true);
    deps.vault.isGuest = true;
    await handle(new KeyboardEvent("keydown", { key: "c" }));
    expect(deps.connectionModeStore.showSelectionConnector).toBe(true);
  });
});

describe("handleGraphDeleteShortcut", () => {
  let confirm: ReturnType<typeof vi.fn>;
  let deleteEntity: ReturnType<typeof vi.fn>;
  let clearSelectedId: ReturnType<typeof vi.fn>;
  let cy: any;

  beforeEach(() => {
    confirm = vi.fn().mockResolvedValue(true);
    deleteEntity = vi.fn().mockResolvedValue(undefined);
    clearSelectedId = vi.fn();
    cy = {
      $: vi.fn(),
      elements: vi.fn().mockReturnValue({
        unselect: vi.fn(),
      }),
    };
  });

  it("deletes all selected nodes on Delete", async () => {
    const unselect = vi.fn();
    cy.$.mockReturnValue([{ id: () => "node-1" }, { id: () => "node-2" }]);
    cy.elements.mockReturnValue({ unselect });

    const event = new KeyboardEvent("keydown", { key: "Delete" });
    const handled = await handleGraphDeleteShortcut(event, {
      cy,
      selectedId: null,
      isGuest: false,
      confirm: confirm as any,
      deleteEntity: deleteEntity as any,
      clearSelectedId: clearSelectedId as any,
    });

    expect(handled).toBe(true);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Confirm Delete",
        confirmLabel: "Delete",
        isDangerous: true,
      }),
    );
    expect(deleteEntity).toHaveBeenNthCalledWith(1, "node-1");
    expect(deleteEntity).toHaveBeenNthCalledWith(2, "node-2");
    expect(clearSelectedId).toHaveBeenCalled();
    expect(unselect).toHaveBeenCalled();
  });

  it("falls back to the selectedId when no Cytoscape selection exists", async () => {
    cy.$.mockReturnValue([]);

    const event = new KeyboardEvent("keydown", { key: "Backspace" });
    const handled = await handleGraphDeleteShortcut(event, {
      cy,
      selectedId: "node-3",
      isGuest: false,
      confirm: confirm as any,
      deleteEntity: deleteEntity as any,
      clearSelectedId: clearSelectedId as any,
    });

    expect(handled).toBe(true);
    expect(deleteEntity).toHaveBeenCalledWith("node-3");
  });

  it("ignores delete shortcuts in guest mode", async () => {
    const event = new KeyboardEvent("keydown", { key: "Delete" });
    const handled = await handleGraphDeleteShortcut(event, {
      cy,
      selectedId: "node-3",
      isGuest: true,
      confirm: confirm as any,
      deleteEntity: deleteEntity as any,
      clearSelectedId: clearSelectedId as any,
    });

    expect(handled).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(deleteEntity).not.toHaveBeenCalled();
  });

  it("ignores delete shortcuts when a select is focused", async () => {
    const select = document.createElement("select");
    document.body.appendChild(select);
    select.focus();

    const event = new KeyboardEvent("keydown", { key: "Delete" });
    const handled = await handleGraphDeleteShortcut(event, {
      cy,
      selectedId: "node-3",
      isGuest: false,
      confirm: confirm as any,
      deleteEntity: deleteEntity as any,
      clearSelectedId: clearSelectedId as any,
    });

    expect(handled).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(deleteEntity).not.toHaveBeenCalled();

    select.remove();
  });

  it("safely handles event with undefined key without throwing", async () => {
    const event = new KeyboardEvent("keydown");
    Object.defineProperty(event, "key", { value: undefined });

    const handled = await handleGraphDeleteShortcut(event, {
      cy,
      selectedId: "node-3",
      isGuest: false,
      confirm: confirm as any,
      deleteEntity: deleteEntity as any,
      clearSelectedId: clearSelectedId as any,
    });

    expect(handled).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(deleteEntity).not.toHaveBeenCalled();
  });
});

describe("handleGraphActionShortcut", () => {
  const createDeps = (overrides = {}) => ({
    isGuest: false,
    selectedCount: 0,
    isConnecting: false,
    toggleTimeline: vi.fn(),
    applyTimelineLayout: vi.fn(),
    toggleConnectMode: vi.fn(),
    toggleSelectionConnector: vi.fn(),
    toggleLabels: vi.fn(),
    toggleImages: vi.fn(),
    requestFit: vi.fn(),
    toggleCommunities: vi.fn(),
    ...overrides,
  });

  it("safely handles event with undefined key without throwing", () => {
    const event = new KeyboardEvent("keydown");
    Object.defineProperty(event, "key", { value: undefined });

    const deps = createDeps();
    expect(() => handleGraphActionShortcut(event, deps)).not.toThrow();
    expect(handleGraphActionShortcut(event, deps)).toBe(false);
    expect(deps.toggleTimeline).not.toHaveBeenCalled();
  });

  it("handles timeline toggle on 't' key", () => {
    const event = new KeyboardEvent("keydown", { key: "t" });
    const deps = createDeps();

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(true);
    expect(deps.toggleTimeline).toHaveBeenCalledTimes(1);
    expect(deps.applyTimelineLayout).toHaveBeenCalledTimes(1);
  });

  it("handles connect mode toggle on 'c' key", () => {
    const event = new KeyboardEvent("keydown", { key: "c" });
    const deps = createDeps({ selectedCount: 1 });

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(true);
    expect(deps.toggleConnectMode).toHaveBeenCalledTimes(1);
    expect(deps.toggleSelectionConnector).not.toHaveBeenCalled();
  });

  it("handles selection connector on 'c' key when two nodes selected", () => {
    const event = new KeyboardEvent("keydown", { key: "c" });
    const deps = createDeps({ selectedCount: 2 });

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(true);
    expect(deps.toggleSelectionConnector).toHaveBeenCalledTimes(1);
    expect(deps.toggleConnectMode).not.toHaveBeenCalled();
  });

  it("does not toggle connect mode on 'c' in guest mode", () => {
    const event = new KeyboardEvent("keydown", { key: "c" });
    const deps = createDeps({ isGuest: true });

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(true);
    expect(deps.toggleConnectMode).not.toHaveBeenCalled();
    expect(deps.toggleSelectionConnector).not.toHaveBeenCalled();
  });

  it("handles label toggle on 'l' key", () => {
    const event = new KeyboardEvent("keydown", { key: "l" });
    const deps = createDeps();

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(true);
    expect(deps.toggleLabels).toHaveBeenCalledTimes(1);
  });

  it("handles image toggle on 'i' key", () => {
    const event = new KeyboardEvent("keydown", { key: "i" });
    const deps = createDeps();

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(true);
    expect(deps.toggleImages).toHaveBeenCalledTimes(1);
  });

  it("handles fit to screen on 'f' key and ignores it with modifier keys", () => {
    const deps = createDeps();

    expect(
      handleGraphActionShortcut(
        new KeyboardEvent("keydown", { key: "f" }),
        deps,
      ),
    ).toBe(true);
    expect(deps.requestFit).toHaveBeenCalledTimes(1);

    expect(
      handleGraphActionShortcut(
        new KeyboardEvent("keydown", { key: "f", ctrlKey: true }),
        deps,
      ),
    ).toBe(false);
    expect(deps.requestFit).toHaveBeenCalledTimes(1);
  });

  it("handles community mode cycle on 'g' key and ignores it in editable targets", () => {
    const deps = createDeps();

    expect(
      handleGraphActionShortcut(
        new KeyboardEvent("keydown", { key: "g" }),
        deps,
      ),
    ).toBe(true);
    expect(deps.toggleCommunities).toHaveBeenCalledTimes(1);

    const editable = document.createElement("div");
    editable.contentEditable = "true";
    editable.tabIndex = 0;
    document.body.appendChild(editable);
    editable.focus();

    expect(
      handleGraphActionShortcut(
        new KeyboardEvent("keydown", { key: "g" }),
        deps,
      ),
    ).toBe(false);
    expect(deps.toggleCommunities).toHaveBeenCalledTimes(1);

    editable.remove();
  });

  it("handles Escape to cancel connect mode when isConnecting is true", () => {
    const event = new KeyboardEvent("keydown", { key: "Escape" });
    const deps = createDeps({ isConnecting: true });

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(true);
    expect(deps.toggleConnectMode).toHaveBeenCalledTimes(1);
  });

  it("ignores Escape when isConnecting is false", () => {
    const event = new KeyboardEvent("keydown", { key: "Escape" });
    const deps = createDeps({ isConnecting: false });

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(false);
    expect(deps.toggleConnectMode).not.toHaveBeenCalled();
  });

  it("ignores shortcuts when typing inside an input element", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    const event = new KeyboardEvent("keydown", { key: "t" });
    const deps = createDeps();

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(false);
    expect(deps.toggleTimeline).not.toHaveBeenCalled();

    input.remove();
  });

  it("ignores shortcuts when active element is inside a dialog or tabpanel", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const button = document.createElement("button");
    dialog.appendChild(button);
    document.body.appendChild(dialog);
    button.focus();

    const event = new KeyboardEvent("keydown", { key: "t" });
    const deps = createDeps();

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(false);
    expect(deps.toggleTimeline).not.toHaveBeenCalled();

    dialog.remove();
  });

  it("ignores shortcuts with modifier keys (ctrl, meta, alt)", () => {
    const event = new KeyboardEvent("keydown", { key: "t", ctrlKey: true });
    const deps = createDeps();

    const handled = handleGraphActionShortcut(event, deps);

    expect(handled).toBe(false);
    expect(deps.toggleTimeline).not.toHaveBeenCalled();
  });
});
