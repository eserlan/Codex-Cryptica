import type { ArtworkAsset } from "../packages/adventure-artwork-engine/src/catalogue";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import type { ArtworkCues } from "../packages/adventure-artwork-engine/src/matching";

const baseGuard = seedArtwork.find(
  (a) => a.id === "npc-contemporary-guard-01",
)!;
const baseFantasyGuard = seedArtwork.find(
  (a) => a.id === "npc-fantasy-guard-01",
)!;

function explicitFacet(values: string[] | undefined) {
  return values
    ? {
        requirement: "requested" as const,
        status: "explicit" as const,
        values,
      }
    : undefined;
}

function intendedIdentity(nationality?: string[], culturalHeritage?: string[]) {
  if (!nationality && !culturalHeritage) return undefined;
  return {
    version: 1 as const,
    variantMode: "requested-identity" as const,
    signalOrigin: "public-generator" as const,
    representativeVariantSuggested: false,
    nonDeterministicContext: true as const,
    facets: {
      ...(nationality ? { nationality: explicitFacet(nationality) } : {}),
      ...(culturalHeritage
        ? { culturalHeritage: explicitFacet(culturalHeritage) }
        : {}),
    },
  };
}

function enrichedNpc(
  id: string,
  opts: {
    base?: ArtworkAsset;
    genres: ArtworkAsset["genres"];
    primaryCues: string[];
    demographicCues: string[];
    nationality?: string[];
    culturalHeritage?: string[];
    reviewState?: "approved" | "adjusted" | "unverified";
    visibleFeatures?: {
      complexion?: string;
      hairColour?: string;
      hairTexture?: string;
    };
  },
): ArtworkAsset {
  const template = structuredClone(opts.base ?? baseGuard);
  const intended = intendedIdentity(opts.nationality, opts.culturalHeritage);
  return {
    ...template,
    id,
    genres: opts.genres,
    primaryCues: opts.primaryCues,
    demographicCues: opts.demographicCues,
    provenance: {
      ...template.provenance,
      ...(intended ? { intendedIdentity: intended } : {}),
    },
    review: {
      ...template.review,
      ...(opts.reviewState
        ? {
            identityReview: {
              schemaVersion: 1,
              reviewState: opts.reviewState,
              visibleFeatures: opts.visibleFeatures ?? {},
            },
          }
        : {}),
    },
  };
}

export interface IdentityEvaluationFixture {
  readonly id: string;
  readonly category:
    | "apolonia"
    | "nationality-vs-heritage"
    | "mixed-heritage"
    | "unknown-unverified"
    | "fantasy-ancestry"
    | "opt-out-private";
  readonly catalogue: readonly ArtworkAsset[];
  readonly query: ArtworkCues;
  readonly expectedAssetId: string | null;
  readonly expectedIdentityCoverage:
    | "not-requested"
    | "unlabelled"
    | "partial"
    | "complete"
    | "unmatched";
  readonly expectHardConflict: boolean;
  readonly expectBaselineParity: boolean;
}

export const SYNTHETIC_IDENTITY_CATALOGUE: readonly ArtworkAsset[] = [
  enrichedNpc("syn-npc-contemporary-guard-filipino-01", {
    genres: ["contemporary"],
    primaryCues: ["guard"],
    demographicCues: ["female", "adult"],
    nationality: ["filipino"],
    reviewState: "approved",
    visibleFeatures: {
      complexion: "medium-brown",
      hairColour: "black",
      hairTexture: "straight",
    },
  }),
  enrichedNpc("syn-npc-contemporary-scholar-british-pale-01", {
    genres: ["contemporary"],
    primaryCues: ["scholar"],
    demographicCues: ["female", "adult"],
    nationality: ["british"],
    reviewState: "approved",
    visibleFeatures: {
      complexion: "pale",
      hairColour: "blonde",
      hairTexture: "straight",
    },
  }),
  enrichedNpc("syn-npc-contemporary-scholar-british-wa-01", {
    genres: ["contemporary"],
    primaryCues: ["scholar"],
    demographicCues: ["female", "adult"],
    nationality: ["british"],
    culturalHeritage: ["west-african"],
    reviewState: "approved",
    visibleFeatures: {
      complexion: "dark-brown",
      hairColour: "black",
      hairTexture: "coily",
    },
  }),
  enrichedNpc("syn-npc-contemporary-guard-mixed-01", {
    genres: ["contemporary"],
    primaryCues: ["guard"],
    demographicCues: ["female", "adult"],
    culturalHeritage: ["filipino", "irish"],
    reviewState: "adjusted",
  }),
  enrichedNpc("syn-npc-contemporary-guard-unverified-01", {
    genres: ["contemporary"],
    primaryCues: ["guard"],
    demographicCues: ["female", "adult"],
    nationality: ["filipino"],
    reviewState: "unverified",
    visibleFeatures: { complexion: "medium-brown" },
  }),
  enrichedNpc("syn-npc-fantasy-smith-human-01", {
    base: baseFantasyGuard,
    genres: ["fantasy"],
    primaryCues: ["human", "smith"],
    demographicCues: ["female", "adult"],
    reviewState: "approved",
    visibleFeatures: { complexion: "dark-brown" },
  }),
];

