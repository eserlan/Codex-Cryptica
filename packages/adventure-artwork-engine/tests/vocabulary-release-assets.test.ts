import { afterEach, describe, expect, it } from "vitest";
import { parseCatalogue, type ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import { readyArtworkCatalogue } from "../src/demand-catalogue";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  MAX_RELEASE_ASSETS,
  MAX_VOCABULARY_DOCUMENT_BYTES,
  artworkWordUsage,
  buildArtworkRelease,
  compileArtworkVocabulary,
  computeArtworkVocabularyFingerprint,
  effectiveArtworkAssets,
  fitsCatalogue,
  parseArtworkVocabulary,
  resetActiveArtworkVocabulary,
  type ArtworkWordRow,
} from "../src/vocabulary";

afterEach(() => resetActiveArtworkVocabulary());

const bundled = BUNDLED_ARTWORK_VOCABULARY;

function makeNpcAsset(
  id: string,
  overrides: Partial<ArtworkAsset> = {},
): ArtworkAsset {
  return {
    id,
    version: 1,
    type: "npc",
    genres: ["fantasy"],
    primaryCues: ["human", "noble"],
    settingCues: ["city"],
    moodCues: ["ominous"],
    timeCues: [],
    demographicCues: ["female", "adult"],
    excludes: [],
    alt: "Portrait of a fantasy noble.",
    variants: {
      preview: {
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-preview-1234567890ab.webp`,
        mime: "image/webp",
        width: 240,
        height: 320,
        bytes: 12000,
        sha256: "a".repeat(64),
      },
      display: {
        url: `https://assets.codexcryptica.com/adventure-artwork/${id}-display-1234567890ab.webp`,
        mime: "image/webp",
        width: 768,
        height: 1024,
        bytes: 95000,
        sha256: "b".repeat(64),
      },
    },
    origin: "team-generated-ai",
    provenance: {
      tool: "OpenAI image generation",
      model: "gpt-image-2",
      generatedAt: "2026-12-13",
      prompt: "Painterly tabletop RPG character illustration: human noble.",
      creator: "Codex Cryptica Team",
      distributionBasis: "First-party team-generated artwork",
      referencePermissions: "None required",
      attribution: "Codex Cryptica Team (AI-assisted)",
    },
    review: {
      status: "approved",
      reviewer: "Codex Cryptica Team",
      date: "2026-12-13",
      notes: "Reviewed in the admin artwork console.",
    },
    ...overrides,
  };
}

