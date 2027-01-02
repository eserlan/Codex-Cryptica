/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RandomSource } from "random-source-engine";
import { getImageDimensions } from "#lib/utils/image-processing.js";
import CardEditor from "./CardEditor.svelte";
import ImportWizard from "./ImportWizard.svelte";

const mocks = vi.hoisted(() => ({
  vault: {
    activeVaultId: "v1" as string | null,
    // DeckView also reads the draw state here; it finds no file.
    getActiveVaultHandle: vi.fn(async () => ({
      name: "v1",
      getDirectoryHandle: async () => {
        throw new DOMException("No such folder", "NotFoundError");
      },
    })),
    saveImageToVault: vi.fn(async () => ({ image: "images/card.webp" })),
    resolveImageUrl: vi.fn(async () => ""),
  },
  notify: vi.fn(),
  deleteFile: vi.fn(async () => undefined),
}));
vi.mock("#lib/stores/vault/adapters.svelte.js", () => ({
  assetIOAdapter: { deleteFile: mocks.deleteFile },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: mocks.vault }));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify: mocks.notify },
}));
// jsdom never loads images, so the real reader would not settle.
vi.mock("#lib/utils/image-processing.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getImageDimensions: vi.fn(async () => ({ width: 1024, height: 768 })),
}));

const HUGE = { width: 20_000, height: 20_000 };
const deleted = () =>
  (mocks.deleteFile.mock.calls as unknown as [string[]][]).map(([path]) =>
    path.join("/"),
  );
const settled = () => new Promise((resolve) => setTimeout(resolve));
const picture = (name: string) => new File(["x"], name, { type: "image/png" });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.vault.activeVaultId = "v1";
});

