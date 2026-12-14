import { describe, expect, it } from "vitest";
import { parseCatalogue } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import { isArtworkCue, normalizeArtworkCues } from "../src/cues";

const variant = {
  url: "https://assets.codexcryptica.com/adventure-artwork/forest.webp",
  mime: "image/webp",
  width: 300,
  height: 200,
  bytes: 100,
  sha256: "a".repeat(64),
};
const asset = {
  id: "forest",
  version: 1,
  type: "location",
  genres: ["fantasy"],
  primaryCues: ["forest"],
  settingCues: [],
  moodCues: [],
  timeCues: [],
  excludes: [],
  alt: "A forest",
  variants: { preview: variant, display: variant },
  origin: "team-generated-ai",
  provenance: {
    tool: "generator",
    model: "model",
    generatedAt: "2026-11-12",
    prompt: "forest",
    creator: "team",
    distributionBasis: "team-created",
    referencePermissions: "none",
    attribution: "Codex Cryptica",
  },
  review: {
    status: "approved",
    reviewer: "reviewer",
    date: "2026-11-12",
    notes: "reviewed",
  },
};

describe("artwork catalogue", () => {
  it("accepts asset IDs up to 100 characters and rejects longer IDs", () => {
    expect(parseCatalogue([{ ...asset, id: "a".repeat(100) }])).toHaveLength(1);
    expect(() => parseCatalogue([{ ...asset, id: "a".repeat(101) }])).toThrow();
  });
  it("accepts an approved generated asset", () =>
    expect(parseCatalogue([asset])).toHaveLength(1));
  it("rejects duplicates and assets without approved provenance", () => {
    expect(() => parseCatalogue([asset, asset])).toThrow();
    expect(() => parseCatalogue([{ ...asset, origin: "licensed" }])).toThrow();
    expect(() =>
      parseCatalogue([
        { ...asset, review: { ...asset.review, status: "pending" } },
      ]),
    ).toThrow();
  });
  it("rejects unsafe URLs, invalid dimensions and unknown genres", () => {
    for (const url of [
      "https://assets.codexcryptica.com/adventure-artwork/a.webp?private=x",
      "https://evil.example/adventure-artwork/a.webp",
      "https://assets.codexcryptica.com/adventure-artwork/%2e%2e/a.webp",
    ]) {
      expect(() =>
        parseCatalogue([
          {
            ...asset,
            variants: { ...asset.variants, display: { ...variant, url } },
          },
        ]),
      ).toThrow();
    }
    expect(() =>
      parseCatalogue([
        {
          ...asset,
          variants: { ...asset.variants, display: { ...variant, width: 4000 } },
        },
      ]),
    ).toThrow();
    expect(() => parseCatalogue([{ ...asset, genres: ["unknown"] }])).toThrow();
  });
});

it("rejects syntactically valid cues that are not in the controlled vocabulary", () => {
  expect(() =>
    parseCatalogue([{ ...asset, primaryCues: ["unknown-secret-trait"] }]),
  ).toThrow();
});

it("accepts fantasy race and class cues for npc assets", () => {
  const parsed = parseCatalogue([
    {
      ...asset,
      id: "npc-elf-ranger-01",
      type: "npc",
      primaryCues: ["elf", "ranger"],
      variants: {
        preview: { ...variant, width: 240, height: 320 },
        display: { ...variant, width: 768, height: 1024 },
      },
    },
  ]);
  expect(parsed[0]?.primaryCues).toEqual(["elf", "ranger"]);
});

it("recognizes all 12 added NPC archetype and role cues", () => {
  const addedCues = [
    "elder",
    "witch",
    "cultist",
    "bandit",
    "official",
    "urchin",
    "goblin",
    "necromancer",
    "innkeeper",
    "healer",
    "smith",
    "informant",
  ];
  for (const cue of addedCues) {
    expect(isArtworkCue(cue)).toBe(true);
  }
  expect(isArtworkCue("priest")).toBe(false);
  expect(normalizeArtworkCues(["priest", "reeve", "street child"])).toEqual([
    "cleric",
    "elder",
    "urchin",
  ]);
});

