/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRawSnippet } from "svelte";

const { openZenMode } = vi.hoisted(() => ({
  openZenMode: vi.fn(),
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    showCanvasSelector: false,
    openZenMode,
    openIntentCreateMenu: vi.fn(),
  },
}));

vi.mock("#lib/stores/canvas-registry.svelte.js", () => ({
  canvasRegistry: {
    status: "idle",
  },
}));

vi.mock("#lib/components/labels/CategoryFilter.svelte", () => ({
  default: function CategoryFilterMock() {
    return {};
  },
}));

import CanvasHUD from "./CanvasHUD.svelte";

describe("CanvasHUD", () => {
  beforeEach(() => {
    openZenMode.mockClear();
  });

  it("opens the delve's source Location from the canvas header", async () => {
    render(CanvasHUD, {
      props: {
        canvasName: "The Hollowed Citadel",
        sourceEntityId: "location-bruneth",
        sourceEntityTitle: "The Hollowed Citadel of Bruneth",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
      },
    });

    const link = screen.getByRole("button", {
      name: "Open Location: The Hollowed Citadel of Bruneth",
    });
    await fireEvent.click(link);

    expect(openZenMode).toHaveBeenCalledWith("location-bruneth");
  });

  it("does not show a source Location link on an unlinked canvas", () => {
    render(CanvasHUD, {
      props: {
        canvasName: "Loose Notes",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
      },
    });

    expect(screen.queryByRole("button", { name: /Open Location/ })).toBeNull();
  });

  it("forwards selected files through the accessible upload control", async () => {
    const onUploadFiles = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "Loose Notes",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        onUploadFiles,
      },
    });

    const input = screen.getByLabelText("Choose files to upload to canvas");
    const file = new File(["map"], "map.pdf", { type: "application/pdf" });
    Object.defineProperty(input, "files", { value: [file] });

    await fireEvent.change(input);

    expect(onUploadFiles).toHaveBeenCalledWith([file]);
    expect((input as HTMLInputElement).value).toBe("");
  });

  it("opens the native picker from the mobile upload action", async () => {
    render(CanvasHUD, {
      props: {
        canvasName: "Loose Notes",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        onUploadFiles: vi.fn(),
      },
    });

    const input = screen.getByLabelText("Choose files to upload to canvas");
    const openPicker = vi.spyOn(input, "click");

    await fireEvent.click(screen.getByTestId("canvas-fab-upload"));

    expect(openPicker).toHaveBeenCalledOnce();
  });

  it("does not show the mobile upload action when uploading is unavailable", () => {
    render(CanvasHUD, {
      props: {
        canvasName: "Guest Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
      },
    });

    expect(screen.queryByTestId("canvas-fab-upload")).toBeNull();
  });

  it("finalizes a linked delve dossier", async () => {
    const onFinalizeDossier = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "The Hollowed Citadel",
        sourceEntityId: "location-bruneth",
        sourceEntityTitle: "The Hollowed Citadel of Bruneth",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        onFinalizeDossier,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Finalize Dossier" }),
    );
    expect(onFinalizeDossier).toHaveBeenCalledOnce();
  });

  it("opens and updates an existing dossier without creating another action", async () => {
    const onFinalizeDossier = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "The Hollowed Citadel",
        sourceEntityId: "location-bruneth",
        dossierEntityId: "dossier-bruneth",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        onFinalizeDossier,
      },
    });

    await fireEvent.click(screen.getByRole("button", { name: "Open Dossier" }));
    expect(openZenMode).toHaveBeenCalledWith("dossier-bruneth");

    await fireEvent.click(
      screen.getByRole("button", { name: "Update delve dossier" }),
    );
    expect(onFinalizeDossier).toHaveBeenCalledOnce();
  });

  it("exposes a drawing toggle and color picker", async () => {
    const onToggleDrawing = vi.fn();
    const onDrawingColorChange = vi.fn();

    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        onToggleDrawing,
        onDrawingColorChange,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Draw on canvas" }),
    );
    expect(onToggleDrawing).toHaveBeenCalledOnce();

    const colorInput = screen.getByLabelText("Drawing color");
    await fireEvent.input(colorInput, { target: { value: "#00ff00" } });
    expect(onDrawingColorChange).toHaveBeenCalledWith("#00ff00");
  });

  it("communicates active mode and keeps the color input keyboard reachable", () => {
    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        isDrawingMode: true,
        drawingColor: "#123456",
        onToggleDrawing: vi.fn(),
        onDrawingColorChange: vi.fn(),
      },
    });

    expect(
      screen
        .getByRole("button", { name: "Exit drawing mode" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      (screen.getByLabelText("Drawing color") as HTMLInputElement).value,
    ).toBe("#123456");
  });

  it("exposes an exclusive eraser control with active-state semantics", async () => {
    const onToggleErasing = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        onToggleDrawing: vi.fn(),
        onToggleErasing,
        isErasingMode: true,
      },
    });

    const eraser = screen.getByRole("button", { name: "Exit eraser mode" });
    expect(eraser.getAttribute("aria-pressed")).toBe("true");
    await fireEvent.click(eraser);
    expect(onToggleErasing).toHaveBeenCalledOnce();
  });

  it("toggles the minimap and reflects its visibility", async () => {
    const onToggleMinimap = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        showMinimap: true,
        onToggleMinimap,
      },
    });

    const button = screen.getByRole("button", { name: "Hide minimap" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    await fireEvent.click(button);
    expect(onToggleMinimap).toHaveBeenCalledOnce();
  });

  it("does not show the minimap toggle when unavailable", () => {
    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
      },
    });

    expect(screen.queryByRole("button", { name: /minimap/i })).toBeNull();
  });

  it("adds a text note to the canvas", async () => {
    const onAddTextNode = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        onAddTextNode,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Add a text note to canvas" }),
    );
    expect(onAddTextNode).toHaveBeenCalledOnce();
  });

  it("opens a stroke width picker on right-click and reports the chosen width", async () => {
    const onDrawingWidthChange = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        onToggleDrawing: vi.fn(),
        drawingWidth: 4,
        onDrawingWidthChange,
      },
    });

    const drawButton = screen.getByRole("button", { name: "Draw on canvas" });
    expect(screen.queryByRole("menu", { name: "Stroke width" })).toBeNull();

    await fireEvent.contextMenu(drawButton);
    const menu = screen.getByRole("menu", { name: "Stroke width" });
    expect(menu).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("menuitemradio", { name: "8px stroke" }),
    );
    expect(onDrawingWidthChange).toHaveBeenCalledWith(8);
  });

  it("renders image-only toggle button and fires onToggleAllImageOnly", async () => {
    const onToggleAllImageOnly = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        isAllImageOnly: false,
        onToggleAllImageOnly,
      },
    });

    const btn = screen.getByRole("button", {
      name: "Switch all cards to image only view",
    });
    expect(btn).toBeTruthy();
    await fireEvent.click(btn);
    expect(onToggleAllImageOnly).toHaveBeenCalledOnce();
  });

  it("renders image labels toggle button and fires onToggleShowImageLabels", async () => {
    const onToggleShowImageLabels = vi.fn();
    render(CanvasHUD, {
      props: {
        canvasName: "Test Canvas",
        activeCategories: new Set<string>(),
        onToggleCategory: vi.fn(),
        onClearCategories: vi.fn(),
        showImageLabels: false,
        onToggleShowImageLabels,
      },
    });

    const btn = screen.getByRole("button", {
      name: "Show info text on all image cards",
    });
    expect(btn).toBeTruthy();
    await fireEvent.click(btn);
    expect(onToggleShowImageLabels).toHaveBeenCalledOnce();
  });
});

