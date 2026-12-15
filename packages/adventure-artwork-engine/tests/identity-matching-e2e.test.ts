import { describe, expect, it } from "bun:test";
import type { ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import {
  assembleNpcPortraitPrompt,
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
  planNpcPortraitComposition,
  toIntendedPortraitIdentity,
  validateNpcVisualIdentity,
  type PortraitProposalInput,
} from "../src/curation";
import {
  effectiveQuality,
  readyArtworkCatalogue,
} from "../src/demand-telemetry";
import { generatorDemand } from "../src/generator-demand";
import {
  npcIdentityQueryFromDemand,
  readApprovedAssetIdentity,
} from "../src/identity-matching";
import { matchArtworkWithEvidence } from "../src/matching";
import {
  extractExplicitNpcIdentity,
  projectApprovedNpcIdentityHandoff,
} from "../src/npc-identity";
import { toNpcIdentityDemand } from "../src/vocabulary/identity-demand";

const baseNpc = seedArtwork.find(
  (asset) => asset.id === "npc-contemporary-guard-01",
)!;
if (!baseNpc) throw new Error("Missing seed baseNpc");

function makeAsset(
  id: string,
  overrides: Partial<ArtworkAsset> = {},
): ArtworkAsset {
  return {
    ...structuredClone(baseNpc),
    id,
    ...overrides,
  };
}

function makeEnrichedNpc(
  id: string,
  opts: {
    genres?: ArtworkAsset["genres"];
    primaryCues?: string[];
    demographicCues?: string[];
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
  const base = makeAsset(id, {
    genres: opts.genres ?? ["contemporary"],
    primaryCues: opts.primaryCues ?? ["guard"],
    demographicCues: opts.demographicCues ?? ["adult", "female"],
  });
  return {
    ...base,
    provenance: {
      ...base.provenance,
      ...(opts.nationality || opts.culturalHeritage
        ? {
            intendedIdentity: {
              version: 1,
              variantMode: "requested-identity",
              signalOrigin: "public-generator",
              representativeVariantSuggested: false,
              nonDeterministicContext: true,
              facets: {
                ...(opts.nationality
                  ? {
                      nationality: {
                        requirement: "requested" as const,
                        status: "explicit" as const,
                        values: opts.nationality,
                      },
                    }
                  : {}),
                ...(opts.culturalHeritage
                  ? {
                      culturalHeritage: {
                        requirement: "requested" as const,
                        status: "explicit" as const,
                        values: opts.culturalHeritage,
                      },
                    }
                  : {}),
              },
            },
          }
        : {}),
    },
    review: {
      ...base.review,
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

describe("end-to-end identity-aware matching pipeline (#5964)", () => {
  it("Scenario 1 (Apolonia Dizon): flows from extraction -> proposal -> enrichment/reviewed metadata -> matcher", async () => {
    // 1. #5959 extraction from public generator (location/name/userText excluded).
    const extracted = extractExplicitNpcIdentity({
      origin: "public-npc",
      curatedForm: {
        nationality: "Filipino",
        specificRole: "Guard",
        fantasyAncestry: "Human",
        age: "Adult",
        genderPresentation: "Female",
      },
      names: ["Apolonia Dizon"],
      upbringingOrLocations: ["Manila"],
      userText: ["Secret korean ally"],
    })!;
    expect(extracted.nationality).toEqual({
      status: "explicit",
      values: ["filipino"],
    });
    expect(extracted.visualAppearance.complexion).toEqual({
      status: "unspecified",
      value: null,
    });
    const handoff = projectApprovedNpcIdentityHandoff(extracted)!;
    const wireDemand = toNpcIdentityDemand(handoff)!;
    expect(JSON.stringify(wireDemand)).not.toMatch(
      /Apolonia|Dizon|Manila|korean/i,
    );

    // 2. Against legacy seedArtwork, Apolonia matches female adult guard as partial fallback (never exact).
    const legacySeedReady = await readyArtworkCatalogue(seedArtwork);
    const [legacyRow] = generatorDemand(legacySeedReady, "Modern", [
      {
        type: "npc",
        fields: ["guard", "human", "female", "adult"],
        npcIdentity: wireDemand,
      },
    ]);
    expect(legacyRow).toBeDefined();
    expect(legacyRow.matchedAssetId).toBe("npc-contemporary-guard-01");
    expect(legacyRow.outcome).toBe("fallback");
    expect(effectiveQuality(legacyRow)).toBe("fallback");

    // 3. Studio proposal with explicit nationality identity context.
    const unspecifiedList = {
      requirement: "unknown" as const,
      values: [] as string[],
      status: "unspecified" as const,
    };
    const unspecifiedSingle = {
      requirement: "unknown" as const,
      value: null,
      status: "unspecified" as const,
    };
    const proposal: PortraitProposalInput = {
      key: "npc:contemporary:guard:guard:any:id-nationality-filipino",
      type: "npc",
      genre: "contemporary",
      archetype: "guard",
      requiredPrimary: ["guard"],
      requiredDemographic: [],
      optionalCues: [],
      identityContext: {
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
          culturalHeritage: unspecifiedList,
          complexion: unspecifiedSingle,
          hairColour: unspecifiedList,
          hairTexture: unspecifiedSingle,
        },
      },
    };

    // 4. #5963 enrichment + fallback + reviewed metadata.
    const plan = planNpcPortraitComposition(proposal);
    const messages = buildNpcVisualIdentityMessages({
      genre: proposal.genre,
      archetype: proposal.archetype,
      requiredPrimary: proposal.requiredPrimary,
      requiredDemographic: proposal.requiredDemographic,
      optionalCues: proposal.optionalCues,
      composition: plan.composition,
      identityContext: proposal.identityContext,
    });
    expect(messages[1]?.content).toContain("filipino");
    const llmResult = validateNpcVisualIdentity(
      {
        apparentAge: "early thirties",
        physique:
          plan.composition.physique === "lean-wiry"
            ? "lean, sinewy build"
            : plan.composition.physique === "heavy-set"
              ? "heavy-set, broad frame"
              : plan.composition.physique === "broad-stocky"
                ? "broad-shouldered, stocky frame"
                : "athletic, capable frame",
        presentation: plan.composition.genderPresentation,
        faceMorphology: "oval face, dark brown eyes, calm expression",
        hairAndGrooming: "sleek dark hair tied back neatly",
        complexionAndMarks: "warm olive-brown complexion",
        attireAndAccessories: "tailored charcoal coat over crisp linen shirt",
      },
      proposal,
      plan,
    );
    expect(llmResult.ok).toBe(true);
    if (!llmResult.ok) throw new Error("expected valid LLM identity");
    const prompt = assembleNpcPortraitPrompt(
      proposal,
      buildNpcSubjectText(proposal),
      { identity: llmResult.value },
    );
    expect(prompt.prompt).toMatch(/filipino/i);

    const reviewedFilPortrait: ArtworkAsset = {
      ...makeEnrichedNpc("npc-contemporary-guard-filipino-01", {
        genres: ["contemporary"],
        primaryCues: ["guard"],
        demographicCues: ["adult", "female"],
        nationality: ["filipino"],
        reviewState: "approved",
        visibleFeatures: {
          complexion: "medium-brown",
          hairColour: "black",
          hairTexture: "straight",
        },
      }),
      provenance: {
        ...baseNpc.provenance,
        intendedIdentity: toIntendedPortraitIdentity(proposal.identityContext),
        visualIdentity: {
          schemaVersion: 1,
          promptVersion: 2,
          source: "llm",
          model: "luna-fast",
          identity: llmResult.value,
        },
      },
    };

    // 5. #5964 matcher.
    const enrichedCatalogue = [...seedArtwork, reviewedFilPortrait];
    const match = matchArtworkWithEvidence(enrichedCatalogue, {
      type: "npc",
      genre: "contemporary",
      primaryCues: ["guard"],
      demographicCues: ["adult", "female"],
      npcIdentity: npcIdentityQueryFromDemand(wireDemand),
    });
    expect(match?.asset.id).toBe("npc-contemporary-guard-filipino-01");
    expect(match?.evidence.coverage).toBe("complete");
    expect(match?.evidence.identityCoverage).toBe("complete");
  });

  it("Scenario 2 (Nationality distinct from heritage): never infers complexion from nationality and abstains on reviewed visual conflicts", () => {
    const paleBritish = makeEnrichedNpc("npc-british-pale", {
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
    });
    const westAfricanBritish = makeEnrichedNpc("npc-british-wa-dark", {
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
    });

    const query = {
      type: "npc" as const,
      genre: "contemporary" as const,
      primaryCues: ["scholar"],
      demographicCues: ["female", "adult"],
      npcIdentity: {
        nationalityStatus: "explicit" as const,
        nationality: ["british"],
        culturalHeritageStatus: "explicit" as const,
        culturalHeritage: ["west-african"],
        complexionStatus: "explicit" as const,
        complexion: "dark-brown",
        hairTextureStatus: "explicit" as const,
        hairTexture: "coily",
      },
    };

    // Incompatible pale/straight portrait is excluded; abstains cleanly when alone.
    expect(matchArtworkWithEvidence([paleBritish], query)).toBeNull();
    // Compatible portrait matches completely.
    const hit = matchArtworkWithEvidence(
      [paleBritish, westAfricanBritish],
      query,
    );
    expect(hit?.asset.id).toBe("npc-british-wa-dark");
    expect(hit?.evidence.identityCoverage).toBe("complete");
  });

  it("Scenario 3 (Mixed heritage): ranks dual-heritage > single-heritage > unlabelled > mismatched without hard-rejecting", () => {
    const dual = makeEnrichedNpc("npc-dual", {
      culturalHeritage: ["filipino", "irish"],
      reviewState: "approved",
    });
    const single = makeEnrichedNpc("npc-single", {
      culturalHeritage: ["filipino"],
      reviewState: "approved",
    });
    const unlabelled = makeAsset("npc-unlabelled");
    const mismatched = makeEnrichedNpc("npc-nordic", {
      culturalHeritage: ["nordic"],
      reviewState: "approved",
    });

    const query = {
      type: "npc" as const,
      genre: "contemporary" as const,
      primaryCues: ["guard"],
      demographicCues: ["adult", "female"],
      npcIdentity: {
        culturalHeritageStatus: "explicit" as const,
        culturalHeritage: ["filipino", "irish"],
      },
    };

    expect(
      matchArtworkWithEvidence([mismatched, unlabelled, single, dual], query)
        ?.asset.id,
    ).toBe("npc-dual");
    expect(
      matchArtworkWithEvidence([mismatched, unlabelled, single], query)?.asset
        .id,
    ).toBe("npc-single");
    expect(
      matchArtworkWithEvidence([mismatched, unlabelled], query)?.asset.id,
    ).toBe("npc-unlabelled");
    // Mismatched cultural context is not hard-rejected when sole candidate.
    expect(matchArtworkWithEvidence([mismatched], query)?.asset.id).toBe(
      "npc-nordic",
    );
  });

  it("Scenario 4 (Unknown/unverified): ignores unverified/prose-only assets and keeps them usable as partial fallbacks", async () => {
    const unverified = makeEnrichedNpc("npc-unverified-only", {
      nationality: ["filipino"],
      reviewState: "unverified",
      visibleFeatures: { complexion: "medium-brown" },
    });
    expect(readApprovedAssetIdentity(unverified)).toBeNull();

    const query = {
      type: "npc" as const,
      genre: "contemporary" as const,
      primaryCues: ["guard"],
      demographicCues: ["adult", "female"],
      npcIdentity: {
        nationalityStatus: "explicit" as const,
        nationality: ["filipino"],
        complexionStatus: "explicit" as const,
        complexion: "dark-brown",
      },
    };

    const match = matchArtworkWithEvidence([unverified], query);
    expect(match?.asset.id).toBe("npc-unverified-only");
    expect(match?.evidence.coverage).toBe("partial");
    expect(match?.evidence.identityCoverage).toBe("unlabelled");
  });

  it("Scenario 5 (Fantasy ancestry & privacy): respects orc/dwarf gates and excludes private origins", () => {
    const humanWithComplexion = makeEnrichedNpc("npc-human-smith", {
      genres: ["fantasy"],
      primaryCues: ["human", "smith"],
      demographicCues: ["female", "adult"],
      reviewState: "approved",
      visibleFeatures: { complexion: "dark-brown" },
    });

    // Orc smith abstains even if complexion matches human smith.
    expect(
      matchArtworkWithEvidence([humanWithComplexion], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["orc", "smith"],
        demographicCues: ["female", "adult"],
        npcIdentity: {
          complexionStatus: "explicit",
          complexion: "dark-brown",
        },
      }),
    ).toBeNull();

    // Excluded origins (Solo Adventure, private Vault, in-app campaign) never extract identity telemetry.
    for (const origin of [
      "solo-adventure",
      "vault-entity",
      "in-app-campaign",
    ] as const) {
      expect(
        extractExplicitNpcIdentity({
          origin,
          structuredOutput: { nationality: "Filipino" },
        }),
      ).toBeNull();
    }
  });
});