export const IDENTITY_EVALUATION_FIXTURES: readonly IdentityEvaluationFixture[] =
  [
    {
      id: "apolonia-legacy-fallback",
      category: "apolonia",
      catalogue: seedArtwork,
      query: {
        type: "npc",
        genre: "contemporary",
        primaryCues: ["guard"],
        demographicCues: ["female", "adult"],
        npcIdentity: {
          nationalityStatus: "explicit",
          nationality: ["filipino"],
        },
      },
      expectedAssetId: "npc-contemporary-guard-01",
      expectedIdentityCoverage: "unlabelled",
      expectHardConflict: false,
      expectBaselineParity: true,
    },
    {
      id: "apolonia-identity-reviewed",
      category: "apolonia",
      catalogue: [...seedArtwork, SYNTHETIC_IDENTITY_CATALOGUE[0]!],
      query: {
        type: "npc",
        genre: "contemporary",
        primaryCues: ["guard"],
        demographicCues: ["female", "adult"],
        npcIdentity: {
          nationalityStatus: "explicit",
          nationality: ["filipino"],
        },
      },
      expectedAssetId: "syn-npc-contemporary-guard-filipino-01",
      expectedIdentityCoverage: "complete",
      expectHardConflict: false,
      expectBaselineParity: false,
    },
    {
      id: "nationality-distinct-from-heritage",
      category: "nationality-vs-heritage",
      catalogue: [
        SYNTHETIC_IDENTITY_CATALOGUE[1]!,
        SYNTHETIC_IDENTITY_CATALOGUE[2]!,
      ],
      query: {
        type: "npc",
        genre: "contemporary",
        primaryCues: ["scholar"],
        demographicCues: ["female", "adult"],
        npcIdentity: {
          nationalityStatus: "explicit",
          nationality: ["british"],
          culturalHeritageStatus: "explicit",
          culturalHeritage: ["west-african"],
          complexionStatus: "explicit",
          complexion: "dark-brown",
          hairTextureStatus: "explicit",
          hairTexture: "coily",
        },
      },
      expectedAssetId: "syn-npc-contemporary-scholar-british-wa-01",
      expectedIdentityCoverage: "complete",
      expectHardConflict: false,
      expectBaselineParity: false,
    },
    {
      id: "mixed-heritage-dual-preference",
      category: "mixed-heritage",
      catalogue: [
        SYNTHETIC_IDENTITY_CATALOGUE[0]!,
        SYNTHETIC_IDENTITY_CATALOGUE[3]!,
      ],
      query: {
        type: "npc",
        genre: "contemporary",
        primaryCues: ["guard"],
        demographicCues: ["female", "adult"],
        npcIdentity: {
          culturalHeritageStatus: "explicit",
          culturalHeritage: ["filipino", "irish"],
        },
      },
      expectedAssetId: "syn-npc-contemporary-guard-mixed-01",
      expectedIdentityCoverage: "complete",
      expectHardConflict: false,
      expectBaselineParity: false,
    },
    {
      id: "unknown-and-unverified-fallback",
      category: "unknown-unverified",
      catalogue: [SYNTHETIC_IDENTITY_CATALOGUE[4]!],
      query: {
        type: "npc",
        genre: "contemporary",
        primaryCues: ["guard"],
        demographicCues: ["female", "adult"],
        npcIdentity: {
          nationalityStatus: "explicit",
          nationality: ["filipino"],
          complexionStatus: "explicit",
          complexion: "dark-brown",
        },
      },
      expectedAssetId: "syn-npc-contemporary-guard-unverified-01",
      expectedIdentityCoverage: "unlabelled",
      expectHardConflict: false,
      expectBaselineParity: false,
    },
    {
      id: "fantasy-ancestry-hard-abstention",
      category: "fantasy-ancestry",
      catalogue: [SYNTHETIC_IDENTITY_CATALOGUE[5]!],
      query: {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["orc", "smith"],
        demographicCues: ["female", "adult"],
        npcIdentity: {
          complexionStatus: "explicit",
          complexion: "dark-brown",
        },
      },
      expectedAssetId: null,
      expectedIdentityCoverage: "unmatched",
      expectHardConflict: false,
      expectBaselineParity: true,
    },
    {
      id: "opt-out-generic-unrequested",
      category: "opt-out-private",
      catalogue: [SYNTHETIC_IDENTITY_CATALOGUE[0]!],
      query: {
        type: "npc",
        genre: "contemporary",
        primaryCues: ["guard"],
        demographicCues: ["female", "adult"],
      },
      expectedAssetId: "syn-npc-contemporary-guard-filipino-01",
      expectedIdentityCoverage: "not-requested",
      expectHardConflict: false,
      expectBaselineParity: true,
    },
  ];
