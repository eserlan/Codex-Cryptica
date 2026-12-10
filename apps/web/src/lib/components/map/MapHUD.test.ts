/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mapStoreMock = vi.hoisted(() => ({
  activeMapId: "map-1",
  activeMap: {
    id: "map-1",
    name: "World",
    isWorldMap: false,
  },
  worldMapSavePending: false,
  canGoBack: false,
  goBack: vi.fn(),
  selectMap: vi.fn(),
  setAsWorldMap: vi.fn(),
}));

const vaultMock = vi.hoisted(() => ({
  maps: {
    "map-1": {
      id: "map-1",
      name: "World",
      isWorldMap: false,
    },
  },
  allMaps: [{ id: "map-1", name: "World", isWorldMap: false }],
  deleteMap: vi.fn(),
}));

const sessionModeStoreMock = vi.hoisted(() => ({
  isGuestMode: false,
  guestUsername: null as string | null,
}));

const guestVaultMock = vi.hoisted(() => ({
  publishId: null as string | null,
}));

vi.mock("#lib/components/vtt/GuestInfoOverlay.svelte", () => ({
  default: function GuestInfoOverlayMock() {
    return {};
  },
}));

vi.mock("#lib/cloud-bridge/p2p/host-service.svelte.js", () => ({
  p2pHost: {
    isHosting: false,
    broadcastActiveMapSync: vi.fn(),
  },
}));

vi.mock("#lib/stores/map.svelte.js", () => ({
  mapStore: mapStoreMock,
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: vaultMock,
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    confirm: vi.fn().mockResolvedValue(false),
  },
}));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: sessionModeStoreMock,
}));

vi.mock("#lib/stores/guest-vault.svelte.js", () => ({
  guestVault: guestVaultMock,
}));

import MapHUD from "./MapHUD.svelte";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { mapControlsUIStore } from "#lib/stores/ui/map-controls-ui.svelte.js";

