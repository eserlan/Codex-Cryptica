import { describe, expect, it } from "vitest";
import type { ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import {
  buildPortraitCollectionSummary,
  type PortraitProposalInput,
} from "../src/curation";

const templateNpc = seedArtwork.find((asset) => asset.type === "npc")!;

function makeNpcAsset(
  id: string,
  opts: {
    genres?: ArtworkAsset["genres"];
    primaryCues?: string[];
    featureCues?: string[];
    alt?: string;
    generatedAt?: string;
    withdrawn?: boolean;
    visualIdentity?: NonNullable<ArtworkAsset["provenance"]["visualIdentity"]>;
    intendedIdentity?: ArtworkAsset["provenance"]["intendedIdentity"];
    identityReview?: ArtworkAsset["review"]["identityReview"];
  } = {},
): ArtworkAsset {
  return {
    ...structuredClone(templateNpc),
    id,
    genres: opts.genres ?? ["fantasy"],
    primaryCues: opts.primaryCues ?? ["rogue"],
    demographicCues: ["female", "adult"],
    featureCues: opts.featureCues,
    alt: opts.alt ?? "Portrait of a fantasy adventurer.",
    withdrawn: opts.withdrawn,
    provenance: {
      ...templateNpc.provenance,
      generatedAt: opts.generatedAt ?? "2026-12-14",
      ...(opts.visualIdentity ? { visualIdentity: opts.visualIdentity } : {}),
      ...(opts.intendedIdentity
        ? { intendedIdentity: opts.intendedIdentity }
        : {}),
    },
    review: {
      ...templateNpc.review,
      ...(opts.identityReview ? { identityReview: opts.identityReview } : {}),
    },
  };
}

function makeProposal(
  overrides: Partial<PortraitProposalInput> = {},
): PortraitProposalInput {
  return {
    key: "npc:fantasy:half-elf+rogue:female+adult",
    type: "npc",
    genre: "fantasy",
    archetype: "half-elf+rogue",
    requiredPrimary: ["half-elf", "rogue"],
    requiredDemographic: ["female", "adult"],
    optionalCues: [],
    ...overrides,
  };
}

describe("buildPortraitCollectionSummary (#5975)", () => {
  it("prioritizes matching genre+ancestry+role, flags overrepresented optional motifs, and stays <= 600 chars", () => {
    const catalogue: ArtworkAsset[] = [
      makeNpcAsset("npc-fantasy-half-elf-rogue-01", {
        primaryCues: ["half-elf", "rogue"],
        generatedAt: "2026-12-14",
        visualIdentity: {
          schemaVersion: 1,
          promptVersion: 3,
          source: "llm",
          model: "luna-fast",
          identity: {
            apparentAge: "early thirties",
            physique: "lean build",
            presentation: "female",
            faceMorphology: "high cheeks, warm amber eyes",
            hairAndGrooming: "auburn hair in a long braid",
            complexionAndMarks: "olive skin with a thin cheek scar",
            attireAndAccessories: "dark leather vest and satchel",
          },
        },
      }),
      makeNpcAsset("npc-fantasy-half-elf-rogue-02", {
        primaryCues: ["half-elf", "rogue"],
        generatedAt: "2026-12-13",
        visualIdentity: {
          schemaVersion: 1,
          promptVersion: 3,
          source: "llm",
          model: "luna-fast",
          identity: {
            apparentAge: "mid thirties",
            physique: "athletic build",
            presentation: "female",
            faceMorphology: "sharp jaw, amber eyes",
            hairAndGrooming: "auburn braided hair",
            complexionAndMarks: "tan skin with an eyebrow scar",
            attireAndAccessories: "hooded cloak and dagger",
          },
        },
      }),
      makeNpcAsset("npc-fantasy-half-elf-rogue-03", {
        primaryCues: ["half-elf", "rogue"],
        generatedAt: "2026-12-12",
        visualIdentity: {
          schemaVersion: 1,
          promptVersion: 3,
          source: "llm",
          model: "luna-fast",
          identity: {
            apparentAge: "early thirties",
            physique: "wiry build",
            presentation: "female",
            faceMorphology: "narrow face, flinty grey eyes",
            hairAndGrooming: "chestnut braid over one shoulder",
            complexionAndMarks: "freckled skin with a lip scar",
            attireAndAccessories: "leather vest and lockpicks",
          },
        },
      }),
      // Withdrawn asset must be excluded
      makeNpcAsset("npc-fantasy-withdrawn-01", {
        primaryCues: ["half-elf", "rogue"],
        withdrawn: true,
        visualIdentity: {
          schemaVersion: 1,
          promptVersion: 3,
          source: "llm",
          model: "luna-fast",
          identity: {
            apparentAge: "twenties",
            physique: "lean",
            presentation: "female",
            faceMorphology: "bright blue eyes",
            hairAndGrooming: "platinum blonde hair",
            complexionAndMarks: "pale porcelain skin",
            attireAndAccessories: "velvet doublet",
          },
        },
      }),
    ];

    const summary = buildPortraitCollectionSummary(catalogue, makeProposal());
    expect(summary).toBeDefined();
    expect(summary!.length).toBeLessThanOrEqual(600);
    expect(summary).toContain("Collection NPCs (3, fantasy)");
    expect(summary).toContain("facial scar (3/3)");
    expect(summary).toContain("braided hair (3/3)");
    expect(summary).toContain("thirties (3/3)");
    expect(summary).toContain("auburn hair (2/3)");
    expect(summary).toContain("Recent matching peers:");
    expect(summary).not.toContain("platinum blonde");
  });

  it("excludes locked proposal requirements from overrepresented motif warnings", () => {
    const catalogue: ArtworkAsset[] = [
      makeNpcAsset("npc-fantasy-cleric-01", {
        primaryCues: ["halfling", "cleric"],
        featureCues: ["scarred", "braided"],
        alt: "Auburn braided halfling cleric with a cheek scar.",
      }),
      makeNpcAsset("npc-fantasy-cleric-02", {
        primaryCues: ["halfling", "cleric"],
        featureCues: ["scarred", "braided"],
        alt: "Auburn braided halfling cleric with a brow scar.",
      }),
    ];

    const summary = buildPortraitCollectionSummary(
      catalogue,
      makeProposal({
        archetype: "halfling+cleric",
        requiredPrimary: ["halfling", "cleric"],
        optionalCues: ["scarred", "braided"],
        identityContext: {
          version: 1,
          variantMode: "requested-identity",
          signalOrigin: "public-generator",
          representativeVariantSuggested: false,
          nonDeterministicContext: true,
          facets: {
            nationality: {
              requirement: "unknown",
              values: [],
              status: "unspecified",
            },
            culturalHeritage: {
              requirement: "unknown",
              values: [],
              status: "unspecified",
            },
            complexion: {
              requirement: "unknown",
              value: null,
              status: "unspecified",
            },
            hairColour: {
              requirement: "requested",
              values: ["auburn"],
              status: "explicit",
            },
            hairTexture: {
              requirement: "unknown",
              value: null,
              status: "unspecified",
            },
          },
        },
      }),
    );

    expect(summary).toBeDefined();
    expect(summary).not.toContain("facial scar");
    expect(summary).not.toContain("braided hair");
    expect(summary).not.toContain("auburn hair");
  });

  it("ignores unverified identityReview and never leaks intendedIdentity nationality or culturalHeritage", () => {
    const catalogue: ArtworkAsset[] = [
      makeNpcAsset("npc-contemp-01", {
        genres: ["contemporary"],
        primaryCues: ["official"],
        alt: "Official portrait.",
        intendedIdentity: {
          version: 1,
          variantMode: "requested-identity",
          signalOrigin: "public-generator",
          representativeVariantSuggested: false,
          nonDeterministicContext: true,
          facets: {
            nationality: {
              requirement: "requested",
              values: ["filipino"],
              status: "explicit",
            },
          },
        },
        identityReview: {
          schemaVersion: 1,
          reviewState: "unverified",
          visibleFeatures: {
            complexion: "dark-brown",
            hairColour: "black",
          },
        },
      }),
      makeNpcAsset("npc-contemp-02", {
        genres: ["contemporary"],
        primaryCues: ["official"],
        alt: "Second official portrait.",
        identityReview: {
          schemaVersion: 1,
          reviewState: "unverified",
          visibleFeatures: {
            complexion: "dark-brown",
            hairColour: "black",
          },
        },
      }),
    ];

    const summary = buildPortraitCollectionSummary(
      catalogue,
      makeProposal({
        genre: "contemporary",
        archetype: "official",
        requiredPrimary: ["official"],
      }),
    );
    expect(summary).toBeUndefined();

    // Approved / adjusted identityReview ARE included
    const approvedSummary = buildPortraitCollectionSummary(
      catalogue.map((asset) => ({
        ...asset,
        review: {
          ...asset.review,
          identityReview: {
            schemaVersion: 1,
            reviewState: "approved",
            visibleFeatures: {
              complexion: "dark-brown",
              hairColour: "black",
            },
          },
        },
      })),
      makeProposal({
        genre: "contemporary",
        archetype: "official",
        requiredPrimary: ["official"],
      }),
    );
    expect(approvedSummary).toContain("dark-brown skin (2/2)");
    expect(approvedSummary).toContain("black hair (2/2)");
    expect(approvedSummary).not.toMatch(/filipino/i);
  });

  it("handles bundled legacy seedArtwork cleanly without errors", () => {
    const summary = buildPortraitCollectionSummary(seedArtwork, makeProposal());
    if (summary !== undefined) {
      expect(summary.length).toBeLessThanOrEqual(600);
      expect(summary).toContain("fantasy");
    }
  });
});
