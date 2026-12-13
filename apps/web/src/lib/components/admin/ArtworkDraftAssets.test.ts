import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import ArtworkVocabularyView from "./ArtworkVocabularyView.svelte";
import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
import { makeDraft, makeService } from "./artwork-vocabulary-test-utils.js";

const draftAsset = {
  id: "npc-fantasy-bard-99",
  version: 1,
  type: "npc" as const,
  genres: ["fantasy" as const],
  primaryCues: ["bard"],
  settingCues: [],
  moodCues: [],
  timeCues: [],
  demographicCues: ["female"],
  excludes: [],
  alt: "Portrait of a fantasy bard.",
  variants: {
    preview: {
      url: "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-bard-99-preview.webp",
      mime: "image/webp" as const,
      width: 240,
      height: 320,
      bytes: 1200,
      sha256: "a".repeat(64),
    },
    display: {
      url: "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-bard-99-display.webp",
      mime: "image/webp" as const,
      width: 768,
      height: 1024,
      bytes: 2400,
      sha256: "b".repeat(64),
    },
  },
  origin: "team-generated-ai" as const,
  provenance: {
    tool: "OpenAI image generation",
    model: "gpt-image-2",
    generatedAt: "2026-12-13",
    prompt: "Fantasy bard portrait",
    creator: "Codex Cryptica Team",
    distributionBasis: "First-party team-generated artwork",
    referencePermissions: "None required",
    attribution: "Codex Cryptica Team (AI-assisted)",
  },
  review: {
    status: "approved" as const,
    reviewer: "Codex Cryptica Team",
    date: "2026-12-13",
    notes: "Reviewed",
  },
};

describe("ArtworkVocabularyView: added artwork", () => {
  const seed = parseCatalogue(seedArtwork);

  it("lists draft additions and removes one with reviewer and revision", async () => {
    const service = makeService();
    const withAdded = makeDraft({
      assets: [
        {
          assetId: draftAsset.id,
          asset: draftAsset,
          revision: 2,
          updatedAt: "2026-12-13T20:00:00Z",
          updatedBy: "Mira",
        },
      ],
    });
    const draftSpy = vi
      .spyOn(service, "draft")
      .mockResolvedValueOnce(withAdded)
      .mockResolvedValueOnce(makeDraft({ assets: [] }));
    const removeSpy = vi
      .spyOn(service, "removeAsset")
      .mockResolvedValue({ assetId: draftAsset.id, draftRevision: 4 });

    render(ArtworkVocabularyView, {
      props: {
        service,
        token: "admin",
        assets: seed,
        rows: [],
        reviewer: "Mira",
      },
    });

    await fireEvent.click(
      await screen.findByRole("button", { name: "Added artwork" }),
    );
    const list = await screen.findByTestId("draft-assets");
    const row = within(list).getByTestId("draft-asset-row");
    expect(row.textContent).toContain(draftAsset.id);
    expect(row.textContent).toContain("Mira");

    await fireEvent.click(within(row).getByRole("button", { name: /Remove/ }));
    expect(removeSpy).toHaveBeenCalledWith("admin", draftAsset.id, {
      reviewer: "Mira",
      expectedRevision: 2,
    });
    await vi.waitFor(() => expect(draftSpy).toHaveBeenCalledTimes(2));
  });

  it("surfaces errors when removing a draft addition fails and keeps draft additions taggable", async () => {
    const service = makeService();
    const withAdded = makeDraft({
      assets: [
        {
          assetId: draftAsset.id,
          asset: draftAsset,
          revision: 1,
          updatedAt: "2026-12-13T20:00:00Z",
          updatedBy: "Mira",
        },
      ],
    });
    vi.spyOn(service, "draft").mockResolvedValue(withAdded);
    vi.spyOn(service, "removeAsset").mockRejectedValue(
      new AdminConsoleError("Storage down", 500),
    );

    render(ArtworkVocabularyView, {
      props: {
        service,
        token: "admin",
        assets: seed,
        rows: [],
        reviewer: "Mira",
      },
    });

    await fireEvent.click(
      await screen.findByRole("button", { name: "Added artwork" }),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: /Remove/ }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Storage down",
    );

    await fireEvent.click(screen.getByRole("button", { name: "Asset tags" }));
    const editor = await screen.findByTestId("tag-editor");
    await fireEvent.input(within(editor).getByLabelText("Find asset"), {
      target: { value: "bard-99" },
    });
    expect(
      within(editor).getByRole("button", { name: new RegExp(draftAsset.id) }),
    ).toBeTruthy();
  });
});