describe("MapHUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionModeStoreMock.isGuestMode = false;
    sessionModeStoreMock.guestUsername = null;
    guestVaultMock.publishId = null;
    layoutUIStore.isMobile = false;
    mapControlsUIStore.open = false;
    vaultMock.allMaps = [{ id: "map-1", name: "World", isWorldMap: false }];
    mapStoreMock.activeMapId = "map-1";
    mapStoreMock.activeMap = {
      id: "map-1",
      name: "World",
      isWorldMap: false,
    };
    mapStoreMock.worldMapSavePending = false;
  });

  it("renders host map actions and opens upload flow", async () => {
    const onShowUpload = vi.fn();
    render(MapHUD, {
      props: {
        chatSidebarOffset: "20rem",
        onShowUpload,
      },
    });

    expect(screen.getByRole("button", { name: "Add Map" })).not.toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Add Map" }));

    expect(onShowUpload).toHaveBeenCalled();
  });

  describe("back button", () => {
    it("is absent until the user has followed a link to another map", () => {
      mapStoreMock.canGoBack = false;
      render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      expect(screen.queryByTestId("map-back-button")).toBeNull();
    });

    it("is compact (icon only on phones) but still named for assistive tech", async () => {
      mapStoreMock.canGoBack = true;
      render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      const back = screen.getByRole("button", {
        name: "Back to the previous map",
      });
      expect(back.querySelector("span.hidden.sm\\:inline")?.textContent).toBe(
        "BACK",
      );

      await fireEvent.click(back);
      expect(mapStoreMock.goBack).toHaveBeenCalledTimes(1);
      mapStoreMock.canGoBack = false;
    });
  });

  describe("room for the table's corner buttons (#5515)", () => {
    const renderHud = () =>
      render(MapHUD, {
        props: { chatSidebarOffset: "3rem", onShowUpload: vi.fn() },
      });
    const setVtt = async (enabled: boolean) => {
      const { mapSession } = await import("#lib/stores/map-session.svelte.js");
      mapSession.setVttEnabled(enabled);
    };

    it("caps the selector short of the GM's one button in VTT", async () => {
      await setVtt(true);
      renderHud();

      expect(
        screen.getByLabelText("Select Map").parentElement!.className,
      ).toContain("max-sm:max-w-[calc(100vw-11.25rem)]");
      await setVtt(false);
    });

    it("leaves a live player more room, for Search and Leave", async () => {
      await setVtt(true);
      sessionModeStoreMock.isGuestMode = true;
      sessionModeStoreMock.guestUsername = "Rin";
      mapStoreMock.activeMap.name = "The Long Reachable Map Name";
      renderHud();

      const mapName = screen.getByText("The Long Reachable Map Name");
      expect(mapName.getAttribute("title")).toBe("The Long Reachable Map Name");
      expect(mapName.parentElement!.className).toContain(
        "max-sm:max-w-[calc(100vw-14.5rem)]",
      );
      await setVtt(false);
    });

    it("sets no cap outside VTT, where there are no corner buttons", async () => {
      await setVtt(false);
      renderHud();

      expect(
        screen.getByLabelText("Select Map").parentElement!.className,
      ).not.toContain("max-w");
    });
  });

  describe("on phones", () => {
    it("keeps the map switcher but hides the other actions until revealed", () => {
      layoutUIStore.isMobile = true;
      render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      expect(screen.getByLabelText("Select Map")).not.toBeNull();
      expect(screen.queryByRole("button", { name: "Add Map" })).toBeNull();
      expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
    });

    it("shows every action once the controls are revealed", () => {
      layoutUIStore.isMobile = true;
      mapControlsUIStore.open = true;
      render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      expect(screen.getByLabelText("Select Map")).not.toBeNull();
      expect(screen.getByRole("button", { name: "Add Map" })).not.toBeNull();
    });

    it("still shows all actions on larger screens without any toggle", () => {
      layoutUIStore.isMobile = false;
      render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      expect(screen.getByRole("button", { name: "Add Map" })).not.toBeNull();
    });
  });

  it("offers the note button out of play, and leaves it to the VTT toolbar in play", async () => {
    const { mapSession } = await import("#lib/stores/map-session.svelte.js");
    mapSession.setVttEnabled(false);

    const { unmount } = render(MapHUD, {
      props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
    });

    expect(screen.getByRole("button", { name: "Pin Note" })).not.toBeNull();
    unmount();

    mapSession.setVttEnabled(true);
    render(MapHUD, {
      props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
    });

    expect(screen.queryByRole("button", { name: "Pin Note" })).toBeNull();
    mapSession.setVttEnabled(false);
  });

  it("hides the note button from guests", async () => {
    const { mapSession } = await import("#lib/stores/map-session.svelte.js");
    mapSession.setVttEnabled(false);
    sessionModeStoreMock.isGuestMode = true;

    render(MapHUD, {
      props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
    });

    expect(screen.queryByRole("button", { name: "Pin Note" })).toBeNull();
  });

  it("renders only the active map name for a live VTT guest", () => {
    sessionModeStoreMock.isGuestMode = true;
    guestVaultMock.publishId = null;

    render(MapHUD, {
      props: {
        chatSidebarOffset: "20rem",
        onShowUpload: vi.fn(),
      },
    });

    expect(screen.getByText("World")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Add Map" })).toBeNull();
    expect(screen.queryByLabelText("Select Map")).toBeNull();
  });

  it("lets a published-vault reader switch between all published maps", async () => {
    sessionModeStoreMock.isGuestMode = true;
    guestVaultMock.publishId = "pub-1";
    vaultMock.allMaps = [
      { id: "map-1", name: "World", isWorldMap: true },
      { id: "map-2", name: "Dungeon", isWorldMap: false },
    ];

    render(MapHUD, {
      props: {
        chatSidebarOffset: "20rem",
        onShowUpload: vi.fn(),
      },
    });

    const select = screen.getByLabelText("Select Map") as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Add Map" })).toBeNull();

    await fireEvent.change(select, { target: { value: "map-2" } });
    expect(mapStoreMock.selectMap).toHaveBeenCalledWith("map-2");
  });

  describe("world map toggle", () => {
    it("waits for persistence to finish before showing WORLD MAP", async () => {
      let resolveSave!: (saved: boolean) => void;
      mapStoreMock.setAsWorldMap.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            mapStoreMock.worldMapSavePending = true;
            mapStoreMock.activeMap = {
              ...mapStoreMock.activeMap,
              isWorldMap: true,
            };
            resolveSave = (saved) => {
              mapStoreMock.worldMapSavePending = false;
              resolve(saved);
            };
          }),
      );

      let hud = render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      const button = screen.getByRole("button", { name: "SET WORLD" });
      const click = fireEvent.click(button);
      mapStoreMock.activeMapId = "map-2";
      mapStoreMock.activeMap = {
        id: "map-2",
        name: "Dungeon",
        isWorldMap: false,
      };
      await click;
      hud.unmount();
      hud = render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      expect(mapStoreMock.setAsWorldMap).toHaveBeenCalledWith("map-1");
      expect(screen.queryByText("WORLD MAP")).toBeNull();
      const savingButton = screen.getByRole("button", { name: "SAVING..." });
      expect((savingButton as HTMLButtonElement).disabled).toBe(true);
      expect(savingButton.getAttribute("aria-busy")).toBe("true");
      expect(savingButton.classList.contains("text-xs")).toBe(true);

      mapStoreMock.activeMapId = "map-1";
      mapStoreMock.activeMap = {
        id: "map-1",
        name: "World",
        isWorldMap: true,
      };
      resolveSave(true);
      hud.unmount();
      render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      await waitFor(() => {
        expect(screen.getByText("WORLD MAP")).not.toBeNull();
      });
    });

    it("keeps saving feedback when the HUD remounts during persistence", () => {
      mapStoreMock.worldMapSavePending = true;
      mapStoreMock.activeMap = {
        id: "map-1",
        name: "World",
        isWorldMap: true,
      };

      const firstMount = render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });
      firstMount.unmount();

      render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      const savingButton = screen.getByRole("button", { name: "SAVING..." });
      expect(savingButton.getAttribute("aria-busy")).toBe("true");
      expect((savingButton as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByText("WORLD MAP")).toBeNull();
    });

    it("restores the SET WORLD button when saving fails", async () => {
      mapStoreMock.setAsWorldMap.mockImplementationOnce(async () => {
        mapStoreMock.activeMap = {
          ...mapStoreMock.activeMap,
          isWorldMap: false,
        };
        return false;
      });

      render(MapHUD, {
        props: { chatSidebarOffset: "20rem", onShowUpload: vi.fn() },
      });

      await fireEvent.click(screen.getByRole("button", { name: "SET WORLD" }));

      await waitFor(() => {
        const button = screen.getByRole("button", {
          name: "SET WORLD",
        }) as HTMLButtonElement;
        expect(button.disabled).toBe(false);
      });
      expect(screen.queryByText("WORLD MAP")).toBeNull();
    });
  });
});
