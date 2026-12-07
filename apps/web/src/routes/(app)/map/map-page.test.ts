/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const controllerState = vi.hoisted(() => ({
  activeMap: { id: "map-1" },
  showInitiativePanel: false,
  hasSelectedToken: false,
  vttEntityCount: 2,
  chatSidebarOffset: "20rem",
  showUpload: false,
  showVttShare: true,
  mapName: "",
  files: null,
  isDragging: false,
  openShareModal: vi.fn(),
  handleEntityDragStart: vi.fn(),
  handleEntityDragEnd: vi.fn(),
  onDragOver: vi.fn(),
  onDragLeave: vi.fn(),
  onDrop: vi.fn(),
  handleUpload: vi.fn(),
  cancelUpload: vi.fn(),
  syncActiveVault: vi.fn(),
  setVttChatSidebarCollapsed: vi.fn(),
}));

const gridSettingsMock = vi.hoisted(() => vi.fn(() => ({})));

vi.mock("#lib/stores/map/map-page-controller.svelte.js", () => ({
  MapPageController: class MapPageControllerMock {
    activeMap = controllerState.activeMap;
    showInitiativePanel = controllerState.showInitiativePanel;
    hasSelectedToken = controllerState.hasSelectedToken;
    vttEntityCount = controllerState.vttEntityCount;
    chatSidebarOffset = controllerState.chatSidebarOffset;
    showUpload = controllerState.showUpload;
    showVttShare = controllerState.showVttShare;
    mapName = controllerState.mapName;
    files = controllerState.files;
    isDragging = controllerState.isDragging;
    openShareModal = controllerState.openShareModal;
    handleEntityDragStart = controllerState.handleEntityDragStart;
    handleEntityDragEnd = controllerState.handleEntityDragEnd;
    onDragOver = controllerState.onDragOver;
    onDragLeave = controllerState.onDragLeave;
    onDrop = controllerState.onDrop;
    handleUpload = controllerState.handleUpload;
    cancelUpload = controllerState.cancelUpload;
    syncActiveVault = controllerState.syncActiveVault;
    setVttChatSidebarCollapsed = controllerState.setVttChatSidebarCollapsed;
  },
}));

vi.mock("#lib/components/map/MapHUD.svelte", () => ({
  default: function MapHUDMock() {
    return {};
  },
}));

vi.mock("#lib/components/map/MapUploadOverlay.svelte", () => ({
  default: function MapUploadOverlayMock() {
    return {};
  },
}));

vi.mock("#lib/components/map/MapView.svelte", () => ({
  default: function MapViewMock() {
    return {};
  },
}));

vi.mock("#lib/components/map/MapVTTControlsHUD.svelte", () => ({
  default: function MapVTTControlsHUDMock() {
    return {};
  },
}));

vi.mock("#lib/components/map/VTTGridColorMenu.svelte", () => ({
  default: function VTTGridColorMenuMock() {
    return {};
  },
}));

vi.mock("#lib/components/map/VTTGridSettings.svelte", () => ({
  default: gridSettingsMock,
}));

vi.mock("#lib/components/vtt/TokenAddDialog.svelte", () => ({
  default: function TokenAddDialogMock() {
    return {};
  },
}));

vi.mock("#lib/components/vtt/MapVTTSidebar.svelte", () => ({
  default: function MapVTTSidebarMock() {
    return {};
  },
}));

vi.mock("#lib/components/EntityDetailPanel.svelte", async () => ({
  default: (await import("#lib/components/modals/__tests__/ModalStub.svelte"))
    .default,
}));

vi.mock("#lib/components/ShareModal.svelte", async () => ({
  default: (await import("#lib/components/modals/__tests__/ModalStub.svelte"))
    .default,
}));

const mapStoreMock = vi.hoisted(() => ({
  activeMap: { id: "map-1" } as { id: string } | null,
}));

vi.mock("#lib/stores/map.svelte.js", () => ({
  mapStore: mapStoreMock,
}));

const mapSessionMock = vi.hoisted(() => ({
  vttEnabled: true,
  showGridSettings: false,
}));

vi.mock("#lib/stores/map-session.svelte.js", () => ({
  mapSession: mapSessionMock,
}));

const vaultMock = vi.hoisted(() => ({
  activeVaultId: "vault-1",
  selectedEntityId: null as string | null,
  entities: {
    "entity-1": { id: "entity-1", title: "Map entity" },
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: vaultMock }));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {},
}));

const sessionModeStoreMock = vi.hoisted(() => ({ isGuestMode: false }));
const guestVaultMock = vi.hoisted(() => ({ publishId: null as string | null }));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: sessionModeStoreMock,
}));

vi.mock("#lib/stores/guest-vault.svelte.js", () => ({
  guestVault: guestVaultMock,
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openZenMode: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: {
    vttChatSidebarCollapsed: false,
  },
}));

import MapPage from "./+page.svelte";

describe("map/+page", () => {
  beforeEach(() => {
    mapStoreMock.activeMap = { id: "map-1" };
    sessionModeStoreMock.isGuestMode = false;
    guestVaultMock.publishId = null;
    mapSessionMock.showGridSettings = false;
    vaultMock.selectedEntityId = null;
    gridSettingsMock.mockClear();
  });

  it("does not mount ShareModal locally even if a controller-local share flag exists", () => {
    render(MapPage);

    expect(screen.queryByTestId("modal-stub")).toBeNull();
  });

  it("mounts grid settings independently of the VTT sidebar", () => {
    mapSessionMock.showGridSettings = true;

    render(MapPage);

    expect(gridSettingsMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        close: expect.any(Function),
      }),
    );
  });

  it("shows a 'no maps published' message for a published-vault reader with no maps", () => {
    mapStoreMock.activeMap = null;
    sessionModeStoreMock.isGuestMode = true;
    guestVaultMock.publishId = "pub-1";

    render(MapPage);

    expect(screen.getByText("No maps published")).not.toBeNull();
    expect(screen.queryByText("Waiting for host")).toBeNull();
  });

  it("shows a 'waiting for host' message for a live VTT guest with no shared map", () => {
    mapStoreMock.activeMap = null;
    sessionModeStoreMock.isGuestMode = true;
    guestVaultMock.publishId = null;

    render(MapPage);

    expect(screen.getByText("Waiting for host")).not.toBeNull();
    expect(screen.queryByText("No maps published")).toBeNull();
  });

  it("opens the linked entity detail panel when a map entity is selected", async () => {
    vaultMock.selectedEntityId = "entity-1";

    render(MapPage);

    await waitFor(() => expect(screen.getByTestId("modal-stub")).toBeTruthy());
  });

  it("renders the Map header and EmptyState upload action when no active map exists", async () => {
    mapStoreMock.activeMap = null;
    controllerState.showUpload = false;

    render(MapPage);

    expect(screen.getByRole("heading", { name: "Map" })).toBeTruthy();
    expect(screen.getByText("No active map")).toBeTruthy();
    const uploadButton = screen.getByTestId("map-upload-cta");
    expect(uploadButton.textContent?.trim()).toBe("Upload world image");

    await fireEvent.click(uploadButton);
    expect(screen.getByRole("heading", { name: "Map" })).toBeTruthy();
  });

  it("omits the Map page header when an active map is displayed so fullscreen VTT mode is unaffected", () => {
    mapStoreMock.activeMap = { id: "map-1" };

    render(MapPage);

    expect(screen.queryByRole("heading", { name: "Map" })).toBeNull();
    expect(screen.queryByTestId("map-upload-cta")).toBeNull();
  });
});
