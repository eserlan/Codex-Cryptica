import { describe, expect, it } from "bun:test";
import type { ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import {
  assembleNpcPortraitPrompt,
  buildArtworkBacklog,
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
  evaluateIdentityDemandCoverage,
  planNpcPortraitComposition,
  replayArtworkDemand,
  toIntendedPortraitIdentity,
  validateNpcVisualIdentity,
  type AdminIdentityDemandExport,
} from "../src/curation";
import { curationEvidence } from "../src/curation-evidence";
import {
  ARTWORK_MATCHER_VERSION,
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

function makeIdentityExport(
  items: AdminIdentityDemandExport["items"],
  overrides: Partial<AdminIdentityDemandExport> = {},
): AdminIdentityDemandExport {
  return {
    protocolVersion: 1,
    countUnit: "facet-observations",
    coverageCountUnit: "observations",
    thresholds: { minObservations: 5, minDays: 2 },
    retentionDays: 180,
    coverage: {
      explicit: 10,
      unspecified: 4,
      ambiguous: 0,
      contradictory: 0,
      historicalUnknown: 0,
    },
    items,
    coarseItems: [],
    statusSummary: [],
    suppressed: { cells: 0, observations: 0 },
    truncated: false,
    ...overrides,
  };
}

describe("end-to-end identity-aware matching pipeline (#5964)", () => {
  it("Scenario 1 (Apolonia Dizon): flows from extraction -> aggregate -> proposal -> enrichment/reviewed metadata -> matcher & coverage", async () => {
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

    // 3. #5960 aggregate -> #5961 proposal.
    const identityExport = makeIdentityExport([
      {
        requestedGenre: "contemporary",
        roleCue: "guard",
        facet: "nationality",
        value: "filipino",
        outcomeBucket: "partial",
        observationCount: 8,
        distinctDays: 3,
      },
    ]);
    const backlog = buildArtworkBacklog([], seedArtwork, legacySeedReady, {
      identityDemand: identityExport,
    });
    const proposal = backlog.proposals.find(
      (p) =>
        p.key === "npc:contemporary:guard:guard:any:id-nationality-filipino",
    )!;
    expect(proposal).toBeDefined();
    expect(proposal.action).toBe("vary");
    expect(proposal.identityContext?.facets.nationality).toEqual({
      requirement: "requested",
      values: ["filipino"],
      status: "explicit",
    });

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

    // 5. #5964 matcher + evaluation coverage report.
    const enrichedCatalogue = [...seedArtwork, reviewedFilPortrait];
    const enrichedReady = await readyArtworkCatalogue(enrichedCatalogue);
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

    const coverageReport = evaluateIdentityDemandCoverage(
      identityExport,
      enrichedCatalogue,
      enrichedReady,
    )!;
    expect(coverageReport.byFacet.nationality).toEqual({
      totalObservations: 8,
      matchedIdentity: 8,
      genericFallback: 0,
      abstentionOrGap: 0,
    });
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

    // Aggregate evaluation against unlabelled/unverified seed reports genericFallback, never matchedIdentity.
    const identityExport = makeIdentityExport([
      {
        requestedGenre: "contemporary",
        roleCue: "guard",
        facet: "nationality",
        value: "filipino",
        outcomeBucket: "partial",
        observationCount: 6,
        distinctDays: 2,
      },
    ]);
    const ready = await readyArtworkCatalogue([unverified]);
    const report = evaluateIdentityDemandCoverage(
      identityExport,
      [unverified],
      ready,
    )!;
    expect(report.byFacet.nationality).toEqual({
      totalObservations: 6,
      matchedIdentity: 0,
      genericFallback: 6,
      abstentionOrGap: 0,
    });
  });

  it("Scenario 5 (Fantasy ancestry & curation guard): respects orc/dwarf gates and prevents false resolver-review flags", async () => {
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

    // Curation evidence must not misclassify a matcher >= 12 NPC catalogue-gap
    // row as resolver-review when the unfiltered v4 candidate has reviewed visibleFeatures.
    const ready = await readyArtworkCatalogue([humanWithComplexion]);
    const gapRow = {
      signature: "a".repeat(64),
      type: "npc",
      genre: "fantasy",
      knownCues: ["human", "smith"],
      demographicCues: ["adult", "female"],
      unmappedCues: [],
      matchedAssetId: null,
      catalogueVersion: ready.catalogueVersion,
      matcherVersion: ARTWORK_MATCHER_VERSION,
      resolutionStatus: "no-match",
      outcome: "catalogue-gap",
      gap: "catalogue-gap",
      candidateQuality: "none",
      selectionSource: "none",
      selectedAssetType: null,
      displayStatus: "not-observed",
      observationCount: 7,
      hitCount: 7,
      lastSeenAt: "2026-12-14T10:00:00.000Z",
    };
    const replayed = replayArtworkDemand(
      [gapRow],
      [humanWithComplexion],
      ready,
    );
    const evidence = curationEvidence(replayed.rows[0]!, ready, [
      humanWithComplexion,
    ]);
    expect(evidence.disposition).toBe("art-gap");
    expect(evidence.alternativeCandidateId).toBeNull();
  });

  it("Scenario 6 (Replay parity & privacy): handles legacy rows, identity replay, invalid rejection, and excluded origins", async () => {
    const filPortrait = makeEnrichedNpc("npc-filipino-guard", {
      genres: ["fantasy"],
      primaryCues: ["guard"],
      demographicCues: ["female", "adult"],
      nationality: ["filipino"],
      reviewState: "approved",
      visibleFeatures: { complexion: "medium-brown" },
    });
    const assets = [...seedArtwork, filPortrait];
    const ready = await readyArtworkCatalogue(assets);

    const legacyRow = {
      signature: "1".repeat(64),
      type: "npc",
      genre: "fantasy",
      knownCues: ["guard"],
      demographicCues: ["adult", "female"],
      unmappedCues: [],
      matchedAssetId: "npc-fantasy-guard-03",
      catalogueVersion: ready.catalogueVersion,
      matcherVersion: 11,
      resolutionStatus: "catalogue-match",
      outcome: "exact",
      gap: "none",
      candidateQuality: "exact",
      selectionSource: "catalogue",
      selectedAssetType: "npc",
      displayStatus: "not-observed",
      observationCount: 5,
    };

    const identityRow = {
      ...legacyRow,
      signature: "2".repeat(64),
      matcherVersion: ARTWORK_MATCHER_VERSION,
      matchedAssetId: filPortrait.id,
      npcIdentity: {
        version: 1,
        nationality: { status: "explicit", values: ["filipino"] },
        culturalHeritage: { status: "unspecified", values: [] },
        complexion: { status: "explicit", value: "medium-brown" },
        hairColour: { status: "unspecified", values: [] },
        hairTexture: { status: "unspecified", value: null },
      },
    };

    const invalidIdentityRow = {
      ...legacyRow,
      signature: "3".repeat(64),
      npcIdentity: {
        version: 1,
        nationality: { status: "explicit", values: ["apolonia-manila-prose"] },
        culturalHeritage: { status: "unspecified", values: [] },
        complexion: { status: "unspecified", value: null },
        hairColour: { status: "unspecified", values: [] },
        hairTexture: { status: "unspecified", value: null },
      },
    };

    const replay = replayArtworkDemand(
      [legacyRow, identityRow, invalidIdentityRow],
      assets,
      ready,
    );
    expect(replay.rejected).toBe(1);
    expect(replay.rows).toHaveLength(2);
    expect(replay.rows[0]!.current).not.toHaveProperty("identityCoverage");
    expect(replay.rows[1]!.current.candidateId).toBe(filPortrait.id);
    expect(replay.rows[1]!.current.identityCoverage).toBe("complete");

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
