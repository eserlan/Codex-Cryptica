import { describe, expect, it } from "vitest";
import { parseCatalogue, type ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  computeArtworkVocabularyFingerprint,
  effectiveArtworkAssets,
  fitsCatalogue,
  getBundledArtworkVocabulary,
  parseArtworkVocabulary,
  withReleaseAssets,
} from "../src/vocabulary";
import { compiled, release } from "./release-fixtures";

/** A copy of a seed portrait under a new id, as the studio would add it. */
function newAsset(id = "npc-fantasy-rogue-99"): ArtworkAsset {
  const base = seedArtwork.find((asset) => asset.type === "npc")!;
  return { ...structuredClone(base), id };
}

const build = (assets: ArtworkAsset[], tags: never[] = []) =>
  buildArtworkRelease({
    bundled: BUNDLED_ARTWORK_VOCABULARY,
    words: [],
    tags,
    seed: seedArtwork,
    assets,
    release: 1,
  });

describe("release assets", () => {
  it("keeps the fingerprint of a release that adds no assets", async () => {
    const plain = await release();
    const withEmpty = await release((doc) => {
      doc.assets = [];
    });
    expect(withEmpty.fingerprint).toBe(plain.fingerprint);
    const { assets: _none, ...withoutField } = withEmpty;
    expect(await computeArtworkVocabularyFingerprint(withoutField)).toBe(
      plain.fingerprint,
    );
  });

  it("changes the fingerprint when an asset is added", async () => {
    const plain = await release();
    const added = await release((doc) => {
      doc.assets = [newAsset()];
    });
    expect(added.fingerprint).not.toBe(plain.fingerprint);
  });

  it("adds the release's assets to the effective catalogue", async () => {
    const doc = await release((doc) => {
      doc.assets = [newAsset()];
    });
    const vocabulary = compiled(doc);
    const assets = effectiveArtworkAssets(seedArtwork, vocabulary);
    expect(assets).toHaveLength(seedArtwork.length + 1);
    expect(assets.at(-1)?.id).toBe("npc-fantasy-rogue-99");
    expect(fitsCatalogue(seedArtwork, vocabulary)).toBe(true);
  });

  it("lets the seed win when a release asset reuses a seed id", async () => {
    const taken = seedArtwork[0]!;
    const doc = await release((doc) => {
      doc.assets = [{ ...structuredClone(taken), alt: "Replaced." }];
    });
    const assets = withReleaseAssets(seedArtwork, compiled(doc));
    expect(assets).toHaveLength(seedArtwork.length);
    expect(assets.find((a) => a.id === taken.id)?.alt).toBe(taken.alt);
  });

  it("never adds assets under the bundled vocabulary", () => {
    expect(
      effectiveArtworkAssets(seedArtwork, getBundledArtworkVocabulary()),
    ).toBe(seedArtwork);
  });

  it("does not fit when an added asset is not a valid catalogue entry", async () => {
    const doc = await release((doc) => {
      doc.assets = [{ ...newAsset(), primaryCues: ["not-a-word"] }];
    });
    expect(fitsCatalogue(seedArtwork, compiled(doc))).toBe(false);
  });

  it("refuses a document that adds the same asset twice", async () => {
    const doc = await release((doc) => {
      doc.assets = [newAsset(), newAsset()];
    });
    const parsed = await parseArtworkVocabulary(doc, {
      baseline: BUNDLED_ARTWORK_VOCABULARY,
    });
    expect(parsed).toEqual({
      ok: false,
      issues: ['Asset "npc-fantasy-rogue-99" is added twice'],
    });
  });

  it("parses a signed release that adds an asset", async () => {
    const doc = await release((doc) => {
      doc.assets = [newAsset()];
    });
    const parsed = await parseArtworkVocabulary(
      JSON.parse(JSON.stringify(doc)),
      { baseline: BUNDLED_ARTWORK_VOCABULARY },
    );
    expect(parsed.ok).toBe(true);
  });

  it("holds a seed of 138 plus a full release within the catalogue budget", () => {
    const added = Array.from({ length: 300 }, (_, i) =>
      newAsset(`npc-fantasy-rogue-${String(i + 100)}`),
    );
    expect(parseCatalogue([...seedArtwork, ...added])).toHaveLength(
      seedArtwork.length + 300,
    );
  });
});

describe("buildArtworkRelease with added assets", () => {
  it("puts the added assets in the document, sorted by id", async () => {
    const { document, issues } = await build([
      newAsset("npc-fantasy-rogue-99"),
      newAsset("npc-fantasy-rogue-98"),
    ]);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(document.assets?.map((a) => a.id)).toEqual([
      "npc-fantasy-rogue-98",
      "npc-fantasy-rogue-99",
    ]);
  });

  it("refuses more added assets than one release may carry", async () => {
    const many = Array.from({ length: 301 }, (_, i) =>
      newAsset(`npc-fantasy-rogue-${String(i + 100)}`),
    );
    const { issues } = await build(many);
    expect(issues.map((i) => i.code)).toContain("too-large");
  });

  it("leaves the field out when nothing is added", async () => {
    const { document } = await build([]);
    expect("assets" in document).toBe(false);
  });

  it("refuses an id the seed already uses", async () => {
    const { issues } = await build([newAsset(seedArtwork[0]!.id)]);
    expect(issues.map((i) => i.code)).toContain("asset-exists");
  });

  it("names the added asset that is not a valid entry", async () => {
    const { issues } = await build([
      { ...newAsset(), primaryCues: ["not-a-word"] },
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: "asset-invalid",
        target: "asset:npc-fantasy-rogue-99",
        severity: "error",
      }),
    );
  });

  it("applies a tag override to an added asset", async () => {
    const asset = newAsset();
    const { document, issues } = await buildArtworkRelease({
      bundled: BUNDLED_ARTWORK_VOCABULARY,
      words: [],
      tags: [
        {
          assetId: asset.id,
          version: asset.version,
          tags: {
            primaryCues: [...asset.primaryCues],
            settingCues: [],
            moodCues: ["quiet"],
            timeCues: [],
            excludes: [],
            demographicCues: [...(asset.demographicCues ?? [])],
          },
        },
      ],
      seed: seedArtwork,
      assets: [asset],
      release: 1,
    });
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    const effective = effectiveArtworkAssets(seedArtwork, compiled(document));
    expect(effective.find((a) => a.id === asset.id)?.moodCues).toEqual([
      "quiet",
    ]);
  });
});
