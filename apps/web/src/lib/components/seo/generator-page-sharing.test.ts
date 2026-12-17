import { describe, expect, it, vi } from "vitest";
import { createGeneratorPageSharing } from "./generator-page-sharing";

vi.mock(
  "#lib/services/adventure/artwork/artwork-catalogue-loader",
  async () => {
    const { seedArtwork } =
      await import("@codex/adventure-artwork-engine/seed");
    return {
      artworkCatalogueLoader: {
        resolve: async () => ({ source: "seed" as const, assets: seedArtwork }),
      },
    };
  },
);

function createDeps() {
  const createShare = vi.fn().mockResolvedValue({
    url: "https://codexcryptica.com/share/share-1",
    share: {
      shareId: "share-1",
      generatorId: "npc",
      title: "Mara Venn",
      createdAt: "2026-12-16T10:00:00.000Z",
      isPublic: false,
      moderationStatus: "none",
      metadata: { description: "A useful description" },
    },
    managementToken: "token",
  });
  return {
    createShare,
    revokeShare: vi.fn().mockResolvedValue(undefined),
    onShareCreated: vi.fn(),
    onRecordShare: vi.fn(),
    getGeneratorType: () => "npc",
    getGeneratorTitle: () => "RPG NPC Generator",
    getTheme: () => "fantasy",
    getWorldTheme: () => "workspace",
    getCanonicalPath: () => "/generators/npc",
    getOgImage: () =>
      "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
  };
}

describe("generator page sharing", () => {
  it("builds share metadata and returns cleanup for the current output", async () => {
    const deps = createDeps();
    const sharing = createGeneratorPageSharing(deps);

    const result = await sharing.prepareCurrentOutputShare({
      title: "Mara Venn",
      summary: "A watchful guide.",
      labels: ["npc", "ally"],
      visualCues: ["female", "ranger", "young"],
      type: "character",
      content: "## Details\nA watchful guide.",
      lore: "She knows the old road.",
    });

    expect(deps.createShare).toHaveBeenCalledWith(
      expect.objectContaining({
        generatorId: "npc",
        title: "Mara Venn",
        metadata: expect.objectContaining({
          description: "A watchful guide.",
          theme: "fantasy",
          labels: ["npc", "ally"],
          generatorPath: "/generators/npc",
          portraitUrl:
            "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp",
          portraitAlt:
            "Young ranger-scout in forest-green tunic, quiver strap, and wind-tousled hair.",
          imageUrl:
            "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp",
          imageWidth: 768,
          imageHeight: 1024,
          illustrationId: "npc-fantasy-traveller-02",
          silhouette: expect.any(String),
        }),
      }),
    );
    expect(result).toMatchObject({
      url: "https://codexcryptica.com/share/share-1",
      title: "Mara Venn",
      text: "A useful description",
    });
    expect(deps.onShareCreated).toHaveBeenCalledWith({
      generatorType: "npc",
      source: "current_output",
    });

    await result.cleanup();
    expect(deps.revokeShare).toHaveBeenCalledWith("share-1");
  });

  it("matches a character portrait from visualCues for non-npc character generators and session hub shares", async () => {
    const deps = createDeps();
    deps.getGeneratorType = () => "bbeg-generator";
    deps.getCanonicalPath = () => "/generators/bbeg-generator";
    const sharing = createGeneratorPageSharing(deps);

    await sharing.prepareSessionEntityShare({
      id: "entity-1",
      type: "character",
      title: "Voren Dusk",
      summary: "An elusive mastermind.",
      content: "Travels lightly.",
      lore: "Keeps a cipher ledger.",
      labels: ["bbeg"],
      visualCues: ["male", "traveller"],
      status: "draft",
      reuseEnabled: true,
      pinned: false,
      createdOrder: 1,
    });

    const input = deps.createShare.mock.calls[0][0];
    expect(input.metadata.portraitUrl).toMatch(
      /^https:\/\/assets\.codexcryptica\.com\/adventure-artwork\/npc-.*\.webp$/,
    );
    expect(input.metadata.imageUrl).toBe(input.metadata.portraitUrl);
    expect(input.metadata.imageWidth).toBe(768);
    expect(input.metadata.imageHeight).toBe(1024);
    expect(input.metadata.labels).toEqual(["bbeg"]);
  });

  it("falls back to allowlisted ogImage and silhouette without portraitUrl for unmatched NPCs", async () => {
    const deps = createDeps();
    const sharing = createGeneratorPageSharing(deps);

    await sharing.prepareCurrentOutputShare({
      title: "Rhogar Flamecaller",
      summary: "Tiefling envoy.",
      labels: ["npc"],
      visualCues: ["tiefling", "noble"],
      type: "character",
      content: "Horns glint with gold.",
    });

    const input = deps.createShare.mock.calls[0][0];
    expect(input.metadata.portraitUrl).toBeUndefined();
    expect(input.metadata.portraitAlt).toBeUndefined();
    expect(input.metadata.imageWidth).toBeUndefined();
    expect(input.metadata.imageHeight).toBeUndefined();
    expect(input.metadata.illustrationId).toBeUndefined();
    expect(input.metadata.imageUrl).toBe(
      "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
    );
    expect(input.metadata.silhouette).toEqual(expect.any(String));
  });

  it("uses content as the fallback description and omits non-allowlisted images", async () => {
    const deps = createDeps();
    deps.getOgImage = () => "https://assets.example/npc.jpg";
    const sharing = createGeneratorPageSharing(deps);

    await sharing.prepareSessionEntityShare({
      id: "entity-1",
      type: "faction",
      title: "The Hollow Crown",
      summary: "",
      content: "## Control\nThey command the gates.",
      lore: "",
      labels: [],
      status: "draft",
      reuseEnabled: true,
      pinned: false,
      createdOrder: 1,
    });

    const firstInput = deps.createShare.mock.calls[0][0];
    expect(firstInput.metadata.description).toBe(
      "Control They command the gates.",
    );
    expect(firstInput.metadata.imageUrl).toBeUndefined();
    expect(deps.onShareCreated).toHaveBeenCalledWith({
      generatorType: "npc",
      source: "session_hub_detail",
    });

    deps.getOgImage = () => "/local-preview.jpg";
    await sharing.prepareCurrentOutputShare({
      title: "The Iron Ring",
      content: "Smugglers.",
      type: "faction",
    });
    expect(deps.createShare.mock.calls[1][0].metadata.imageUrl).toBeUndefined();
  });
});

