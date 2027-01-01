/** @vitest-environment jsdom */

import { render, screen, waitFor, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ContextMenu from "./ContextMenu.svelte";
import { vault } from "#lib/stores/vault.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { deriveEntityTypeTone, parseColor, FANTASY_DARK } from "schema";

// Pinned rather than read from the real store: the derived tone has to be
// deterministic, and the singleton theme store resolves against app appearance
// and localStorage.
vi.mock("#lib/stores/theme.svelte.js", async () => {
  const { FANTASY_DARK: theme } = await import("schema");
  return { themeStore: { activeTheme: theme } };
});

vi.mock("#lib/stores/graph.svelte.js", () => ({
  graph: {
    setCentralNode: vi.fn(),
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isGuest: false,
    entities: {},
    bulkAddLabel: vi.fn(),
    resolveImageUrl: vi.fn(),
  },
}));

vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: {
    drawEntity: vi.fn(),
  },
}));

vi.mock("#lib/services/RevisionService.svelte.js", () => ({
  revisionService: {
    revise: vi.fn(),
  },
}));

vi.mock("#lib/stores/canvas-registry.svelte.js", () => ({
  canvasRegistry: {
    addEntities: vi.fn(),
    createCanvas: vi.fn(),
    canvases: {},
  },
}));

