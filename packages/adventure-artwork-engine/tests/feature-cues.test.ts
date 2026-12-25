import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import { parseCatalogue, type ArtworkAsset } from "../src/catalogue";
import { matchArtworkWithEvidence } from "../src/matching";
import { partitionVisualCues } from "../src/visual-cues";

const guards = ["npc-fantasy-guard-01", "npc-fantasy-guard-03"];
const withScarredGuard03 = (): ArtworkAsset[] =>
  seedArtwork.map((asset) =>
    asset.id === guards[1]
      ? { ...structuredClone(asset), featureCues: ["scarred"] }
      : asset,
  );
const query = (featureCues: string[] = []) => ({
  type: "npc" as const,
  genre: "fantasy" as const,
  primaryCues: ["guard", ...featureCues],
});

describe("the feature facet", () => {
  it("prefers the tagged of two otherwise equal portraits", () => {
    const assets = withScarredGuard03().filter((a) => guards.includes(a.id));
    // Without the cue, the earlier id wins the tie.
    expect(matchArtworkWithEvidence(assets, query())?.asset.id).toBe(guards[0]);
    const hit = matchArtworkWithEvidence(assets, query(["scarred"]));
    expect(hit?.asset.id).toBe(guards[1]);
    expect(hit?.evidence.matchedFeature).toEqual(["scarred"]);
  });

  it("never beats a role match and never changes coverage or outcome", () => {
    const assets = withScarredGuard03().filter(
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

  it("extracts feature cues for NPC subjects and ignores them on non-NPCs", () => {
    expect(
      partitionVisualCues("npc", ["guard", "scarred"]).featureCues,
    ).toEqual(["scarred"]);
    expect(
      partitionVisualCues("location", ["forest", "scarred"]),
    ).not.toHaveProperty("featureCues");
  });
});

describe("catalogue featureCues", () => {
  const npc = (): ArtworkAsset => ({
    ...structuredClone(seedArtwork.find((a) => a.id === guards[0])!),
    featureCues: ["scarred"],
  });

  it("accepts known and open kebab-case features on an NPC and counts them in the cue cap", () => {
    expect(parseCatalogue([npc()])).toHaveLength(1);
    expect(
      parseCatalogue([{ ...npc(), featureCues: ["cybernetic-arm"] }]),
    ).toHaveLength(1);
    const crowded = npc();
    crowded.excludes = Array.from({ length: 40 }, (_, i) => `mark-${i}`);
    expect(() => parseCatalogue([crowded])).toThrow();
  });

  it("refuses features on a non-NPC, non-feature known cues, too many and misplaced words", () => {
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
        {
          ...npc(),
          featureCues: ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9"],
        },
      ]),
    ).toThrow();
    expect(() =>
      parseCatalogue([{ ...npc(), moodCues: ["scarred"] }]),
    ).toThrow();
  });
});
