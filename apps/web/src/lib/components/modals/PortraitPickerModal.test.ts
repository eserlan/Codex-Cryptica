/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import PortraitPickerModal from "./PortraitPickerModal.svelte";

const { mockState } = vi.hoisted(() => ({
  mockState: {
    vault: {
      isGuest: false,
      activeVaultId: "vault-1" as string | null,
    },
    pickerState: {
      open: true,
      entity: null as any,
      onImageChange: undefined as ((path: string) => void) | undefined,
    },
    closePortraitPicker: vi.fn(),
    notify: vi.fn(),
  },
}));

vi.mock("#lib/actions/focusTrap.js", () => ({
  focusTrap: () => ({ destroy: () => {} }),
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: mockState.vault,
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    get portraitPickerState() {
      return mockState.pickerState;
    },
    closePortraitPicker: mockState.closePortraitPicker,
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    notify: mockState.notify,
  },
}));

const npcSeed = seedArtwork.find((asset) => asset.type === "npc")!;
const wolfMonster = {
  ...npcSeed,
  id: "monster-wolf",
  type: "monster",
  genres: ["fantasy"],
  primaryCues: ["wolf", "beast"],
  settingCues: ["forest"],
  moodCues: [],
  timeCues: [],
  demographicCues: [],
  excludes: [],
  alt: "A grey timber wolf in mist",
} as ArtworkAsset;

const runtimeAssets: ArtworkAsset[] = [npcSeed, wolfMonster];

