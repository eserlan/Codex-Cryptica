import { afterEach, describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import { readyArtworkCatalogue } from "../src/demand-catalogue";
import {
  applyArtworkTagOverrides,
  effectiveArtworkAssets,
  fitsCatalogue,
  getBundledArtworkVocabulary,
  resetActiveArtworkVocabulary,
} from "../src/vocabulary";
import { compiled, release, scarredRelease, tagsOf } from "./release-fixtures";

afterEach(() => resetActiveArtworkVocabulary());
const byId = (assets: readonly { id: string }[], id: string) =>
  assets.find((a) => a.id === id) as (typeof seedArtwork)[number];

describe("tag overrides", () => {
  it("applies an override by id and version without mutating the seed", async () => {
    const before = JSON.stringify(seedArtwork);
    const vocabulary = compiled(await scarredRelease(["npc-fantasy-guard-03"]));
    const { assets, stale } = applyArtworkTagOverrides(seedArtwork, vocabulary);
    expect(byId(assets, "npc-fantasy-guard-03").featureCues).toEqual([
      "scarred",
    ]);
    expect(byId(assets, "npc-fantasy-guard-01").featureCues).toBeUndefined();
    expect(stale).toEqual([]);
    expect(JSON.stringify(seedArtwork)).toBe(before);
    expect(
      byId(seedArtwork, "npc-fantasy-guard-03").featureCues,
    ).toBeUndefined();
  });

  it("skips and reports an override for another version or a missing asset", async () => {
    const old = await release((d) => {
      d.assetTags = [
        {
          ...tagsOf("npc-fantasy-guard-01", (t) => t.moodCues.push("ominous")),
          version: 99,
        },
        { ...tagsOf("npc-fantasy-guard-03"), id: "npc-gone-01" },
      ];
    });
    const { assets, stale } = applyArtworkTagOverrides(
      seedArtwork,
      compiled(old),
    );
    expect(stale.map((s) => s.id).sort()).toEqual([
      "npc-fantasy-guard-01",
      "npc-gone-01",
    ]);
    expect(byId(assets, "npc-fantasy-guard-01").moodCues).toEqual(
      byId(seedArtwork, "npc-fantasy-guard-01").moodCues,
    );
  });

  it("normalises renamed and retired words on a seed asset with no override", async () => {
    const doc = await release((d) => {
      // `tavern` is renamed to `inn-house`, `ruins` is retired.
      const tavern = d.entries.find((e) => e.word === "tavern")!;
      tavern.word = "inn-house";
      tavern.synonyms.push("tavern");
      d.entries = d.entries.filter((e) => e.word !== "ruins");
      d.retired = ["ruins"];
    });
    const vocabulary = compiled(doc);
    const { assets } = applyArtworkTagOverrides(seedArtwork, vocabulary);
    const all = assets.flatMap((a) => [...a.primaryCues, ...a.settingCues]);
    expect(all).toContain("inn-house");
    expect(all).not.toContain("tavern");
    expect(all).not.toContain("ruins");
  });

  it("leaves the catalogue untouched under the bundled vocabulary", () => {
    const bundled = getBundledArtworkVocabulary();
    expect(effectiveArtworkAssets(seedArtwork, bundled)).toBe(seedArtwork);
  });

  it("memoises per vocabulary", async () => {
    const vocabulary = compiled(await scarredRelease());
    expect(effectiveArtworkAssets(seedArtwork, vocabulary)).toBe(
      effectiveArtworkAssets(seedArtwork, vocabulary),
    );
  });
});

describe("fitsCatalogue", () => {
  it("is true for a release that parses with the seed", async () => {
    expect(fitsCatalogue(seedArtwork, compiled(await scarredRelease()))).toBe(
      true,
    );
  });

  it("is false when an override gives a location a feature", async () => {
    const location = seedArtwork.find((a) => a.type === "location")!;
    const bad = await release((d) => {
      d.entries.push({ word: "scarred", facets: ["feature"], synonyms: [] });
      d.assetTags = [
        tagsOf(location.id, (t) => {
          t.featureCues = ["scarred"];
        }),
      ];
    });
    expect(fitsCatalogue(seedArtwork, compiled(bad))).toBe(false);
  });
});

describe("readiness", () => {
  it("fingerprints the seed whatever the overrides", async () => {
    const plain = await readyArtworkCatalogue(seedArtwork);
    const vocabulary = compiled(await scarredRelease());
    const effective = effectiveArtworkAssets(seedArtwork, vocabulary);
    const withTags = await readyArtworkCatalogue(
      effective,
      vocabulary.fingerprint,
      seedArtwork,
    );
    if (plain.status !== "ready" || withTags.status !== "ready")
      throw new Error("not ready");
    expect(withTags.catalogueVersion).toBe(plain.catalogueVersion);
    expect(withTags.vocabularyVersion).toBe(vocabulary.fingerprint);
    expect(
      withTags.publicAssets?.get("npc-fantasy-guard-03")?.featureCues,
    ).toEqual(["scarred"]);
    // Without the third argument the effective assets would change the version.
    const naive = await readyArtworkCatalogue(effective);
    if (naive.status !== "ready") throw new Error("not ready");
    expect(naive.catalogueVersion).not.toBe(plain.catalogueVersion);
  });
});