it("pins the reviewed illustration id on a generator share without promoting location art to portraitUrl", async () => {
  const deps = createDeps();
  deps.getGeneratorType = () => "tavern";
  await createGeneratorPageSharing(deps).prepareCurrentOutputShare({
    title: "Green Lion",
    content: "A quiet inn.",
  });
  const metadata = deps.createShare.mock.calls[0][0].metadata;
  expect(metadata.illustrationId).toMatch(/^loc-/);
  expect(metadata.portraitUrl).toBeUndefined();
  expect(metadata.imageUrl).toBe(
    "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
  );
});

it("forwards isPublic opt-in and records created shares with descriptive metadata", async () => {
  const deps = createDeps();
  deps.createShare.mockResolvedValueOnce({
    url: "https://codexcryptica.com/share/share-public-1",
    share: {
      shareId: "share-public-1",
      generatorId: "npc",
      title: "Mara Venn",
      createdAt: "2026-12-16T12:00:00.000Z",
      isPublic: true,
      moderationStatus: "approved",
      metadata: { description: "A watchful guide." },
    },
    managementToken: "tok-public",
  });
  const sharing = createGeneratorPageSharing(deps);

  await sharing.prepareCurrentOutputShare(
    {
      title: "Mara Venn",
      summary: "A watchful guide.",
      content: "Details.",
    },
    { isPublic: true },
  );

  expect(deps.createShare).toHaveBeenCalledWith(
    expect.objectContaining({ isPublic: true }),
  );
  expect(deps.onRecordShare).toHaveBeenCalledWith({
    shareId: "share-public-1",
    title: "Mara Venn",
    generatorId: "npc",
    generatorTitle: "RPG NPC Generator",
    createdAt: "2026-12-16T12:00:00.000Z",
    url: "https://codexcryptica.com/share/share-public-1",
    excerpt: "A watchful guide.",
    managementToken: "tok-public",
    isPublic: true,
    moderationStatus: "approved",
    hasDescriptiveMetadata: true,
  });
});
