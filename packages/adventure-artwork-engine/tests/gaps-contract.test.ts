import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  ArtworkGapReportSchema,
  ArtworkGapStatusUpdateSchema,
  IdentityHintsSchema,
  canonicalizeGapReport,
  computeGapKey,
  isArtworkCue,
  validateOpenCatalogueAsset,
} from "../src/gaps-contract";

describe("gaps-contract (#5977)", () => {
  it("validates open kebab-case cue tags", () => {
    expect(isArtworkCue("farmer")).toBe(true);
    expect(isArtworkCue("guild-auditor")).toBe(true);
    expect(isArtworkCue("a1")).toBe(true);
    expect(isArtworkCue("x")).toBe(false);
    expect(isArtworkCue("Farmer")).toBe(false);
    expect(isArtworkCue("farmer john")).toBe(false);
    expect(isArtworkCue("farmer!")).toBe(false);
    expect(isArtworkCue("a".repeat(65))).toBe(false);
  });

  it("accepts valid missing, fallback, and partial gap reports and rejects bad inputs", () => {
    const validMissing = ArtworkGapReportSchema.parse({
      genre: "fantasy",
      type: "npc",
      requestedCues: ["farmer", "human"],
      demographicCues: ["female", "adult"],
      outcome: "missing",
      identityHints: {
        nationality: ["filipino"],
        complexion: "medium-brown",
      },
    });
    expect(validMissing.matchedAssetId).toBeNull();
    expect(canonicalizeGapReport(validMissing).requestedCues).toEqual([
      "farmer",
      "human",
    ]);

    const validFallback = ArtworkGapReportSchema.parse({
      genre: "cyberpunk",
      type: "npc",
      requestedCues: ["street-samurai"],
      matchedAssetId: "npc-science-fiction-mercenary-01",
      outcome: "fallback",
    });
    expect(validFallback.demographicCues).toEqual([]);
    expect(validFallback.featureCues).toEqual([]);
    expect(validFallback.settingCues).toEqual([]);
    expect(validFallback.moodCues).toEqual([]);
    expect(validFallback.timeCues).toEqual([]);

    const validCategorized = ArtworkGapReportSchema.parse({
      genre: "cyberpunk",
      type: "npc",
      requestedCues: ["corporate-agent"],
      demographicCues: ["female", "adult"],
      featureCues: ["wire-glasses", "scarred"],
      settingCues: ["alley-wall"],
      moodCues: ["neon-lit"],
      timeCues: ["night"],
      outcome: "missing",
    });
    expect(validCategorized.featureCues).toEqual(["wire-glasses", "scarred"]);
    expect(validCategorized.settingCues).toEqual(["alley-wall"]);

    for (const bad of [
      {},
      {
        genre: "unknown",
        type: "npc",
        requestedCues: ["farmer"],
        outcome: "missing",
      },
      { genre: "fantasy", type: "npc", requestedCues: [], outcome: "missing" },
      {
        genre: "fantasy",
        type: "npc",
        requestedCues: ["Farmer John!"],
        outcome: "missing",
      },
      {
        genre: "fantasy",
        type: "npc",
        requestedCues: Array.from({ length: 17 }, (_, i) => `cue-${i}`),
        outcome: "missing",
      },
      {
        genre: "fantasy",
        type: "npc",
        requestedCues: ["farmer"],
        matchedAssetId: "npc-fantasy-guard-01",
        outcome: "missing",
      },
      {
        genre: "fantasy",
        type: "location",
        requestedCues: ["tavern"],
        outcome: "missing",
        demographicCues: ["female"],
      },
      {
        genre: "fantasy",
        type: "location",
        requestedCues: ["tavern"],
        outcome: "missing",
        featureCues: ["scarred"],
      },
      {
        genre: "fantasy",
        type: "monster",
        requestedCues: ["dragon"],
        outcome: "missing",
        featureCues: ["scarred"],
      },
      {
        genre: "fantasy",
        type: "npc",
        requestedCues: ["farmer"],
        featureCues: ["a1", "b2", "c3", "d4", "e5", "f6", "g7", "h8", "i9"],
        outcome: "missing",
      },
      {
        genre: "fantasy",
        type: "location",
        requestedCues: ["tavern"],
        outcome: "missing",
        identityHints: { complexion: "olive" },
      },
      {
        genre: "fantasy",
        type: "npc",
        requestedCues: ["farmer"],
        outcome: "missing",
        extra: true,
      },
    ]) {
      expect(ArtworkGapReportSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("canonicalizes categorized gap reports disjointly across fields and preserves legacy gapKey hashes when categories are empty", async () => {
    const parsed = ArtworkGapReportSchema.parse({
      genre: "cyberpunk",
      type: "npc",
      requestedCues: ["nomad", "nomad", "male"],
      demographicCues: ["male", "adult", "adult"],
      featureCues: ["scarred", "nomad", "wire-glasses"],
      settingCues: ["alley", "scarred"],
      moodCues: ["tense", "alley"],
      timeCues: ["night", "tense"],
      outcome: "missing",
    });
    expect(canonicalizeGapReport(parsed)).toEqual({
      genre: "cyberpunk",
      type: "npc",
      requestedCues: ["male", "nomad"],
      demographicCues: ["adult"],
      featureCues: ["scarred", "wire-glasses"],
      settingCues: ["alley"],
      moodCues: ["tense"],
      timeCues: ["night"],
      matchedAssetId: null,
      outcome: "missing",
    });

    // Legacy hash parity: empty categorized arrays match omitted arrays and match pre-0017 SHA-256
    const legacyInput = {
      environment: "production" as const,
      genre: "fantasy" as const,
      type: "npc" as const,
      requestedCues: ["farmer", "human"],
      demographicCues: ["female", "adult"],
      matchedAssetId: null,
      outcome: "missing" as const,
    };
    const legacyKey = await computeGapKey(legacyInput);
    const emptyCategoriesKey = await computeGapKey({
      ...legacyInput,
      featureCues: [],
      settingCues: [],
      moodCues: [],
      timeCues: [],
    });
    expect(emptyCategoriesKey).toBe(legacyKey);

    const withFeature = await computeGapKey({
      ...legacyInput,
      featureCues: ["scarred"],
    });
    const withSetting = await computeGapKey({
      ...legacyInput,
      settingCues: ["scarred"],
    });
    expect(withFeature).not.toBe(legacyKey);
    expect(withSetting).not.toBe(withFeature);

    // Overlapping legacy requestedCues + demographicCues preserves pre-0017 key & canonical output when categories are empty
    const overlappingLegacy = ArtworkGapReportSchema.parse({
      genre: "fantasy",
      type: "npc",
      requestedCues: ["female", "merchant"],
      demographicCues: ["female"],
      outcome: "missing",
    });
    expect(canonicalizeGapReport(overlappingLegacy).demographicCues).toEqual([
      "female",
    ]);
    const pre0017Canonical =
      "production|fantasy|npc|female,merchant|female||missing|";
    const expectedLegacyDigest = Array.from(
      new Uint8Array(
        await globalThis.crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(pre0017Canonical),
        ),
      ),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("");
    expect(
      await computeGapKey({
        environment: "production",
        ...overlappingLegacy,
      }),
    ).toBe(expectedLegacyDigest);
  });

  it("enforces strict IdentityHintsSchema bounds", () => {
    expect(
      IdentityHintsSchema.parse({
        nationality: ["filipino"],
        hairColour: ["black", "silver"],
        hairTexture: "wavy",
      }),
    ).toBeDefined();
    expect(IdentityHintsSchema.safeParse({}).success).toBe(false);
    expect(
      IdentityHintsSchema.safeParse({ nationality: ["a", "b", "c"] }).success,
    ).toBe(false);
    expect(
      IdentityHintsSchema.safeParse({ complexion: "Bad Value" }).success,
    ).toBe(false);
    expect(IdentityHintsSchema.safeParse({ unknown: ["x"] }).success).toBe(
      false,
    );
  });

  it("computes deterministic order-independent SHA-256 gap keys", async () => {
    const a = await computeGapKey({
      environment: "production",
      genre: "fantasy",
      type: "npc",
      requestedCues: ["farmer", "human"],
      demographicCues: ["female", "adult"],
      matchedAssetId: null,
      outcome: "missing",
      identityHints: {
        nationality: ["filipino", "spanish"],
        complexion: "olive",
      },
    });
    const b = await computeGapKey({
      environment: "production",
      genre: "fantasy",
      type: "npc",
      requestedCues: ["human", "farmer", "farmer"],
      demographicCues: ["adult", "female"],
      matchedAssetId: null,
      outcome: "missing",
      identityHints: {
        complexion: "olive",
        nationality: ["spanish", "filipino"],
      },
    });
    const stagingKey = await computeGapKey({
      environment: "staging",
      genre: "fantasy",
      type: "npc",
      requestedCues: ["farmer", "human"],
      demographicCues: ["female", "adult"],
      matchedAssetId: null,
      outcome: "missing",
      identityHints: {
        nationality: ["filipino", "spanish"],
        complexion: "olive",
      },
    });
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(a).toBe(b);
    expect(stagingKey).not.toBe(a);
  });

  it("validates status updates and open-cue catalogue assets", () => {
    expect(
      ArtworkGapStatusUpdateSchema.parse({
        status: "resolved",
        reviewer: "Mira",
      }),
    ).toEqual({
      status: "resolved",
      reviewer: "Mira",
    });
    expect(
      ArtworkGapStatusUpdateSchema.safeParse({ status: "archived" }).success,
    ).toBe(false);

    const npcSeed = seedArtwork.find((a) => a.type === "npc")!;
    const openAsset = {
      ...structuredClone(npcSeed),
      id: "npc-fantasy-guild-auditor-01",
      primaryCues: ["guild-auditor"],
      featureCues: ["spectacles"],
    };
    expect(validateOpenCatalogueAsset(openAsset).ok).toBe(true);

    const badAsset = {
      ...structuredClone(npcSeed),
      id: "npc-fantasy-guild-auditor-01",
      primaryCues: ["Guild Auditor!"],
    };
    expect(validateOpenCatalogueAsset(badAsset).ok).toBe(false);

    const misplacedFeatureNpc = {
      ...structuredClone(npcSeed),
      id: "npc-fantasy-half-orc-scarred-warrior-01",
      primaryCues: ["half-orc", "scarred", "warrior"],
      featureCues: undefined,
    };
    expect(validateOpenCatalogueAsset(misplacedFeatureNpc).ok).toBe(false);

    const invalidFeatureSlotNpc = {
      ...structuredClone(npcSeed),
      id: "npc-fantasy-guild-auditor-02",
      primaryCues: ["human", "warrior"],
      featureCues: ["warrior"],
    };
    expect(validateOpenCatalogueAsset(invalidFeatureSlotNpc).ok).toBe(false);

    const emptyPrimaryNpc = {
      ...structuredClone(npcSeed),
      id: "npc-fantasy-artwork-01",
      primaryCues: [],
      featureCues: ["scarred"],
    };
    expect(validateOpenCatalogueAsset(emptyPrimaryNpc).ok).toBe(false);

    const scarredMonster = {
      ...structuredClone(npcSeed),
      id: "monster-fantasy-scarred-chimera-01",
      type: "monster" as const,
      primaryCues: ["chimera", "scarred"],
      demographicCues: undefined,
      featureCues: undefined,
      provenance: {
        ...structuredClone(npcSeed.provenance),
        intendedComposition: undefined,
        intendedIdentity: undefined,
        visualIdentity: undefined,
      },
      review: {
        ...structuredClone(npcSeed.review),
        identityReview: undefined,
      },
    };
    expect(validateOpenCatalogueAsset(scarredMonster).ok).toBe(true);
  });
});