describe("a picture added to a card", () => {
  async function addPicture() {
    const onChange = vi.fn();
    const source: RandomSource = {
      id: "deck",
      name: "Deck",
      kind: "deck",
      labels: [],
      cards: [{ id: "c1", title: "The Tower", body: "" }],
    };
    const view = render(CardEditor, { props: { source, onChange } });
    if (!screen.queryByTestId("card-image-input")) {
      await fireEvent.click(screen.getByTestId("toggle-card"));
    }
    await fireEvent.change(screen.getByTestId("card-image-input"), {
      target: { files: [picture("tower.png")] },
    });
    return { onChange, view, source };
  }

  it("is saved when it is within the limits", async () => {
    const { onChange } = await addPicture();
    await vi.waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({
          cards: [expect.objectContaining({ imagePath: "images/card.webp" })],
        }),
      ),
    );
  });

  it("is refused when it is too large, and the card stays as it was", async () => {
    vi.mocked(getImageDimensions).mockResolvedValueOnce(HUGE);
    const { onChange } = await addPicture();
    expect(
      await screen.findByText(
        "This image has too many pixels. The limit is 52 megapixels. The card is unchanged.",
      ),
    ).toBeTruthy();
    expect(mocks.vault.saveImageToVault).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is not saved in another vault opened during the check", async () => {
    vi.mocked(getImageDimensions).mockImplementationOnce(async () => {
      mocks.vault.activeVaultId = "v2";
      return { width: 10, height: 10 };
    });
    await addPicture();
    await settled();
    expect(mocks.vault.saveImageToVault).not.toHaveBeenCalled();
  });

  it("changes no card in another vault opened during the save", async () => {
    mocks.vault.saveImageToVault.mockImplementationOnce(async () => {
      mocks.vault.activeVaultId = "v2";
      return { image: "images/a.webp", thumbnail: "images/a_thumb.webp" };
    });
    const { onChange } = await addPicture();
    // Nothing links to the files, so they are removed from the first vault.
    await vi.waitFor(() =>
      expect(deleted()).toEqual(["images/a_thumb.webp", "images/a.webp"]),
    );
    expect(mocks.deleteFile).toHaveBeenCalledWith(
      ["images", "a.webp"],
      expect.objectContaining({ name: "v1" }),
      "v1",
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is removed again when its card is deleted during the save", async () => {
    const saving = Promise.withResolvers<{ image: string }>();
    mocks.vault.saveImageToVault.mockReturnValueOnce(saving.promise);
    const { onChange, view, source } = await addPicture();
    await vi.waitFor(() =>
      expect(mocks.vault.saveImageToVault).toHaveBeenCalled(),
    );
    await view.rerender({ source: { ...source, cards: [] }, onChange });
    saving.resolve({ image: "images/a.webp" });
    await vi.waitFor(() => expect(deleted()).toEqual(["images/a.webp"]));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is not saved when the deck is closed during the check", async () => {
    const size = Promise.withResolvers<{ width: number; height: number }>();
    vi.mocked(getImageDimensions).mockReturnValueOnce(size.promise);
    const { onChange, view } = await addPicture();
    view.unmount();
    size.resolve({ width: 10, height: 10 });
    await settled();
    expect(mocks.vault.saveImageToVault).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("pictures imported with a deck", () => {
  async function importDeck() {
    const onImport = vi.fn();
    const view = render(ImportWizard, {
      props: { kind: "deck", onImport, onCancel: vi.fn() },
    });
    await fireEvent.input(screen.getByTestId("import-name"), {
      target: { value: "Arcana" },
    });
    await fireEvent.input(screen.getByTestId("import-paste"), {
      target: { value: "The Tower\nThe Star" },
    });
    await fireEvent.change(screen.getByTestId("import-file"), {
      target: { files: [picture("the-tower.png"), picture("the-star.png")] },
    });
    await screen.findByTestId("import-image-match");
    return { onImport, view, confirm: screen.getByTestId("import-confirm") };
  }

  it("leaves out only the one that is too large, and says so", async () => {
    vi.mocked(getImageDimensions).mockResolvedValueOnce(HUGE);
    const { onImport, confirm } = await importDeck();
    await fireEvent.click(confirm);
    await vi.waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(mocks.deleteFile).not.toHaveBeenCalled();
    const [tower, star] = onImport.mock.calls[0][0].cards;
    expect(tower.imagePath).toBeUndefined();
    expect(star.imagePath).toBe("images/card.webp");
    expect(mocks.notify).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("1 picture could not be read or went over"),
      "error",
    );
  });

  it("imports once when confirmed twice", async () => {
    const { onImport, confirm } = await importDeck();
    void fireEvent.click(confirm);
    await fireEvent.click(confirm);
    await vi.waitFor(() => expect(onImport).toHaveBeenCalled());
    await settled();
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(mocks.vault.saveImageToVault).toHaveBeenCalledTimes(2);
  });

  it("imports nothing when another vault opens during the last save", async () => {
    const { onImport, confirm } = await importDeck();
    mocks.vault.saveImageToVault
      .mockResolvedValueOnce({ image: "images/a.webp" })
      .mockImplementationOnce(async () => {
        mocks.vault.activeVaultId = "v2";
        return { image: "images/b.webp" };
      });
    await fireEvent.click(confirm);
    // Also the one that was saved before the vault changed.
    await vi.waitFor(() =>
      expect(deleted().sort()).toEqual(["images/a.webp", "images/b.webp"]),
    );
    expect(onImport).not.toHaveBeenCalled();
  });

  it("removes earlier pictures when closed during a later check", async () => {
    const { onImport, view, confirm } = await importDeck();
    mocks.vault.saveImageToVault.mockResolvedValueOnce({
      image: "images/a.webp",
    });
    vi.mocked(getImageDimensions)
      .mockResolvedValueOnce({ width: 10, height: 10 })
      .mockImplementationOnce(async () => {
        view.unmount();
        return { width: 10, height: 10 };
      });
    await fireEvent.click(confirm);
    await vi.waitFor(() => expect(deleted()).toEqual(["images/a.webp"]));
    expect(mocks.vault.saveImageToVault).toHaveBeenCalledTimes(1);
    expect(onImport).not.toHaveBeenCalled();
  });

  it("says when a picture could not be saved", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { onImport, confirm } = await importDeck();
    mocks.vault.saveImageToVault.mockRejectedValueOnce(new Error("full"));
    await fireEvent.click(confirm);
    await vi.waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(mocks.notify).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("1 picture could not be saved"),
      "error",
    );
    expect(mocks.deleteFile).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it.each(["closed", "moved to another vault"])(
    "imports nothing when %s during the check",
    async (how) => {
      const { onImport, view, confirm } = await importDeck();
      vi.mocked(getImageDimensions).mockImplementationOnce(async () => {
        if (how === "closed") view.unmount();
        else mocks.vault.activeVaultId = "v2";
        return { width: 10, height: 10 };
      });
      await fireEvent.click(confirm);
      await settled();
      expect(mocks.vault.saveImageToVault).not.toHaveBeenCalled();
      expect(onImport).not.toHaveBeenCalled();
    },
  );
});
