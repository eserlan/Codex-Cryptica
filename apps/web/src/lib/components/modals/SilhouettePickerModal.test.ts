/** @vitest-environment jsdom */
import { render, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import SilhouettePickerModal from "./SilhouettePickerModal.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { getImageDimensions } from "#lib/utils/image-processing.js";

// jsdom never loads images, so the real reader would not settle.
vi.mock("#lib/utils/image-processing.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getImageDimensions: vi.fn(async () => ({ width: 1024, height: 768 })),
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    updateEntity: vi.fn().mockResolvedValue(true),
    saveImageToVault: vi.fn().mockResolvedValue({ image: "images/new.webp" }),
    allEntities: [
      { id: "other", title: "Other portrait", image: "images/other.webp" },
    ],
    resolveImageUrl: vi.fn().mockResolvedValue("blob:test"),
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    showNotification: vi.fn(),
    notify: vi.fn(),
  },
}));

describe("SilhouettePickerModal", () => {
  const mockEntity = {
    id: "entity-vampire-1",
    type: "character",
    title: "Lady Carmilla",
    labels: ["vampire"],
    connections: [],
    content: "An ancient vampire",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    modalUIStore.closeSilhouettePicker();
  });

  it("clears both choices on Automatic and keeps the picker open when saving fails", async () => {
    modalUIStore.openSilhouettePicker({
      ...mockEntity,
      illustrationId: "old",
    } as any);
    const view = render(SilhouettePickerModal);
    vi.mocked(vault.updateEntity).mockResolvedValueOnce(false as never);
    await fireEvent.click(view.getByText("Automatic"));
    expect(modalUIStore.silhouettePickerState.open).toBe(true);
    await fireEvent.click(view.getByText("Automatic"));
    expect(vault.updateEntity).toHaveBeenCalledWith(
      mockEntity.id,
      expect.objectContaining({
        illustrationId: undefined,
        silhouette: undefined,
        image: undefined,
      }),
    );
    expect(modalUIStore.silhouettePickerState.open).toBe(false);
  });
  it("chooses a catalogue reference without copying an image", async () => {
    modalUIStore.openSilhouettePicker(mockEntity as any);
    const view = render(SilhouettePickerModal);
    await fireEvent.click(view.getByText("Illustrations"));
    const search = await view.findByRole("searchbox");
    await fireEvent.input(search, { target: { value: "tavern" } });
    const images = await view.findAllByRole("img", {}, { timeout: 10000 });
    await fireEvent.click(images[0]);
    expect(vault.updateEntity).toHaveBeenCalledWith(
      mockEntity.id,
      expect.objectContaining({
        illustrationId: expect.any(String),
        image: undefined,
        silhouette: undefined,
      }),
    );
  });
  it("reuses a local picture and updates an open edit form", async () => {
    const changed = vi.fn();
    modalUIStore.openSilhouettePicker(mockEntity as any, changed);
    const view = render(SilhouettePickerModal);
    await fireEvent.click(view.getByText("My images"));
    await fireEvent.click(view.getByText("Other portrait"));
    expect(changed).toHaveBeenCalledWith("images/other.webp");
    expect(vault.saveImageToVault).not.toHaveBeenCalled();
  });
  it("does not apply a late upload to a different picker", async () => {
    const pending = Promise.withResolvers<{ image: string }>();
    vi.mocked(vault.saveImageToVault).mockReturnValueOnce(
      pending.promise as never,
    );
    modalUIStore.openSilhouettePicker(mockEntity as any);
    const view = render(SilhouettePickerModal);
    await fireEvent.click(view.getByText("My images"));
    await fireEvent.change(view.getByLabelText("Upload an image"), {
      target: { files: [new File(["ok"], "a.png", { type: "image/png" })] },
    });
    await vi.waitFor(() => expect(vault.saveImageToVault).toHaveBeenCalled());
    modalUIStore.openSilhouettePicker({ ...mockEntity, id: "new" } as any);
    pending.resolve({ image: "images/new.webp" });
    await pending.promise;
    await Promise.resolve();
    expect(vault.updateEntity).not.toHaveBeenCalled();
    expect(modalUIStore.silhouettePickerState.open).toBe(true);
  });
  async function upload() {
    const changed = vi.fn();
    modalUIStore.openSilhouettePicker(mockEntity as any, changed);
    const view = render(SilhouettePickerModal);
    await fireEvent.click(view.getByText("My images"));
    await fireEvent.change(view.getByLabelText("Upload an image"), {
      target: { files: [new File(["ok"], "a.png", { type: "image/png" })] },
    });
    return changed;
  }
  it("saves an uploaded picture that is within the limits", async () => {
    const changed = await upload();
    await vi.waitFor(() =>
      expect(changed).toHaveBeenCalledWith("images/new.webp"),
    );
    expect(vault.updateEntity).toHaveBeenCalledWith(
      mockEntity.id,
      expect.objectContaining({ image: "images/new.webp" }),
    );
  });
  it("refuses an upload with too many pixels and stays open", async () => {
    vi.mocked(getImageDimensions).mockResolvedValueOnce({
      width: 20_000,
      height: 20_000,
    });
    await upload();
    await vi.waitFor(() =>
      expect(notificationStore.notify).toHaveBeenCalledExactlyOnceWith(
        "This image has too many pixels. The limit is 52 megapixels.",
        "error",
      ),
    );
    expect(vault.saveImageToVault).not.toHaveBeenCalled();
    expect(vault.updateEntity).not.toHaveBeenCalled();
    expect(modalUIStore.silhouettePickerState.open).toBe(true);
  });
  it("saves nothing when closed during the size check", async () => {
    const size = Promise.withResolvers<{ width: number; height: number }>();
    vi.mocked(getImageDimensions).mockReturnValueOnce(size.promise);
    await upload();
    await vi.waitFor(() => expect(getImageDimensions).toHaveBeenCalled());
    modalUIStore.closeSilhouettePicker();
    size.resolve({ width: 10, height: 10 });
    await new Promise((resolve) => setTimeout(resolve));
    expect(vault.saveImageToVault).not.toHaveBeenCalled();
    expect(notificationStore.notify).not.toHaveBeenCalled();
  });
  it("renders when opened and shows entity title", async () => {
    modalUIStore.openSilhouettePicker(mockEntity as any);
    const { findByText, getByPlaceholderText } = render(SilhouettePickerModal);

    expect(await findByText("Choose artwork")).toBeTruthy();
    expect(await findByText("Lady Carmilla")).toBeTruthy();
    expect(getByPlaceholderText(/search/i)).toBeTruthy();
  });

  it("filters silhouettes when searching query", async () => {
    modalUIStore.openSilhouettePicker(mockEntity as any);
    const { getByPlaceholderText, queryByText, findByText } = render(
      SilhouettePickerModal,
    );

    const input = getByPlaceholderText(/search/i);
    await fireEvent.input(input, { target: { value: "alien" } });

    expect(await findByText("Alien Scientist")).toBeTruthy();
    expect(queryByText("Vampire Lord (M)")).toBeNull();
  });

  it("calls vault.updateEntity with chosen silhouette when applying", async () => {
    modalUIStore.openSilhouettePicker(mockEntity as any);
    const { getByText, findByText } = render(SilhouettePickerModal);

    // Click Alien Scientist card
    const alienCard = await findByText("Alien Scientist");
    await fireEvent.click(alienCard);

    // Click Apply button
    const applyBtn = getByText("Apply Silhouette");
    await fireEvent.click(applyBtn);

    expect(vault.updateEntity).toHaveBeenCalledWith("entity-vampire-1", {
      silhouette: "scifi-scientist-alien",
      image: undefined,
      thumbnail: undefined,
      imageFocus: undefined,
      imageArtDirection: undefined,
    });
    expect(modalUIStore.silhouettePickerState.open).toBe(false);
  });

  it("updates live preview panel on silhouette hover", async () => {
    modalUIStore.openSilhouettePicker(mockEntity as any);
    const { findAllByText, findByText } = render(SilhouettePickerModal);

    expect(await findByText("Active Selection")).toBeTruthy();

    // Hover over a different card (e.g. Fantasy Village)
    const villageTexts = await findAllByText("Fantasy Village");
    const villageBtn = villageTexts[0].closest("button");
    expect(villageBtn).toBeTruthy();
    await fireEvent.mouseEnter(villageBtn!);

    // Preview panel shows "Hover Preview"
    expect(await findByText("Hover Preview")).toBeTruthy();
  });

  describe("on a phone, where Zen is the whole entity view", () => {
    it("stacks above the full-screen Zen view instead of behind it", async () => {
      modalUIStore.openSilhouettePicker(mockEntity as any);
      const { findByRole } = render(SilhouettePickerModal);

      const dialog = await findByRole("dialog");

      // ZenModeModal owns z-[100]; anything opened from inside it has to clear
      // that or it renders behind the view that launched it.
      expect(dialog.className).toContain("z-[110]");
    });

    it("goes edge to edge rather than sitting in a padded box", async () => {
      modalUIStore.openSilhouettePicker(mockEntity as any);
      const { findByRole } = render(SilhouettePickerModal);

      const dialog = await findByRole("dialog");
      const shell = dialog.firstElementChild as HTMLElement;

      expect(dialog.className).toContain("p-0");
      expect(shell.className).toContain("h-full");
      expect(shell.className).toContain("rounded-none");
    });

    it("gives the grid the screen and summarises the selection in one line", async () => {
      modalUIStore.openSilhouettePicker(mockEntity as any);
      const { findByTestId, container } = render(SilhouettePickerModal);

      // The tall preview column would eat the grid it exists to support, so it
      // is desktop-only and a compact summary stands in for it.
      const summary = await findByTestId("silhouette-picker-mobile-summary");
      expect(summary.className).toContain("md:hidden");

      const preview = container.querySelector(".md\\:w-80");
      expect(preview?.className).toContain("hidden");
      expect(preview?.className).toContain("md:flex");
    });
  });
});
