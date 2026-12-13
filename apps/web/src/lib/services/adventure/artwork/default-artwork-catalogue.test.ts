import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  compileArtworkVocabulary,
  getBundledArtworkVocabulary,
  resetActiveArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { validateDemandCatalogue } from "@codex/adventure-artwork-engine/demand";

const resolve = vi.hoisted(() => vi.fn());
vi.mock("./artwork-vocabulary-loader", () => ({
  artworkVocabularyLoader: { resolve },
}));

afterEach(() => {
  resolve.mockReset();
  resetActiveArtworkVocabulary();
  vi.resetModules();
});

const guard = seedArtwork.find((a) => a.id === "npc-fantasy-guard-03")!;
async function scarred() {
  const { document, issues } = await buildArtworkRelease({
    bundled: BUNDLED_ARTWORK_VOCABULARY,
    words: [
      {
        word: "scarred",
        facets: ["feature"],
        synonyms: [],
        status: "active",
        origin: "admin",
        seq: 1,
      },
    ],
    tags: [
      {
        assetId: guard.id,
        version: guard.version,
        tags: { ...guard, featureCues: ["scarred"] },
      },
    ],
    seed: seedArtwork,
    release: 1,
  });
  expect(issues).toEqual([]);
  return compileArtworkVocabulary(document);
}

async function load() {
  const { defaultArtworkCatalogue } =
    await import("./default-artwork-catalogue");
  return defaultArtworkCatalogue;
}

/** A release that adds one studio portrait to the catalogue. */
async function withNewPortrait() {
  const asset = {
    ...structuredClone(guard),
    id: "npc-fantasy-rogue-99",
    alt: "A dwarf rogue.",
  };
  const { document, issues } = await buildArtworkRelease({
    bundled: BUNDLED_ARTWORK_VOCABULARY,
    words: [],
    tags: [],
    seed: seedArtwork,
    assets: [asset],
    release: 2,
  });
  expect(issues).toEqual([]);
  return compileArtworkVocabulary(document);
}

describe("default artwork catalogue", () => {
  it("adds a release's new artwork without changing the seed's version", async () => {
    const vocabulary = await withNewPortrait();
    resolve.mockImplementation(async (options) => {
      expect(options.validate(vocabulary)).toBe(true);
      const { setActiveArtworkVocabulary } =
        await import("@codex/adventure-artwork-engine/vocabulary");
      setActiveArtworkVocabulary(vocabulary);
      return { source: "remote", vocabulary };
    });
    const catalogue = await load();
    const assets = await catalogue.get();
    expect(assets).toHaveLength(seedArtwork.length + 1);
    const ready = await catalogue.readiness();
    const plain = await validateDemandCatalogue(seedArtwork);
    if (plain.status !== "ready" || ready?.status !== "ready")
      throw new Error("not ready");
    expect(ready.publicAssetIds.has("npc-fantasy-rogue-99")).toBe(true);
    expect(ready.catalogueVersion).toBe(plain.catalogueVersion);
  });

  it("carries the release's tag overrides and the seed's version", async () => {
    const vocabulary = await scarred();
    resolve.mockImplementation(async (options) => {
      expect(options.validate(vocabulary)).toBe(true);
      // Mirror the loader: the chosen release is active while the seed parses.
      const { setActiveArtworkVocabulary } =
        await import("@codex/adventure-artwork-engine/vocabulary");
      setActiveArtworkVocabulary(vocabulary);
      return { source: "remote", vocabulary };
    });
    const catalogue = await load();
    const assets = await catalogue.get();
    expect(assets?.find((a) => a.id === guard.id)?.featureCues).toEqual([
      "scarred",
    ]);
    const plain = await validateDemandCatalogue(seedArtwork);
    const ready = await catalogue.readiness();
    if (plain.status !== "ready" || ready?.status !== "ready")
      throw new Error("not ready");
    expect(ready.catalogueVersion).toBe(plain.catalogueVersion);
    expect(ready.vocabularyVersion).toBe(vocabulary.fingerprint);
  });

  it("is the bare seed under the bundled vocabulary", async () => {
    resolve.mockResolvedValue({
      source: "bundled",
      vocabulary: getBundledArtworkVocabulary(),
    });
    const catalogue = await load();
    const assets = await catalogue.get();
    expect(assets?.find((a) => a.id === guard.id)?.featureCues).toBeUndefined();
    const ready = await catalogue.readiness();
    expect(ready?.status === "ready" && ready.vocabularyVersion).toBeFalsy();
  });

  it("asks the loader to refuse a release that does not fit the seed", async () => {
    const vocabulary = await scarred();
    let fits = true;
    resolve.mockImplementation(async (options) => {
      fits = options.validate(vocabulary);
      return { source: "bundled", vocabulary: getBundledArtworkVocabulary() };
    });
    await (await load()).get();
    expect(fits).toBe(true);
    // A release that gives a location a feature is not a valid catalogue.
    const location = seedArtwork.find((a) => a.type === "location")!;
    const { document } = await buildArtworkRelease({
      bundled: BUNDLED_ARTWORK_VOCABULARY,
      words: [
        {
          word: "scarred",
          facets: ["feature"],
          synonyms: [],
          status: "active",
          origin: "admin",
          seq: 1,
        },
      ],
      tags: [
        {
          assetId: location.id,
          version: location.version,
          tags: { ...location, featureCues: ["scarred"] },
        },
      ],
      seed: seedArtwork,
      release: 2,
    });
    resolve.mockImplementation(async (options) => {
      fits = options.validate(compileArtworkVocabulary(document));
      return { source: "bundled", vocabulary: getBundledArtworkVocabulary() };
    });
    vi.resetModules();
    await (await load()).get();
    expect(fits).toBe(false);
  });

  it("includes release-added assets while keeping catalogueVersion pinned to the seed", async () => {
    const addedAsset = {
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
    const { document, issues } = await buildArtworkRelease({
      bundled: BUNDLED_ARTWORK_VOCABULARY,
      words: [],
      tags: [],
      assets: [addedAsset],
      seed: seedArtwork,
      release: 2,
    });
    expect(issues).toEqual([]);
    const vocabulary = compileArtworkVocabulary(document);
    resolve.mockImplementation(async (options) => {
      expect(options.validate(vocabulary)).toBe(true);
      const { setActiveArtworkVocabulary } =
        await import("@codex/adventure-artwork-engine/vocabulary");
      setActiveArtworkVocabulary(vocabulary);
      return { source: "remote", vocabulary };
    });

    const catalogue = await load();
    const assets = await catalogue.get();
    expect(assets?.some((a) => a.id === addedAsset.id)).toBe(true);
    const plain = await validateDemandCatalogue(seedArtwork);
    const ready = await catalogue.readiness();
    if (plain.status !== "ready" || ready?.status !== "ready")
      throw new Error("not ready");
    expect(ready.catalogueVersion).toBe(plain.catalogueVersion);
    expect(ready.vocabularyVersion).toBe(vocabulary.fingerprint);
    expect(ready.publicAssetIds.has(addedAsset.id)).toBe(true);
  });
});