describe("runtime catalogue release assets", () => {
  it("keeps the exact fingerprint when no assets are added", async () => {
    const withoutAssets = await buildArtworkRelease({
      bundled,
      words: [],
      tags: [],
      seed: seedArtwork,
      release: 1,
    });
    const withEmptyAssets = await buildArtworkRelease({
      bundled,
      words: [],
      tags: [],
      seed: seedArtwork,
      assets: [],
      release: 2,
    });
    expect(withoutAssets.issues).toEqual([]);
    expect(withEmptyAssets.issues).toEqual([]);
    expect(withoutAssets.document.assets).toBeUndefined();
    expect(withEmptyAssets.document.assets).toBeUndefined();
    expect(withEmptyAssets.document.fingerprint).toBe(
      withoutAssets.document.fingerprint,
    );
    const sameWithEmptyArray = await computeArtworkVocabularyFingerprint({
      ...withoutAssets.document,
      assets: [],
    });
    expect(sameWithEmptyArray).toBe(withoutAssets.document.fingerprint);
  });

  it("adds assets to the release, validates them with new release words, and keeps seed catalogueVersion", async () => {
    const noble = makeNpcAsset("npc-fantasy-noble-99", {
      featureCues: ["scarred"],
    });
    const words: ArtworkWordRow[] = [
      {
        word: "scarred",
        facets: ["feature"],
        synonyms: [],
        status: "active",
        origin: "admin",
        seq: 1,
      },
    ];
    const built = await buildArtworkRelease({
      bundled,
      words,
      tags: [],
      seed: seedArtwork,
      assets: [noble],
      release: 3,
    });
    expect(built.issues).toEqual([]);
    expect(built.document.assets).toHaveLength(1);
    const parsed = await parseArtworkVocabulary(built.document, {
      baseline: bundled,
    });
    expect(parsed.ok).toBe(true);
    const compiled = compileArtworkVocabulary(built.document);
    expect(fitsCatalogue(seedArtwork, compiled)).toBe(true);

    const effective = effectiveArtworkAssets(seedArtwork, compiled);
    expect(effective).toHaveLength(seedArtwork.length + 1);
    expect(effective.find((a) => a.id === noble.id)?.featureCues).toEqual([
      "scarred",
    ]);

    const plainReady = await readyArtworkCatalogue(seedArtwork);
    const releaseReady = await readyArtworkCatalogue(
      effective,
      compiled.fingerprint,
      seedArtwork,
    );
    if (plainReady.status !== "ready" || releaseReady.status !== "ready")
      throw new Error("not ready");
    expect(releaseReady.catalogueVersion).toBe(plainReady.catalogueVersion);
    expect(releaseReady.publicAssetIds.has(noble.id)).toBe(true);
    expect(releaseReady.publicAssets?.get(noble.id)).toBeDefined();
  });

  it("ignores a release asset whose id is now in the seed (seed wins)", async () => {
    const existingSeed = seedArtwork.find((a) => a.type === "npc")!;
    const shadowed = makeNpcAsset(existingSeed.id, {
      alt: "Old runtime asset that should lose to seed.",
    });
    const extra = makeNpcAsset("npc-fantasy-noble-98");
    const built = await buildArtworkRelease({
      bundled,
      words: [],
      tags: [],
      seed: seedArtwork,
      assets: [extra],
      release: 4,
    });
    expect(built.issues).toEqual([]);
    const compiled = compileArtworkVocabulary({
      ...built.document,
      assets: [shadowed, extra],
    });
    const effective = effectiveArtworkAssets(seedArtwork, compiled);
    expect(effective).toHaveLength(seedArtwork.length + 1);
    expect(effective.find((a) => a.id === existingSeed.id)?.alt).toBe(
      existingSeed.alt,
    );
  });

  it("rejects added assets already in the seed, duplicates, invalid tags and bad variants", async () => {
    const existingSeed = seedArtwork.find((a) => a.type === "npc")!;
    const inSeed = await buildArtworkRelease({
      bundled,
      words: [],
      tags: [],
      seed: seedArtwork,
      assets: [makeNpcAsset(existingSeed.id)],
      release: 1,
    });
    expect(inSeed.issues.map((i) => i.code)).toContain("asset-in-seed");

    const dup = await buildArtworkRelease({
      bundled,
      words: [],
      tags: [],
      seed: seedArtwork,
      assets: [
        makeNpcAsset("npc-fantasy-noble-97"),
        makeNpcAsset("npc-fantasy-noble-97"),
      ],
      release: 1,
    });
    expect(dup.issues.map((i) => i.code)).toContain("asset-duplicate");

    const badFeature = await buildArtworkRelease({
      bundled,
      words: [],
      tags: [],
      seed: seedArtwork,
      assets: [
        makeNpcAsset("npc-fantasy-noble-96", {
          featureCues: ["forest"],
        }),
      ],
      release: 1,
    });
    expect(badFeature.issues.map((i) => i.code)).toContain("tag-field");

    const badDimensions = await buildArtworkRelease({
      bundled,
      words: [],
      tags: [],
      seed: seedArtwork,
      assets: [
        makeNpcAsset("npc-fantasy-noble-95", {
          variants: {
            ...makeNpcAsset("npc-fantasy-noble-95").variants,
            display: {
              ...makeNpcAsset("npc-fantasy-noble-95").variants.display,
              width: 1280,
              height: 720,
            },
          },
        }),
      ],
      release: 1,
    });
    expect(badDimensions.issues.map((i) => i.code)).toContain("asset-invalid");
  });

  it("applies tag overrides, word renames, word usage and ancestry guard to added assets", async () => {
    const tavernSynonyms = [
      ...(bundled.entries.find((e) => e.word === "tavern")?.synonyms ?? []),
    ];
    const noble = makeNpcAsset("npc-fantasy-noble-94", {
      primaryCues: ["elf", "noble"],
      settingCues: ["tavern"],
    });
    const built = await buildArtworkRelease({
      bundled,
      words: [
        {
          word: "tavern",
          facets: ["setting"],
          synonyms: tavernSynonyms,
          status: "renamed",
          renamedTo: "inn-house",
          keepOldAsSynonym: true,
          origin: "bundled",
          seq: 1,
        },
        {
          word: "elf",
          facets: ["ancestry"],
          synonyms: [],
          status: "retired",
          origin: "bundled",
          seq: 2,
        },
      ],
      tags: [
        {
          assetId: noble.id,
          version: noble.version,
          tags: {
            primaryCues: ["elf", "noble"],
            settingCues: ["inn-house"],
            moodCues: ["ominous"],
            timeCues: [],
            demographicCues: ["female", "adult"],
            excludes: [],
          },
        },
      ],
      seed: seedArtwork,
      assets: [noble],
      release: 5,
    });
    expect(built.issues.map((i) => i.code)).toContain("ancestry-in-use");

    const clean = await buildArtworkRelease({
      bundled,
      words: [
        {
          word: "tavern",
          facets: ["setting"],
          synonyms: tavernSynonyms,
          status: "renamed",
          renamedTo: "inn-house",
          keepOldAsSynonym: true,
          origin: "bundled",
          seq: 1,
        },
      ],
      tags: [
        {
          assetId: noble.id,
          version: noble.version,
          tags: {
            primaryCues: ["elf", "noble"],
            settingCues: ["inn-house"],
            moodCues: ["ominous"],
            timeCues: [],
            demographicCues: ["female", "adult"],
            excludes: [],
          },
        },
      ],
      seed: seedArtwork,
      assets: [noble],
      release: 6,
    });
    expect(clean.issues).toEqual([]);
    const effective = effectiveArtworkAssets(
      seedArtwork,
      compileArtworkVocabulary(clean.document),
    );
    const updated = effective.find((a) => a.id === noble.id)!;
    expect(updated.moodCues).toEqual(["ominous"]);
    expect(updated.settingCues).toEqual(["inn-house"]);

    const baseUsage = artworkWordUsage(seedArtwork, []).get("noble") ?? 0;
    const withAddedUsage =
      artworkWordUsage(seedArtwork, [], [noble]).get("noble") ?? 0;
    expect(withAddedUsage).toBe(baseUsage + 1);
  });

  it("raises catalogue budget to 600 assets / 1 MiB and release budget to 640 KiB / 300 assets", async () => {
    const many = Array.from({ length: 250 }, (_, index) =>
      makeNpcAsset(`npc-fantasy-noble-${String(index + 100)}`),
    );
    expect(parseCatalogue(many)).toHaveLength(250);

    const tooMany = Array.from({ length: 601 }, (_, index) =>
      makeNpcAsset(`npc-fantasy-noble-${String(index + 100)}`),
    );
    expect(() => parseCatalogue(tooMany)).toThrow();

    const overReleaseAssets = Array.from(
      { length: MAX_RELEASE_ASSETS + 1 },
      (_, index) => makeNpcAsset(`npc-fantasy-noble-${String(index + 100)}`),
    );
    const built = await buildArtworkRelease({
      bundled,
      words: [],
      tags: [],
      seed: seedArtwork,
      assets: overReleaseAssets,
      release: 7,
    });
    expect(built.issues.map((i) => i.code)).toContain("too-large");
    expect(MAX_VOCABULARY_DOCUMENT_BYTES).toBe(640 * 1024);
  });
});
