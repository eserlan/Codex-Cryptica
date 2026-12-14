import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import ArtworkDraftAssets from "./ArtworkDraftAssets.svelte";
import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
import { ArtworkVocabularyService } from "#lib/services/admin/artwork-vocabulary.js";
import { makeDraft } from "./artwork-vocabulary-test-utils.js";

const asset = {
  ...structuredClone(seedArtwork.find((a) => a.type === "npc")!),
  id: "npc-fantasy-rogue-99",
  alt: "A dwarf rogue in a hooded cloak.",
};
const draftWithAsset = () =>
  makeDraft({
    assets: [
      {
        assetId: asset.id,
        version: 1,
        asset,
        revision: 2,
        updatedAt: "2026-12-13T10:00:00.000Z",
        updatedBy: "Mira",
      },
    ],
  });

function setup(reviewer = "Mira", draft = draftWithAsset()) {
  const service = new ArtworkVocabularyService(vi.fn(), "https://w.test");
  const removeAsset = vi
    .spyOn(service, "removeAsset")
    .mockResolvedValue({ assetId: asset.id, draftRevision: 4 });
  const onchanged = vi.fn();
  render(ArtworkDraftAssets, {
    props: { service, token: "tok", draft, reviewer, onchanged },
  });
  return { removeAsset, onchanged };
}

describe("ArtworkDraftAssets", () => {
  it("lists the draft's new artwork with its preview", () => {
    setup();
    expect(screen.getByText("npc-fantasy-rogue-99")).toBeTruthy();
    expect(
      screen
        .getByAltText("A dwarf rogue in a hooded cloak.")
        .getAttribute("src"),
    ).toBe(asset.variants.preview.url);
    expect(screen.getByText(/Added by Mira on 2026-12-13/)).toBeTruthy();
  });

  it("removes an entry with its revision and reloads the draft", async () => {
    const { removeAsset, onchanged } = setup();
    await fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(removeAsset).toHaveBeenCalledWith("tok", asset.id, {
      reviewer: "Mira",
      expectedRevision: 2,
    });
  });

  it("shows the Worker's message when the removal is refused", async () => {
    const { removeAsset, onchanged } = setup();
    removeAsset.mockRejectedValue(
      new AdminConsoleError("Someone else changed this.", 409),
    );
    await fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Someone else changed this.",
    );
    expect(onchanged).not.toHaveBeenCalled();
  });

  it("needs a reviewer name to remove", () => {
    setup("");
    expect(
      (screen.getByRole("button", { name: /Remove/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("says so when the draft adds nothing", () => {
    setup("Mira", makeDraft());
    expect(screen.getByText("No new artwork in this draft.")).toBeTruthy();
  });
});
