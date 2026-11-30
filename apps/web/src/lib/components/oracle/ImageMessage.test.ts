/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@codex/oracle-engine";

const { mockVault } = vi.hoisted(() => ({
  mockVault: {
    selectedEntityId: "entity-1",
    entities: {
      "entity-1": { id: "entity-1", title: "Silver Keep" },
    },
    isGuest: false,
    saveImageToVault: vi.fn(),
    updateEntity: vi.fn(),
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: mockVault }));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: { openLightbox: vi.fn() },
}));

import ImageMessage from "./ImageMessage.svelte";

function renderImageMessage() {
  render(ImageMessage, {
    props: {
      message: {
        id: "message-1",
        role: "assistant",
        content: "A moonlit castle",
        imageUrl: "https://example.com/castle.webp",
        imageBlob: new Blob(["image"], { type: "image/webp" }),
      } satisfies ChatMessage,
    },
  });
  return screen.getByRole("button", {
    name: "SAVE TO SILVER KEEP",
  }) as HTMLButtonElement;
}

describe("ImageMessage archive feedback", () => {
  beforeEach(() => {
    mockVault.saveImageToVault.mockReset();
    mockVault.updateEntity.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("announces the busy state until the image is saved", async () => {
    let finishSave!: (paths: { image: string; thumbnail: string }) => void;
    mockVault.saveImageToVault.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );

    const button = renderImageMessage();

    expect(button.type).toBe("button");
    expect(button.getAttribute("aria-busy")).toBe("false");
    await fireEvent.click(button);
    await waitFor(() => {
      expect(button.disabled).toBe(true);
      expect(button.getAttribute("aria-busy")).toBe("true");
    });

    finishSave({
      image: "images/castle.webp",
      thumbnail: "thumbs/castle.webp",
    });
    await waitFor(() => {
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("aria-busy")).toBe("false");
    });
    expect(mockVault.updateEntity).toHaveBeenCalledWith("entity-1", {
      image: "images/castle.webp",
      thumbnail: "thumbs/castle.webp",
    });
  });

  it("clears the busy state and reports a save failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockVault.saveImageToVault.mockRejectedValue(new Error("Storage is full"));

    const button = renderImageMessage();
    await fireEvent.click(button);

    expect(await screen.findByText("Storage is full")).toBeTruthy();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBe("false");
  });
});
