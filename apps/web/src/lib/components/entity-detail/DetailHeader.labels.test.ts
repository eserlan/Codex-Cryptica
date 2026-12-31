/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DetailHeader from "./DetailHeader.svelte";
import { explorerUIStore } from "#lib/stores/ui/explorer-ui.svelte.js";

const mockPage = vi.hoisted(() => ({
  url: { pathname: "/" },
}));

const mockLayout = vi.hoisted(() => ({
  leftSidebarOpen: false,
  activeSidebarTool: "explorer",
  isEntityExplorerWorkspace: false,
  findInGraph: vi.fn(),
}));

vi.mock("$app/state", () => ({
  page: mockPage,
}));

vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: mockLayout,
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isGuest: false,
    defaultVisibility: "visible",
    entities: {},
    removeLabel: vi.fn(),
    addLabel: vi.fn(),
  },
}));

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    activeTheme: { id: "default" },
    jargon: { entity: "Entity" },
  },
}));

vi.mock("#lib/stores/guest-vault.svelte.js", () => ({
  guestVault: { publishId: null },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openSilhouettePicker: vi.fn(),
    openPortraitPicker: vi.fn(),
    openParentPicker: vi.fn(),
  },
}));

vi.mock("#lib/stores/canvas-registry.svelte.js", () => ({
  canvasRegistry: { findCanvasForEntity: () => undefined },
}));

vi.mock("#lib/cloud-bridge/p2p/host-service.svelte.js", () => ({
  p2pHost: { isHosting: false },
}));

vi.mock("#lib/components/labels/LabelInput.svelte", () => ({
  default: vi.fn(),
}));

vi.mock("#lib/components/labels/EntityLabelSuggestions.svelte", () => ({
  default: vi.fn(),
}));

vi.mock("#lib/components/guided/StructuralSuggestionBanner.svelte", () => ({
  default: vi.fn(),
}));

vi.mock("#lib/components/ui/SaveStatusIndicator.svelte", () => ({
  default: vi.fn(),
}));

vi.mock("#lib/components/modals/MonsterLabsSendingModal.svelte", () => ({
  default: vi.fn(),
}));

vi.mock("./DetailThumbnail.svelte", () => ({ default: vi.fn() }));
vi.mock("./DetailGenerateArt.svelte", () => ({ default: vi.fn() }));
vi.mock("./EntityActionBar.svelte", () => ({ default: vi.fn() }));

const entity = {
  id: "npc-1",
  title: "Bramwell",
  type: "character",
  labels: ["merchant", "guild"],
  content: "",
  aliases: [],
  connections: [],
} as any;

describe("DetailHeader clickable labels", () => {
  beforeEach(() => {
    explorerUIStore.clearLabelFilters();
    mockPage.url.pathname = "/";
    mockLayout.leftSidebarOpen = false;
    mockLayout.activeSidebarTool = "explorer";
    mockLayout.isEntityExplorerWorkspace = false;
  });

  it("renders interactive label buttons on / and toggles explorerUIStore.labelFilters", async () => {
    render(DetailHeader, {
      props: {
        entity,
        isEditing: false,
        editTitle: entity.title,
        editAliases: [],
        onClose: vi.fn(),
      },
    });

    const buttons = screen.getAllByTestId("label-badge-filter");
    expect(buttons.length).toBe(2);
    expect(buttons[0].getAttribute("aria-pressed")).toBe("false");

    await fireEvent.click(buttons[0]);
    expect([...explorerUIStore.labelFilters]).toEqual(["merchant"]);
    expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
    expect(buttons[0].getAttribute("aria-label")).toBe(
      "Clear filter for label #merchant",
    );

    await fireEvent.click(buttons[0]);
    expect(explorerUIStore.labelFilters.size).toBe(0);
  });

  it("renders interactive label buttons on /table and updates explorerUIStore.labelFilters", async () => {
    mockPage.url.pathname = "/table";
    mockLayout.leftSidebarOpen = false;

    render(DetailHeader, {
      props: {
        entity,
        isEditing: false,
        editTitle: entity.title,
        editAliases: [],
        onClose: vi.fn(),
      },
    });

    const buttons = screen.getAllByTestId("label-badge-filter");
    expect(buttons.length).toBe(2);
    await fireEvent.click(buttons[0]);
    expect([...explorerUIStore.labelFilters]).toEqual(["merchant"]);
  });

  it("keeps label chips read-only on /timeline", () => {
    mockPage.url.pathname = "/timeline";
    mockLayout.leftSidebarOpen = true;

    render(DetailHeader, {
      props: {
        entity,
        isEditing: false,
        editTitle: entity.title,
        editAliases: [],
        onClose: vi.fn(),
      },
    });

    expect(screen.queryByTestId("label-badge-filter")).toBeNull();
    expect(screen.getByText("merchant").tagName).toBe("SPAN");
  });

  it("keeps label chips read-only on /map when Explorer sidebar is closed", () => {
    mockPage.url.pathname = "/map";
    mockLayout.leftSidebarOpen = false;

    render(DetailHeader, {
      props: {
        entity,
        isEditing: false,
        editTitle: entity.title,
        editAliases: [],
        onClose: vi.fn(),
      },
    });

    expect(screen.queryByTestId("label-badge-filter")).toBeNull();
  });
});
