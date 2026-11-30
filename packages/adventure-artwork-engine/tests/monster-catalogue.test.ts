import { describe, expect, it } from "vitest";
import { parseCatalogue, type ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import {
  validClassifiedDemand,
  type ClassifiedArtworkDemand,
} from "../src/demand-telemetry";
import { matchArtwork } from "../src/matching";
import { collectionDigestInput, validateCollection } from "../src/collections";

const portrait = seedArtwork.find((a) => a.type === "npc")!;
const creature = (
  id: string,
  primaryCues: string[],
  options: Partial<ArtworkAsset> = {},
) =>
  ({
    ...portrait,
    id,
    type: "monster",
    primaryCues,
    settingCues: [],
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    excludes: [],
    ...options,
  }) as ArtworkAsset;

const wolf = creature("fixture-wolf", ["wolf", "beast", "medium", "quadruped"]);
const spider = creature("fixture-spider", [
  "spider",
  "beast",
  "giant",
  "many-legged",
]);
const generic = creature("fixture-beast", ["beast"]);

describe("monster catalogue contract", () => {
  it("parses approved synthetic monsters and the unchanged released catalogue", () => {
    expect(parseCatalogue([...seedArtwork, wolf, spider])).toHaveLength(
      seedArtwork.length + 2,
    );
  });

  it.each([
    { primaryCues: ["creature"] },
    { primaryCues: ["wolf", "spider"] },
    { primaryCues: ["wolf", "small", "giant"] },
    { primaryCues: ["merchant"] },
    { primaryCues: ["wolf"], demographicCues: ["female"] },
    { primaryCues: ["wolf"], settingCues: ["spider"] },
    {
      primaryCues: ["wolf"],
      variants: {
        ...wolf.variants,
        display: { ...wolf.variants.display, width: 1280 },
      },
    },
  ])("rejects malformed monster metadata %j", (patch) => {
    expect(() => parseCatalogue([{ ...wolf, ...patch }])).toThrow();
  });

  it("does not allow a creature cue to become an NPC role", () => {
    expect(() =>
      parseCatalogue([{ ...portrait, primaryCues: ["wolf"] }]),
    ).toThrow();
  });

  it("supports collection membership and digest without changing old manifests", async () => {
    const entries = [{ assetId: wolf.id, variant: "preview" as const }];
    const sha256 = async (bytes: Uint8Array) =>
      [
        ...new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            bytes as Uint8Array<ArrayBuffer>,
          ),
        ),
      ]
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
    const base = {
      id: "fixture-monsters",
      version: 1,
      title: "Monsters",
      coverage: "Test only",
      credits: ["Test"],
      entries,
      bytes: wolf.variants.preview.bytes,
    };
    const result = await validateCollection(
      { ...base, digest: await sha256(collectionDigestInput(base)) },
      [wolf],
      new Set(),
      sha256,
    );
    expect(result.missing).toEqual([wolf.variants.preview]);
  });
});

describe("monster matching", () => {
  const choose = (
    cues: string[],
    catalogue = [generic, wolf, spider],
    genre: "fantasy" | "horror" = "fantasy",
  ) =>
    matchArtwork(catalogue, { type: "monster", genre, primaryCues: cues })?.id;
  it("matches species and explicit required form and size", () => {
    expect(choose(["wolf", "medium", "quadruped"])).toBe(wolf.id);
    expect(choose(["giant spider", "many-legged"])).toBe(spider.id);
    expect(choose(["beast"])).toBe(generic.id);
  });
  it.each([
    ["wolf", [spider, generic]],
    ["giant spider", [creature("small-spider", ["spider", "small"])]],
    ["giant spider", [creature("unknown-size-spider", ["spider"])]],
    ["winged wolf", [wolf]],
    ["creature", [wolf, generic]],
    ["beast", [wolf, spider]],
  ] as const)(
    "abstains on insufficient or conflicting cues %s",
    (cue, catalogue) => {
      const cues = cue === "winged wolf" ? ["winged", "wolf"] : [cue];
      expect(choose(cues, [...catalogue])).toBeUndefined();
    },
  );
  it("never substitutes an NPC, withdrawn asset, or wrong-genre creature", () => {
    expect(choose(["wolf"], [portrait])).toBeUndefined();
    expect(choose(["wolf"], [{ ...wolf, withdrawn: true }])).toBeUndefined();
    expect(choose(["wolf"], [wolf], "horror")).toBeUndefined();
  });
});

it("admits only suitable reviewed creature catalogue claims on the classified protocol", () => {
  const claim: ClassifiedArtworkDemand = {
    type: "monster",
    genre: "fantasy",
    knownCues: ["medium", "quadruped", "wolf"],
    unmappedCues: [],
    demographicCues: [],
    matchedAssetId: wolf.id,
    catalogueVersion: "a".repeat(64),
    matcherVersion: 8,
    resolutionStatus: "catalogue-match",
    outcome: "exact",
    gap: "none",
    candidateQuality: "exact",
    selectionSource: "catalogue",
    selectedAssetType: "monster",
    displayStatus: "not-observed",
  };
  expect(validClassifiedDemand(claim, wolf)).toBe(true);
  expect(validClassifiedDemand({ ...claim, matcherVersion: 7 }, wolf)).toBe(
    false,
  );
  expect(
    validClassifiedDemand({ ...claim, knownCues: ["spider", "giant"] }, wolf),
  ).toBe(false);
  expect(
    validClassifiedDemand(
      { ...claim, matchedAssetId: portrait.id, selectedAssetType: "npc" },
      portrait,
    ),
  ).toBe(false);
  expect(validClassifiedDemand(claim, { ...wolf, withdrawn: true })).toBe(
    false,
  );
});