describe("PortraitPickerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.vault.isGuest = false;
    mockState.vault.activeVaultId = "vault-1";
    mockState.pickerState.open = true;
    mockState.pickerState.onImageChange = undefined;
    mockState.pickerState.entity = {
      id: "npc-1",
      title: "Lyra",
      type: "character",
      image: "",
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("hydrates runtime catalogue, pre-selects npc/monster by entity type, and falls back to seedArtwork on failure", async () => {
    mockState.pickerState.entity = {
      id: "wolf-1",
      title: "Timber Wolf",
      type: "creature",
      image: "",
    };

    const { unmount } = render(PortraitPickerModal, {
      props: {
        loadCatalogue: async () => runtimeAssets,
        applyPortrait: vi.fn(async () => ({
          ok: true as const,
          image: "images/img_wolf-1_1.webp",
          assetId: "monster-wolf",
        })),
      },
    });

    await waitFor(() => {
      const grid = screen.getByTestId("portrait-picker-grid");
      expect(
        grid.querySelector('[data-portrait-id="monster-wolf"]'),
      ).toBeTruthy();
      expect(
        grid.querySelector(`[data-portrait-id="${npcSeed.id}"]`),
      ).toBeNull();
    });

    unmount();

    mockState.pickerState.entity = {
      id: "npc-1",
      title: "Lyra",
      type: "npc",
      image: "",
    };
    render(PortraitPickerModal, {
      props: {
        loadCatalogue: async () => {
          throw new Error("catalogue offline");
        },
      },
    });

    expect(
      screen
        .getByTestId("portrait-picker-grid")
        .querySelector(`[data-portrait-id="${npcSeed.id}"]`),
    ).toBeTruthy();
  });

  it("requires explicit selection and confirmation before snapshotting and passes edit-mode callback", async () => {
    const onImageChange = vi.fn();
    mockState.pickerState.onImageChange = onImageChange;
    const applyPortrait = vi.fn(async () => ({
      ok: true as const,
      image: "images/img_npc-1_200.webp",
      assetId: npcSeed.id,
    }));

    render(PortraitPickerModal, {
      props: {
        loadCatalogue: async () => runtimeAssets,
        applyPortrait,
      },
    });

    const confirm = screen.getByTestId(
      "confirm-portrait-button",
    ) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(confirm.textContent).toContain("Use portrait");

    await waitFor(() => {
      expect(
        screen
          .getByTestId("portrait-picker-grid")
          .querySelectorAll("[data-portrait-id]").length,
      ).toBe(1);
    });
    const card = screen
      .getByTestId("portrait-picker-grid")
      .querySelector(`[data-portrait-id="${npcSeed.id}"]`) as HTMLElement;
    await fireEvent.click(card);
    expect(applyPortrait).not.toHaveBeenCalled();
    expect(confirm.disabled).toBe(false);

    await fireEvent.click(confirm);
    await waitFor(() => {
      expect(applyPortrait).toHaveBeenCalledWith(
        "npc-1",
        expect.objectContaining({ id: npcSeed.id }),
        expect.objectContaining({ expectedVaultId: "vault-1" }),
      );
      expect(onImageChange).toHaveBeenCalledWith("images/img_npc-1_200.webp");
      expect(mockState.notify).toHaveBeenCalledWith(
        "Portrait saved",
        "success",
      );
      expect(mockState.closePortraitPicker).toHaveBeenCalledOnce();
    });
  });

  it("warns before replacing an existing image and leaves it untouched on cancel", async () => {
    mockState.pickerState.entity = {
      id: "npc-1",
      title: "Lyra",
      type: "npc",
      image: "images/existing.webp",
    };
    const applyPortrait = vi.fn();

    render(PortraitPickerModal, {
      props: {
        loadCatalogue: async () => [npcSeed],
        applyPortrait,
      },
    });

    expect(
      screen
        .getByTestId("portrait-replace-warning")
        .textContent?.replace(/\s+/g, " "),
    ).toContain(
      "This entry already has an image. Applying a portrait will replace it.",
    );
    expect(screen.getByTestId("confirm-portrait-button").textContent).toContain(
      "Replace portrait",
    );

    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(applyPortrait).not.toHaveBeenCalled();
    expect(mockState.closePortraitPicker).toHaveBeenCalledOnce();
  });

  it("shows an inline alert when offline or download fails and aborts in-flight work on close", async () => {
    const failedApply = vi.fn(async () => ({
      ok: false as const,
      reason: "offline" as const,
    }));

    const { unmount } = render(PortraitPickerModal, {
      props: {
        loadCatalogue: async () => [npcSeed],
        applyPortrait: failedApply,
      },
    });

    await waitFor(() => {
      expect(
        screen
          .getByTestId("portrait-picker-grid")
          .querySelectorAll("[data-portrait-id]").length,
      ).toBe(1);
    });
    await fireEvent.click(
      screen
        .getByTestId("portrait-picker-grid")
        .querySelector(`[data-portrait-id="${npcSeed.id}"]`) as HTMLElement,
    );
    await fireEvent.click(screen.getByTestId("confirm-portrait-button"));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Could not download this portrait. Check your connection and try again.",
      );
    });
    expect(mockState.closePortraitPicker).not.toHaveBeenCalled();
    unmount();

    let capturedSignal: AbortSignal | undefined;
    const pendingApply = vi.fn(
      (
        _id: string,
        _asset: ArtworkAsset,
        options?: { signal?: AbortSignal },
      ) => {
        capturedSignal = options?.signal;
        return new Promise<never>(() => {});
      },
    );

    render(PortraitPickerModal, {
      props: {
        loadCatalogue: async () => [npcSeed],
        applyPortrait: pendingApply,
      },
    });

    await waitFor(() => {
      expect(
        screen
          .getByTestId("portrait-picker-grid")
          .querySelectorAll("[data-portrait-id]").length,
      ).toBe(1);
    });
    await fireEvent.click(
      screen
        .getByTestId("portrait-picker-grid")
        .querySelector(`[data-portrait-id="${npcSeed.id}"]`) as HTMLElement,
    );
    await fireEvent.click(screen.getByTestId("confirm-portrait-button"));
    expect(capturedSignal?.aborted).toBe(false);

    await fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(capturedSignal?.aborted).toBe(true);
    expect(mockState.closePortraitPicker).toHaveBeenCalledOnce();
  });
});
