import { describe, expect, it } from "vitest";
import {
  buildArtworkCatalogueReadiness,
  computeCatalogueVersion,
  parseCatalogue,
  parseCatalogueResilient,
} from "../src/catalogue";
import {
  FROZEN_SEED_COUNT,
  FROZEN_SEED_FINGERPRINT,
  seedArtwork,
} from "../src/catalogue/seed";
import {
  isArtworkCue,
  isKnownArtworkCue,
  normalizeArtworkCues,
} from "../src/cues";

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

  it("freezes bundled seedArtwork count (138) and SHA-256 fingerprint", async () => {
    expect(FROZEN_SEED_COUNT).toBe(138);
    expect(FROZEN_SEED_FINGERPRINT).toBe(
      "3a6d1c9bb3ec55c242ad04c282029f9926f95837946963992aa8845f933bfbf4",
    );
    expect(
      seedArtwork.length,
      `seed.ts is frozen (#5924): expected ${FROZEN_SEED_COUNT} entries, got ${seedArtwork.length}. Edit the catalogue in D1 instead of modifying seed.ts.`,
    ).toBe(FROZEN_SEED_COUNT);
    const catalogueVersion = await computeCatalogueVersion(
      parseCatalogue(seedArtwork),
    );
    expect(
      catalogueVersion,
      `seed.ts is frozen (#5924): expected SHA-256 ${FROZEN_SEED_FINGERPRINT}, got ${catalogueVersion}. Edit the catalogue in D1 instead of modifying seed.ts.`,
    ).toBe(FROZEN_SEED_FINGERPRINT);
  });
});

