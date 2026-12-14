import { afterEach, describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import { parseCatalogue, type ArtworkAsset } from "../src/catalogue";
import { matchArtworkWithEvidence } from "../src/matching";
import { partitionVisualCues } from "../src/visual-cues";
import {
  classifiedPublicCues,
  ARTWORK_MATCHER_VERSION,
} from "../src/demand-telemetry";
import {
  effectiveArtworkAssets,
  resetActiveArtworkVocabulary,
  withArtworkVocabulary,
} from "../src/vocabulary";
import { compiled, scarredRelease } from "./release-fixtures";

afterEach(() => resetActiveArtworkVocabulary());

const guards = ["npc-fantasy-guard-01", "npc-fantasy-guard-03"];
const query = (featureCues: string[] = []) => ({
  type: "npc" as const,
  genre: "fantasy" as const,
  primaryCues: ["guard", ...featureCues],
});

describe("the feature facet", () => {
  it("prefers the tagged of two otherwise equal portraits", async () => {
    const vocabulary = compiled(await scarredRelease(["npc-fantasy-guard-03"]));
    withArtworkVocabulary(vocabulary, () => {
      const assets = effectiveArtworkAssets(seedArtwork, vocabulary).filter(
        (a) => guards.includes(a.id),
      );
      // Without the word, the earlier id wins the tie.
      expect(matchArtworkWithEvidence(assets, query())?.asset.id).toBe(
        guards[0],
      );
      const hit = matchArtworkWithEvidence(assets, query(["scarred"]));
      expect(hit?.asset.id).toBe(guards[1]);
      expect(hit?.evidence.matchedFeature).toEqual(["scarred"]);
    });
  });

  it("never beats a role match and never changes coverage or outcome", async () => {
    const vocabulary = compiled(await scarredRelease(["npc-fantasy-guard-03"]));
    withArtworkVocabulary(vocabulary, () => {
      const assets = effectiveArtworkAssets(seedArtwork, vocabulary).filter(
        (a) => a.type === "npc" && a.genres.includes("fantasy"),
      );
      const wanted = matchArtworkWithEvidence(assets, {
        ...query(),
        primaryCues: ["merchant", "scarred"],
      });
      expect(wanted?.asset.primaryCues).toContain("merchant");
      const plain = matchArtworkWithEvidence(assets, query())!.evidence;
      const withFeature = matchArtworkWithEvidence(
        assets.filter((a) => a.id === "npc-fantasy-guard-01"),
        query(["scarred"]),
      )!.evidence;
      // An asset without the feature is not "missing" anything for it.
      expect(withFeature.coverage).toBe(plain.coverage);
      expect(withFeature.missingPrimary).toEqual(plain.missingPrimary);
      expect(withFeature.matchedFeature).toEqual([]);
    });
  });

  it("ignores feature words for non-NPC subjects and without a release", async () => {
    expect(partitionVisualCues("npc", ["guard", "scarred"])).not.toHaveProperty(
      "featureCues",
    );
    const vocabulary = compiled(await scarredRelease());
    withArtworkVocabulary(vocabulary, () => {
      expect(
        partitionVisualCues("npc", ["guard", "scarred"]).featureCues,
      ).toEqual(["scarred"]);
      expect(
        partitionVisualCues("location", ["forest", "scarred"]),
      ).not.toHaveProperty("featureCues");
    });
  });

  it("reports feature words in demand cues for NPCs only", async () => {
    const vocabulary = compiled(await scarredRelease());
    withArtworkVocabulary(vocabulary, () => {
      expect(classifiedPublicCues("npc", ["guard", "scarred"])).toEqual([
        "guard",
        "scarred",
      ]);
      expect(classifiedPublicCues("location", ["forest", "scarred"])).toEqual([
        "forest",
      ]);
    });
    // Words outside the reviewed vocabulary are still never sent.
    expect(classifiedPublicCues("npc", ["guard", "scarred"])).toEqual([
      "guard",
    ]);
  });

  it("is matcher version 12", () => expect(ARTWORK_MATCHER_VERSION).toBe(12));
});

describe("catalogue featureCues", () => {
  const npc = (): ArtworkAsset => ({
    ...structuredClone(seedArtwork.find((a) => a.id === guards[0])!),
    featureCues: ["scarred"],
  });

  it("accepts a feature on an NPC and counts it in the cue cap", async () => {
    const vocabulary = compiled(await scarredRelease());
    withArtworkVocabulary(vocabulary, () => {
      expect(parseCatalogue([npc()])).toHaveLength(1);
      const crowded = npc();
      crowded.excludes = Array.from({ length: 24 }, () => "forest");
      expect(() => parseCatalogue([crowded])).toThrow();
    });
  });

  it("refuses features on a non-NPC, unknown words, too many and misplaced words", async () => {
    const vocabulary = compiled(await scarredRelease());
    withArtworkVocabulary(vocabulary, () => {
      const place = {
        ...structuredClone(seedArtwork.find((a) => a.type === "location")!),
        featureCues: ["scarred"],
      };
      expect(() => parseCatalogue([place])).toThrow();
      expect(() =>
        parseCatalogue([{ ...npc(), featureCues: ["forest"] }]),
      ).toThrow();
      expect(() =>
        parseCatalogue([
          { ...npc(), featureCues: ["a1", "a2", "a3", "a4", "a5"] },
        ]),
      ).toThrow();
      expect(() =>
        parseCatalogue([{ ...npc(), moodCues: ["scarred"] }]),
      ).toThrow();
    });
    // Under the bundled vocabulary the word does not exist.
    expect(() => parseCatalogue([npc()])).toThrow();
  });
});