vi.mock("#lib/stores/categories.svelte.js", () => ({
  categories: {
    list: [
      {
        id: "location",
        label: "Location",
        icon: "lucide:map-pin",
        color: "#4ade80",
      },
    ],
  },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openMergeDialog: vi.fn(),
    openBulkLabelDialog: vi.fn(),
    openCanvasSelection: vi.fn(),
    openLightbox: vi.fn(),
    openZenMode: vi.fn(),
    openRevisionDialog: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/connection-mode.svelte.js", () => ({
  connectionModeStore: {
    startSelectionConnection: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    notify: vi.fn(),
    confirm: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: {
    aiDisabled: false,
  },
}));

describe("ContextMenu", () => {
  let cxttapHandler: ((event: any) => void) | undefined;
  let edgeCxttapHandler: ((event: any) => void) | undefined;

  const createCy = () => ({
    on: vi.fn(
      (
        event: string,
        selectorOrHandler: string | (() => void),
        handler?: () => void,
      ) => {
        if (event === "cxttap taphold" && selectorOrHandler === "node") {
          cxttapHandler = handler as (event: any) => void;
        } else if (event === "cxttap taphold" && selectorOrHandler === "edge") {
          edgeCxttapHandler = handler as (event: any) => void;
        }
      },
    ),
    off: vi.fn(),
    $: vi.fn().mockReturnValue({
      map: vi.fn().mockReturnValue(["node-1"]),
    }),
  });

  const openNodeMenu = async () => {
    cxttapHandler?.({
      target: {
        id: () => "node-1",
        selected: () => false,
      },
      renderedPosition: { x: 10, y: 20 },
    });

    await waitFor(() =>
      expect(screen.getByRole("menu", { name: "Node actions" })).toBeTruthy(),
    );
  };

  const openEdgeMenu = async () => {
    edgeCxttapHandler?.({
      target: {
        data: () => ({
          source: "node-a",
          target: "node-b",
          connectionType: "ally",
          label: "Sworn",
        }),
      },
      renderedPosition: { x: 10, y: 20 },
    });

    await waitFor(() =>
      expect(
        screen.getByRole("menu", { name: "Connection actions" }),
      ).toBeTruthy(),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    cxttapHandler = undefined;
    edgeCxttapHandler = undefined;
    (vault as any).isGuest = false;
    (vault as any).entities = {};
    (vault as any).removeConnection = vi.fn().mockResolvedValue(true);
    (vault as any).setConnectionHidden = vi.fn().mockResolvedValue(true);
  });

  it("shows Mark Important for editable graph sessions", async () => {
    render(ContextMenu, { cy: createCy() as any });

    await openNodeMenu();

    expect(
      screen.getByRole("menuitem", { name: "Mark Important" }),
    ).toBeTruthy();
  });

  it("shows Open in Zen Mode for a single node", async () => {
    render(ContextMenu, { cy: createCy() as any });

    await openNodeMenu();

    await fireEvent.click(
      screen.getByRole("menuitem", { name: "Open in Zen Mode" }),
    );

    expect(modalUIStore.openZenMode).toHaveBeenCalledWith("node-1");
    await waitFor(() =>
      expect(screen.queryByRole("menu", { name: "Node actions" })).toBeNull(),
    );
  });

  it.each([
    [undefined, 1],
    [false, 0],
  ])(
    "offers Set as Central Node only on the main graph (mainGraph: %s)",
    async (mainGraph, count) => {
      render(ContextMenu, { cy: createCy() as any, mainGraph });

      await openNodeMenu();

      expect(
        screen.queryAllByRole("menuitem", { name: "Set as Central Node" }),
      ).toHaveLength(count);
      expect(
        screen.getByRole("menuitem", { name: "Open in Zen Mode" }),
      ).toBeTruthy();
    },
  );

  it("hides Mark Important for guest graph sessions", async () => {
    (vault as any).isGuest = true;
    render(ContextMenu, { cy: createCy() as any });

    await openNodeMenu();

    expect(
      screen.queryByRole("menuitem", { name: "Mark Important" }),
    ).toBeNull();
  });

  it("shows Delete Connection when right-clicking an edge in editable sessions", async () => {
    render(ContextMenu, { cy: createCy() as any });

    await openEdgeMenu();

    expect(
      screen.getByRole("menuitem", { name: "Delete Connection" }),
    ).toBeTruthy();
  });

  it("deletes edge connection instantly when Delete Connection is clicked", async () => {
    render(ContextMenu, { cy: createCy() as any });

    await openEdgeMenu();

    const deleteBtn = screen.getByRole("menuitem", {
      name: "Delete Connection",
    });
    await fireEvent.click(deleteBtn);

    expect(vault.removeConnection).toHaveBeenCalledWith(
      "node-a",
      "node-b",
      "ally",
      "Sworn",
    );
  });

  it("hides the edge's connection without deleting it when Hide Connection is clicked", async () => {
    render(ContextMenu, { cy: createCy() as any });

    await openEdgeMenu();

    await fireEvent.click(
      screen.getByRole("menuitem", { name: "Hide Connection" }),
    );

    expect(vault.setConnectionHidden).toHaveBeenCalledWith(
      "node-a",
      "node-b",
      "ally",
      true,
    );
    expect(vault.removeConnection).not.toHaveBeenCalled();
  });

  it("offers no Hide Connection to guests", async () => {
    (vault as any).isGuest = true;
    render(ContextMenu, { cy: createCy() as any });

    await openEdgeMenu();

    expect(
      screen.queryByRole("menuitem", { name: "Hide Connection" }),
    ).toBeNull();
  });

  it("hides Delete Connection when right-clicking an edge in guest sessions", async () => {
    (vault as any).isGuest = true;
    render(ContextMenu, { cy: createCy() as any });

    await openEdgeMenu();

    expect(
      screen.queryByRole("menuitem", { name: "Delete Connection" }),
    ).toBeNull();
  });

  it("previews the theme-derived tone in the category picker (issue #2680)", async () => {
    render(ContextMenu, { cy: createCy() as any });

    await openNodeMenu();
    await fireEvent.click(
      screen.getByRole("menuitem", { name: "Change Category" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("menu", { name: "Select category" }),
      ).toBeTruthy(),
    );

    const swatch = screen
      .getByRole("menu", { name: "Select category" })
      .querySelector("div[style]");
    const tone = deriveEntityTypeTone("#4ade80", FANTASY_DARK.tokens).accent;
    const { r, g, b } = parseColor(tone)!;

    // The swatch previews the colour the node will take, so it tracks the
    // theme rather than showing the raw neon category colour.
    expect(swatch?.getAttribute("style")).toContain(`rgb(${r}, ${g}, ${b})`);
  });
});