it("accepts demographic gender and age cues on npc assets and normalizes synonyms", () => {
  for (const cue of [
    "female",
    "male",
    "androgynous",
    "young",
    "adult",
    "aged",
  ]) {
    expect(isArtworkCue(cue)).toBe(true);
  }
  expect(
    normalizeArtworkCues(["woman", "youth", "elderly", "non-binary"]),
  ).toEqual(["female", "young", "aged", "androgynous"]);
  const parsed = parseCatalogue([
    {
      ...asset,
      id: "npc-fantasy-official-02",
      type: "npc",
      primaryCues: ["official", "scholar"],
      demographicCues: ["female", "adult"],
      variants: {
        preview: { ...variant, width: 240, height: 320 },
        display: { ...variant, width: 768, height: 1024 },
      },
    },
  ]);
  expect(parsed[0]?.demographicCues).toEqual(["female", "adult"]);
  expect(() =>
    parseCatalogue([
      {
        ...asset,
        id: "npc-bad-demo",
        type: "npc",
        primaryCues: ["scholar"],
        demographicCues: ["unknown-demographic"],
        variants: {
          preview: { ...variant, width: 240, height: 320 },
          display: { ...variant, width: 768, height: 1024 },
        },
      },
    ]),
  ).toThrow();
});

it("rejects contradictory or misplaced NPC demographic metadata while accepting unspecified dimensions", () => {
  const npc = {
    ...asset,
    type: "npc",
    primaryCues: ["guard"],
    variants: {
      preview: { ...variant, width: 240, height: 320 },
      display: { ...variant, width: 768, height: 1024 },
    },
  };
  for (const demographicCues of [
    ["female", "male"],
    ["young", "aged"],
    ["guard"],
    ["human"],
  ]) {
    expect(() => parseCatalogue([{ ...npc, demographicCues }])).toThrow();
  }
  for (const demographicCues of [[], ["androgynous"], ["aged"]]) {
    expect(parseCatalogue([{ ...npc, demographicCues }])).toHaveLength(1);
  }
  expect(() =>
    parseCatalogue([{ ...asset, demographicCues: ["adult"] }]),
  ).toThrow();
});

it("keeps seedArtwork valid and strictly validates provenance.intendedComposition for NPCs only", () => {
  expect(parseCatalogue(seedArtwork).length).toBe(seedArtwork.length);

  const validNpc = {
    ...asset,
    id: "npc-cyberpunk-hacker-01",
    type: "npc",
    genres: ["cyberpunk"],
    primaryCues: ["scholar"],
    variants: {
      preview: { ...variant, width: 240, height: 320 },
      display: { ...variant, width: 768, height: 1024 },
    },
    provenance: {
      ...asset.provenance,
      intendedComposition: {
        pose: "hunched-study",
        framing: "environmental-medium",
        cameraAngle: "low-angle",
        expression: "focused-calm",
        age: "young",
        physique: "lean-wiry",
        genderPresentation: "androgynous",
        lightingMood: "underlit-glow",
      },
    },
  };
  const parsed = parseCatalogue([validNpc]);
  expect(parsed[0]?.provenance.intendedComposition).toEqual(
    validNpc.provenance.intendedComposition,
  );

  // Rejects unknown properties in intendedComposition (.strict())
  expect(() =>
    parseCatalogue([
      {
        ...validNpc,
        provenance: {
          ...validNpc.provenance,
          intendedComposition: {
            pose: "hunched-study",
            extraAxis: "invalid",
          },
        },
      },
    ]),
  ).toThrow();

  // Rejects non-cue syntax in intendedComposition
  expect(() =>
    parseCatalogue([
      {
        ...validNpc,
        provenance: {
          ...validNpc.provenance,
          intendedComposition: {
            pose: "Hunched Study",
          },
        },
      },
    ]),
  ).toThrow();

  // Rejects intendedComposition on non-NPC assets
  expect(() =>
    parseCatalogue([
      {
        ...asset,
        provenance: {
          ...asset.provenance,
          intendedComposition: { pose: "seated-command" },
        },
      },
    ]),
  ).toThrow();
});