const hudBase = {
  canvasName: "Party",
  activeCategories: new Set<string>(),
  onToggleCategory: vi.fn(),
  onClearCategories: vi.fn(),
};

describe("CanvasHUD generate report button", () => {
  it("shows the button and calls the handler", async () => {
    const onGenerateReport = vi.fn();
    render(CanvasHUD, { props: { ...hudBase, onGenerateReport } });
    await fireEvent.click(screen.getByTestId("canvas-generate-report"));
    expect(onGenerateReport).toHaveBeenCalledTimes(1);
  });

  it("hides the button when no handler is provided", () => {
    render(CanvasHUD, { props: { ...hudBase } });
    expect(screen.queryByTestId("canvas-generate-report")).toBeNull();
  });

  it("renders Adventure Canvas module actions and fires callbacks", async () => {
    const onExportAdventureJson = vi.fn();
    const onSaveAndPlayAdventureModule = vi.fn();
    render(CanvasHUD, {
      props: {
        ...hudBase,
        onExportAdventureJson,
        onSaveAndPlayAdventureModule,
      },
    });

    await fireEvent.click(screen.getByTestId("canvas-export-adventure-v1"));
    await fireEvent.click(screen.getByTestId("canvas-save-play-adventure-v1"));
    expect(onExportAdventureJson).toHaveBeenCalledTimes(1);
    expect(onSaveAndPlayAdventureModule).toHaveBeenCalledTimes(1);
  });

  it("exposes accessible disclosure, high-contrast border, and roving arrow/Home/End menu navigation", async () => {
    const onAddAdventureNode = vi.fn();
    render(CanvasHUD, {
      props: {
        ...hudBase,
        onAddAdventureNode,
      },
    });

    const trigger = screen.getByRole("button", { name: "Add Element" });
    const controlsId = trigger.getAttribute("aria-controls");
    expect(controlsId).toBeTruthy();
    expect(trigger.className).toContain("border-theme-text/75");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");

    await fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Adventure element types" });
    expect(menu.getAttribute("id")).toBe(controlsId);

    const items = screen.getAllByRole("menuitem");
    expect(document.activeElement).toBe(items[0]);
    expect(items[0]!.getAttribute("tabindex")).toBe("0");
    expect(items[1]!.getAttribute("tabindex")).toBe("-1");

    await fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    await fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(items[items.length - 1]);
    await fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(items[0]);
    await fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[items.length - 1]);

    await fireEvent.click(screen.getByRole("menuitem", { name: "Location" }));
    expect(onAddAdventureNode).toHaveBeenCalledWith("location");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);

    await fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const reopenedItems = screen.getAllByRole("menuitem");
    expect(document.activeElement).toBe(reopenedItems[0]);
    expect(reopenedItems[0]!.className).toContain(
      "focus-visible:outline-theme-text",
    );
    await fireEvent.keyDown(
      screen.getByRole("menu", { name: "Adventure element types" }),
      { key: "Escape" },
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(
      screen.queryByRole("menu", { name: "Adventure element types" }),
    ).toBeNull();
  });

  it("renders the optional extra HUD content only when provided", () => {
    const baseProps = {
      canvasName: "Adventure",
      activeCategories: new Set<string>(),
      onToggleCategory: vi.fn(),
      onClearCategories: vi.fn(),
    };
    const { unmount } = render(CanvasHUD, { props: baseProps });
    expect(screen.queryByTestId("extra-hud")).toBeNull();
    unmount();

    render(CanvasHUD, {
      props: {
        ...baseProps,
        extraHudContent: createRawSnippet(() => ({
          render: () => `<div data-testid="extra-hud">Escalation 1/3</div>`,
        })),
      },
    });
    expect(screen.getByTestId("extra-hud").textContent).toBe("Escalation 1/3");
  });
});
