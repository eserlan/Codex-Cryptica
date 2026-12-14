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

  it("edits alt, genres, and crop, withdraws/reinstates, filters, and confirms seed removals", async () => {
    const seedAsset = structuredClone(seedArtwork[0]!);
    const secondSeed = structuredClone(seedArtwork[1]!);
    const service = new ArtworkVocabularyService(vi.fn(), "https://w.test");
    const updateAsset = vi.spyOn(service, "updateAsset").mockResolvedValue({
      assetId: seedAsset.id,
      draftRevision: 5,
      revision: 8,
    });
    const withdrawAsset = vi.spyOn(service, "withdrawAsset").mockResolvedValue({
      assetId: seedAsset.id,
      draftRevision: 6,
      revision: 9,
    });
    const reinstateAsset = vi
      .spyOn(service, "reinstateAsset")
      .mockResolvedValue({
        assetId: secondSeed.id,
        draftRevision: 7,
        revision: 4,
      });
    const removeAsset = vi
      .spyOn(service, "removeAsset")
      .mockResolvedValue({ assetId: seedAsset.id, draftRevision: 8 });
    const onchanged = vi.fn();

    const draft = makeDraft({
      seedImported: true,
      assets: [
        {
          assetId: seedAsset.id,
          version: seedAsset.version,
          asset: seedAsset,
          source: "seed",
          revision: 7,
          updatedAt: "2026-12-13T10:00:00.000Z",
          updatedBy: "Mira",
        },
        {
          assetId: secondSeed.id,
          version: secondSeed.version,
          asset: { ...secondSeed, withdrawn: true },
          source: "seed",
          revision: 3,
          updatedAt: "2026-12-13T10:00:00.000Z",
          updatedBy: "Mira",
        },
      ],
    });
    render(ArtworkDraftAssets, {
      props: { service, token: "tok", draft, reviewer: "Mira", onchanged },
    });

    // Filter to withdrawn assets only.
    await fireEvent.change(screen.getByLabelText("Filter by status"), {
      target: { value: "withdrawn" },
    });
    expect(screen.getAllByTestId("draft-asset-row")).toHaveLength(1);
    expect(screen.getByText(secondSeed.id)).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: /Reinstate/ }));
    await vi.waitFor(() =>
      expect(reinstateAsset).toHaveBeenCalledWith("tok", secondSeed.id, {
        reviewer: "Mira",
        expectedRevision: 3,
      }),
    );

    // Clear status filter and edit the first seed asset.
    await fireEvent.change(screen.getByLabelText("Filter by status"), {
      target: { value: "" },
    });
    const firstRow = screen.getAllByTestId("draft-asset-row")[0]!;
    await fireEvent.click(firstRow.querySelector("button")!);
    await fireEvent.input(screen.getByLabelText("Alt text"), {
      target: { value: "Edited portrait alt." },
    });
    await fireEvent.input(screen.getByLabelText("Crop X"), {
      target: { value: "0.25" },
    });
    await fireEvent.input(screen.getByLabelText("Crop Y"), {
      target: { value: "0.4" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() =>
      expect(updateAsset).toHaveBeenCalledWith(
        "tok",
        expect.objectContaining({
          id: seedAsset.id,
          alt: "Edited portrait alt.",
          crop: { x: 0.25, y: 0.4 },
        }),
        { reviewer: "Mira", expectedRevision: 7 },
      ),
    );

    // Withdraw first asset.
    await fireEvent.click(
      firstRow.querySelectorAll("button")[1] as HTMLButtonElement,
    );
    await vi.waitFor(() =>
      expect(withdrawAsset).toHaveBeenCalledWith("tok", seedAsset.id, {
        reviewer: "Mira",
        expectedRevision: 7,
      }),
    );

    // Removing a seed asset requires inline confirmation first.
    await fireEvent.click(
      firstRow.querySelectorAll("button")[2] as HTMLButtonElement,
    );
    expect(removeAsset).not.toHaveBeenCalled();
    expect(screen.getByTestId("confirm-remove-seed")).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", { name: "Confirm remove" }),
    );
    await vi.waitFor(() =>
      expect(removeAsset).toHaveBeenCalledWith("tok", seedAsset.id, {
        reviewer: "Mira",
        expectedRevision: 7,
      }),
    );
  });
});