it("accepts open kebab-case cues while rejecting non-kebab cues", () => {
  const parsed = parseCatalogue([
    { ...asset, primaryCues: ["unknown-secret-trait"] },
  ]);
  expect(parsed[0]?.primaryCues).toEqual(["unknown-secret-trait"]);
  expect(() =>
    parseCatalogue([{ ...asset, primaryCues: ["Invalid Cue"] }]),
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
  expect(isKnownArtworkCue("priest")).toBe(false);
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
    "child",
    "teen",
    "young",
    "adult",
    "aged",
  ]) {
    expect(isArtworkCue(cue)).toBe(true);
  }
  expect(
    normalizeArtworkCues(["woman", "youth", "elderly", "non-binary"]),
  ).toEqual(["female", "teen", "aged", "androgynous"]);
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

it("accepts provenance.visualIdentity on NPC assets and rejects it on non-NPC assets", () => {
  const validNpc = {
    ...asset,
    id: "npc-fantasy-smith-01",
    type: "npc",
    genres: ["fantasy"],
    primaryCues: ["smith"],
    variants: {
      preview: { ...variant, width: 240, height: 320 },
      display: { ...variant, width: 768, height: 1024 },
    },
    provenance: {
      ...asset.provenance,
      visualIdentity: {
        schemaVersion: 1,
        promptVersion: 1,
        source: "llm",
        model: "luna-fast",
        identity: {
          apparentAge: "mid thirties",
          physique: "broad-shouldered, sturdy build",
          presentation: "female",
          faceMorphology: "square jaw, warm hazel eyes, short nose",
          hairAndGrooming: "chestnut braid with an iron pin",
          complexionAndMarks: "olive skin with faint forearm burn scars",
          attireAndAccessories: "waxed leather apron over rolled linen sleeves",
        },
      },
    },
  };
  expect(parseCatalogue([validNpc])[0]?.provenance.visualIdentity?.source).toBe(
    "llm",
  );

  const fallbackNpc = {
    ...validNpc,
    provenance: {
      ...asset.provenance,
      visualIdentity: {
        schemaVersion: 1,
        promptVersion: 1,
        source: "fallback",
        fallbackReason: "timeout",
      },
    },
  };
  expect(
    parseCatalogue([fallbackNpc])[0]?.provenance.visualIdentity?.fallbackReason,
  ).toBe("timeout");

  expect(() =>
    parseCatalogue([
      {
        ...asset,
        provenance: {
          ...asset.provenance,
          visualIdentity: fallbackNpc.provenance.visualIdentity,
        },
      },
    ]),
  ).toThrow();
});

it("accepts separated intendedIdentity and identityReview on NPC assets and rejects them on non-NPCs", () => {
  const validNpc = {
    ...asset,
    id: "npc-contemporary-official-01",
    type: "npc",
    genres: ["contemporary"],
    primaryCues: ["official"],
    variants: {
      preview: { ...variant, width: 240, height: 320 },
      display: { ...variant, width: 768, height: 1024 },
    },
    provenance: {
      ...asset.provenance,
      intendedIdentity: {
        version: 1,
        variantMode: "requested-identity",
        signalOrigin: "public-generator",
        representativeVariantSuggested: false,
        nonDeterministicContext: true,
        facets: {
          nationality: {
            requirement: "requested",
            status: "explicit",
            values: ["filipino"],
          },
        },
      },
      visualIdentity: {
        schemaVersion: 1,
        promptVersion: 2,
        source: "llm",
        model: "luna-fast",
        identity: {
          apparentAge: "mid thirties",
          physique: "lean build",
          presentation: "female",
          faceMorphology: "oval face, warm dark eyes",
          hairAndGrooming: "wavy black hair in a low knot",
          complexionAndMarks: "medium-brown skin",
          attireAndAccessories: "tailored charcoal blazer",
        },
      },
    },
    review: {
      ...asset.review,
      identityReview: {
        schemaVersion: 1,
        reviewState: "approved",
        visibleFeatures: {
          apparentAge: "mid thirties",
          presentation: "female",
          complexion: "medium-brown",
          hairColour: "black",
          hairTexture: "wavy",
        },
      },
    },
  };

  const parsed = parseCatalogue([validNpc]);
  expect(
    parsed[0]?.provenance.intendedIdentity?.facets.nationality?.values,
  ).toEqual(["filipino"]);
  expect(parsed[0]?.review.identityReview?.reviewState).toBe("approved");

  expect(() =>
    parseCatalogue([
      {
        ...asset,
        provenance: {
          ...asset.provenance,
          intendedIdentity: validNpc.provenance.intendedIdentity,
        },
      },
    ]),
  ).toThrow();

  expect(() =>
    parseCatalogue([
      {
        ...asset,
        review: {
          ...asset.review,
          identityReview: validNpc.review.identityReview,
        },
      },
    ]),
  ).toThrow();
});

it("changes computeCatalogueVersion and readiness digest when runtime aliases change (#5991)", async () => {
  const parsed = parseCatalogue([asset]);
  const vBase = await computeCatalogueVersion(parsed);
  const vEmpty = await computeCatalogueVersion(parsed, {});
  const vAliasA = await computeCatalogueVersion(parsed, { warrior: "fighter" });
  const vAliasB = await computeCatalogueVersion(parsed, { warrior: "guard" });

  expect(vEmpty).toBe(vBase);
  expect(vAliasA).not.toBe(vBase);
  expect(vAliasB).not.toBe(vAliasA);

  const ready = await buildArtworkCatalogueReadiness(parsed, {
    aliases: { warrior: "fighter" },
  });
  expect(ready.catalogueVersion).toBe(vAliasA);
});

it("retains valid assets in parseCatalogueResilient while skipping invalid or duplicate rows", () => {
  const validNpc = seedArtwork.find((a) => a.type === "npc")!;
  const badNpc = {
    ...structuredClone(validNpc),
    id: "npc-fantasy-half-orc-scarred-warrior-01",
    primaryCues: ["half-orc", "scarred", "warrior"],
  };
  const duplicateNpc = { ...structuredClone(validNpc) };

  const result = parseCatalogueResilient([validNpc, badNpc, duplicateNpc]);
  expect(result.assets.map((entry) => entry.id)).toEqual([validNpc.id]);
  expect(result.skipped).toBe(2);
  expect(() => parseCatalogueResilient({ not: "an-array" })).toThrow(
    "Invalid catalogue array",
  );
});
