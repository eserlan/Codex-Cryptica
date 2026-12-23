import { afterEach, describe, expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { GeneratorShareCreateSchema } from "schema";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue";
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
      isPublic: false,
      moderationStatus: "none",
      generatorId: "npc",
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

  it("trims a long summary and labels to what the share API accepts", async () => {
    const deps = createDeps();
    const summary = "The party must cross the burning pass. ".repeat(10).trim();
    await createGeneratorPageSharing(deps).prepareCurrentOutputShare({
      title: "The Pass",
      summary,
      labels: ["adventure", "x".repeat(60)],
      content: "## Details\nA pass.",
    });

    const input = deps.createShare.mock.calls[0][0];
    expect(GeneratorShareCreateSchema.safeParse(input).success).toBe(true);
    const { description } = input.metadata;
    expect(description.length).toBeLessThanOrEqual(280);
    expect(description.endsWith("…")).toBe(true);
    expect(summary.startsWith(`${description.slice(0, -1)} `)).toBe(true);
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

  const prepared = await sharing.prepareCurrentOutputShare(
    {
      title: "Mara Venn",
      summary: "A watchful guide.",
      content: "Details.",
    },
    { isPublic: true },
  );

  expect(prepared).toMatchObject({
    url: "https://codexcryptica.com/share/share-public-1",
    isPublic: true,
    moderationStatus: "approved",
    generatorId: "npc",
  });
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

describe("adventure cover shares (#6072)", () => {
  const harbourDocument = {
    title: "The Drowned Lantern",
    summary: "A smuggling ring hides under the harbour.",
    labels: ["adventure"],
    visualCues: ["fog-bound harbour quays", "moonlit docks"],
    content: "## Overview\nA harbour mystery.",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    "adventure-generator",
    "adventure-idea-generator",
    "one-shot-adventure-generator",
  ])(
    "%s stores the location illustration and uses its display URL as the share image",
    async (slug) => {
      const deps = createDeps();
      deps.getGeneratorType = () => slug;
      await createGeneratorPageSharing(deps).prepareCurrentOutputShare(
        harbourDocument,
      );
      const input = deps.createShare.mock.calls[0][0];
      const asset = seedArtwork.find((a) => a.id === "loc-fantasy-harbour-01")!;
      expect(input.generatorId).toBe(slug);
      expect(input.metadata.illustrationId).toBe("loc-fantasy-harbour-01");
      expect(input.metadata.imageUrl).toBe(asset.variants.display.url);
      expect(input.metadata.imageWidth).toBe(asset.variants.display.width);
      expect(input.metadata.imageHeight).toBe(asset.variants.display.height);
      expect(input.metadata.portraitUrl).toBeUndefined();
      expect(input.metadata.portraitAlt).toBeUndefined();
    },
  );

  it("keeps the default OG image when the matched cover URL is not allowed", async () => {
    const forged = seedArtwork.map((asset) =>
      asset.id === "loc-fantasy-harbour-01"
        ? {
            ...asset,
            variants: {
              ...asset.variants,
              display: {
                ...asset.variants.display,
                url: "https://evil.example/harbour.webp",
              },
            },
          }
        : asset,
    );
    vi.spyOn(defaultArtworkCatalogue, "get").mockResolvedValue(forged);
    const deps = createDeps();
    deps.getGeneratorType = () => "adventure-generator";
    await createGeneratorPageSharing(deps).prepareCurrentOutputShare(
      harbourDocument,
    );
    const metadata = deps.createShare.mock.calls[0][0].metadata;
    expect(metadata.illustrationId).toBe("loc-fantasy-harbour-01");
    expect(metadata.imageUrl).toBe(
      "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
    );
    expect(metadata.imageWidth).toBeUndefined();
    expect(metadata.portraitUrl).toBeUndefined();
  });

  it("uses a fallback atmosphere cover as the share image when nothing matches (#6092)", async () => {
    const deps = createDeps();
    deps.getGeneratorType = () => "adventure-generator";
    await createGeneratorPageSharing(deps).prepareCurrentOutputShare({
      title: "Quiet Errand",
      content: "A short errand.",
    });
    const metadata = deps.createShare.mock.calls[0][0].metadata;
    const cover = seedArtwork.find((a) => a.id === metadata.illustrationId);
    expect(cover?.type).toBe("atmosphere");
    expect(metadata.imageUrl).toBe(cover!.variants.display.url);
    expect(metadata.imageWidth).toBe(cover!.variants.display.width);
  });

  it("keeps the default OG image for an adventure when the catalogue has no cover at all", async () => {
    vi.spyOn(defaultArtworkCatalogue, "get").mockResolvedValue(
      seedArtwork.filter(
        (a) => a.type !== "atmosphere" && a.type !== "location",
      ),
    );
    const deps = createDeps();
    deps.getGeneratorType = () => "adventure-generator";
    await createGeneratorPageSharing(deps).prepareCurrentOutputShare({
      title: "Quiet Errand",
      content: "A short errand.",
    });
    const metadata = deps.createShare.mock.calls[0][0].metadata;
    expect(metadata.imageUrl).toBe(
      "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
    );
  });

  it("uses cover art on the session hub share path for adventure pages too", async () => {
    const deps = createDeps();
    deps.getGeneratorType = () => "adventure-idea-generator";
    await createGeneratorPageSharing(deps).prepareSessionEntityShare({
      id: "loc-1",
      type: "location",
      title: "Old Quays",
      summary: "Fog over the water.",
      labels: ["harbour"],
      content: "Fog over the water.",
      lore: "",
    } as never);
    const metadata = deps.createShare.mock.calls[0][0].metadata;
    expect(metadata.illustrationId).toBe("loc-fantasy-harbour-01");
    expect(metadata.imageUrl).toMatch(
      /^https:\/\/assets\.codexcryptica\.com\/adventure-artwork\/loc-fantasy-harbour-01-display-/,
    );
    expect(metadata.portraitUrl).toBeUndefined();
  });

  it("leaves non-adventure location shares on the default OG image", async () => {
    const deps = createDeps();
    deps.getGeneratorType = () => "settlement";
    await createGeneratorPageSharing(deps).prepareCurrentOutputShare(
      harbourDocument,
    );
    const metadata = deps.createShare.mock.calls[0][0].metadata;
    expect(metadata.illustrationId).toMatch(/^loc-/);
    expect(metadata.imageUrl).toBe(
      "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
    );
    expect(metadata.imageWidth).toBeUndefined();
  });

  it("uses a fallback atmosphere cover and respects disallowed URLs for one-shot-adventure-generator", async () => {
    const deps = createDeps();
    deps.getGeneratorType = () => "one-shot-adventure-generator";
    await createGeneratorPageSharing(deps).prepareCurrentOutputShare({
      title: "Quiet One-Shot",
      content: "A short session.",
    });
    const fallbackMeta = deps.createShare.mock.calls[0][0].metadata;
    const cover = seedArtwork.find((a) => a.id === fallbackMeta.illustrationId);
    expect(cover?.type).toBe("atmosphere");
    expect(fallbackMeta.imageUrl).toBe(cover!.variants.display.url);
    expect(fallbackMeta.portraitUrl).toBeUndefined();

    const forged = seedArtwork.map((asset) =>
      asset.id === "loc-fantasy-harbour-01"
        ? {
            ...asset,
            variants: {
              ...asset.variants,
              display: {
                ...asset.variants.display,
                url: "https://evil.example/harbour.webp",
              },
            },
          }
        : asset,
    );
    vi.spyOn(defaultArtworkCatalogue, "get").mockResolvedValue(forged);
    await createGeneratorPageSharing(deps).prepareCurrentOutputShare(
      harbourDocument,
    );
    const blockedMeta = deps.createShare.mock.calls[1][0].metadata;
    expect(blockedMeta.illustrationId).toBe("loc-fantasy-harbour-01");
    expect(blockedMeta.imageUrl).toBe(
      "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
    );
    expect(blockedMeta.portraitUrl).toBeUndefined();
  });

  it("keeps NPC shares on the portrait path", async () => {
    const deps = createDeps();
    await createGeneratorPageSharing(deps).prepareCurrentOutputShare({
      title: "Mara Venn",
      labels: ["npc"],
      visualCues: ["female", "ranger", "young"],
      type: "character",
      content: "A watchful guide.",
    });
    const metadata = deps.createShare.mock.calls[0][0].metadata;
    expect(metadata.illustrationId).toBe("npc-fantasy-traveller-02");
    expect(metadata.portraitUrl).toBe(metadata.imageUrl);
    expect(metadata.portraitUrl).toMatch(/adventure-artwork\/npc-/);
  });
});
