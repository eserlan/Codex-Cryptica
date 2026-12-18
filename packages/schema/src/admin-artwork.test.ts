import { describe, expect, it } from "vitest";
import {
  ARTWORK_ID_PATTERN,
  AdminArtworkAliasUpsertSchema,
  AdminArtworkPromptMetaSchema,
  AdminNpcVisualIdentityMetaSchema,
  AdminNpcVisualIdentitySchema,
  ArtworkCueSlugSchema,
  ArtworkGenerateRequestSchema,
  ArtworkIdentityRequestSchema,
  ArtworkPromptEnhanceRequestSchema,
  NON_NPC_ARTWORK_TYPES,
  NON_NPC_PROMPT_VERSION,
  NPC_COLLECTION_SUMMARY_MAX_CHARS,
  NPC_PREVIOUS_IDENTITY_SUMMARY_MAX_CHARS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS,
  NonNpcPromptCandidateSchema,
  NpcIdentityCandidateSchema,
  ProposalIdentityContextSchema,
  artworkOrientationForId,
  normalizeAdminActor,
} from "./admin-artwork";
import {
  assemblePortraitFromClauses,
  buildNpcSubjectText,
} from "./npc-portrait-identity";

describe("admin artwork contract", () => {
  it("accepts open kebab-case archetypes on NpcIdentityProposalSchema", () => {
    const valid = {
      key: "npc:fantasy:guild-auditor",
      genre: "fantasy",
      archetype: "human+guild-auditor",
      requiredPrimary: ["guild-auditor"],
      requiredDemographic: ["female"],
      optionalCues: ["spectacles"],
    };
    expect(
      NpcIdentityCandidateSchema.shape.proposal.parse(valid).archetype,
    ).toBe("human+guild-auditor");
    expect(
      NpcIdentityCandidateSchema.shape.proposal.safeParse({
        ...valid,
        archetype: "Bad Archetype!",
      }).success,
    ).toBe(false);
  });

  it("checks catalogue ids and their orientation", () => {
    expect(ARTWORK_ID_PATTERN.test("loc-fantasy-castle-02")).toBe(true);
    expect(ARTWORK_ID_PATTERN.test("loc-fantasy-castle")).toBe(false);
    expect(ARTWORK_ID_PATTERN.test("portrait-fantasy-castle-02")).toBe(false);
    expect(artworkOrientationForId("npc-fantasy-smith-01")).toBe("portrait");
    expect(artworkOrientationForId("monster-fantasy-wolf-01")).toBe("portrait");
    expect(artworkOrientationForId("atmo-fantasy-fog-01")).toBe("landscape");
  });

  it("bounds generation requests", () => {
    const valid = {
      prompt: " p ",
      orientation: "portrait",
      quality: "high",
      proposalKey: "k",
    };
    expect(ArtworkGenerateRequestSchema.parse(valid).prompt).toBe("p");
    expect(
      ArtworkGenerateRequestSchema.parse({ ...valid, reviewer: "Mira Voss" })
        .reviewer,
    ).toBe("Mira Voss");
    for (const bad of [
      { ...valid, prompt: "x".repeat(4001) },
      { ...valid, orientation: "square" },
      { ...valid, quality: "low" },
      { ...valid, reviewer: "x".repeat(201) },
      { ...valid, extra: true },
    ]) {
      expect(ArtworkGenerateRequestSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("normalizes and bounds operator actor strings", () => {
    expect(normalizeAdminActor(undefined, "", "   ")).toBeUndefined();
    expect(normalizeAdminActor("  Mira\t\nVoss  ")).toBe("Mira Voss");
    expect(normalizeAdminActor(`Mira ${"x".repeat(80)}`)).toHaveLength(64);
    expect(normalizeAdminActor(null, "Fallback")).toBe("Fallback");
  });

  it("validates NPC identity requests and optional generate identity payloads", () => {
    const candidate = {
      proposal: {
        key: "npc:fantasy:smith:smith:female",
        genre: "fantasy",
        archetype: "smith",
        requiredPrimary: ["smith"],
        requiredDemographic: ["female"],
        optionalCues: ["bearded"],
      },
      composition: {
        pose: "side-tinkering",
        framing: "three-quarter",
        cameraAngle: "low-angle",
        expression: "focused-calm",
        age: "middle-aged",
        physique: "broad-stocky",
        genderPresentation: "female",
        lightingMood: "warm-ambient",
      },
    };
    expect(NpcIdentityCandidateSchema.parse(candidate)).toEqual(candidate);
    expect(
      ArtworkIdentityRequestSchema.parse({
        ...candidate,
        previousIdentitySummary: "  square jaw; chestnut braid  ",
        collectionSummary:
          "Collection NPCs (4, fantasy): overrepresented optional motifs to vary: auburn hair (2/4).",
        reviewer: "Mira Voss",
      }),
    ).toMatchObject({
      previousIdentitySummary: "square jaw; chestnut braid",
      collectionSummary:
        "Collection NPCs (4, fantasy): overrepresented optional motifs to vary: auburn hair (2/4).",
    });

    expect(
      ArtworkIdentityRequestSchema.safeParse({
        ...candidate,
        previousIdentitySummary: "x".repeat(
          NPC_PREVIOUS_IDENTITY_SUMMARY_MAX_CHARS + 1,
        ),
      }).success,
    ).toBe(false);
    expect(
      ArtworkIdentityRequestSchema.safeParse({
        ...candidate,
        collectionSummary: "x".repeat(NPC_COLLECTION_SUMMARY_MAX_CHARS + 1),
      }).success,
    ).toBe(false);
    expect(
      ArtworkIdentityRequestSchema.safeParse({
        ...candidate,
        collectionSummary: "bad\ncontrol",
      }).success,
    ).toBe(false);

    expect(
      ArtworkIdentityRequestSchema.safeParse({
        ...candidate,
        proposal: { ...candidate.proposal, extraField: "vault-secret" },
      }).success,
    ).toBe(false);

    const withVisualIdentity = {
      prompt: "Painterly tabletop RPG character illustration...",
      orientation: "portrait" as const,
      quality: "high" as const,
      proposalKey: "npc:fantasy:smith:smith:female",
      npcCandidate: candidate,
      visualIdentity: {
        apparentAge: "late forties",
        physique: "broad-shouldered, sturdy frame",
        presentation: "female",
        faceMorphology: "square jaw, hazel eyes",
        hairAndGrooming: "chestnut braid",
        complexionAndMarks: "soot-smudged skin",
        attireAndAccessories: "waxed leather apron",
      },
      visualIdentityMeta: {
        schemaVersion: 1 as const,
        promptVersion: 1 as const,
        source: "llm" as const,
        model: "luna-fast",
      },
    };
    expect(
      ArtworkGenerateRequestSchema.parse(withVisualIdentity).visualIdentityMeta
        ?.source,
    ).toBe("llm");

    const withClauses = {
      ...candidate,
      clauses: {
        pose: "side angle working at an anvil",
        framing: "three-quarter waist-up framing",
        cameraAngle: "low camera angle",
        expression: "focused calm expression",
        age: "weathered middle-aged adult",
        physique: "broad-shouldered, sturdy build",
        genderPresentation: "female presentation",
        lightingMood: null,
      },
      preservedIdentity: withVisualIdentity.visualIdentity,
    };
    expect(NpcIdentityCandidateSchema.parse(withClauses).clauses?.age).toBe(
      "weathered middle-aged adult",
    );
    expect(
      ArtworkGenerateRequestSchema.parse({
        ...withVisualIdentity,
        promptEdited: true,
      }).promptEdited,
    ).toBe(true);
    expect(
      assemblePortraitFromClauses(
        candidate.proposal,
        buildNpcSubjectText(candidate.proposal),
        withVisualIdentity.visualIdentity,
        withClauses.clauses,
      ),
    ).toContain("side angle working at an anvil");
    expect(
      assemblePortraitFromClauses(
        candidate.proposal,
        buildNpcSubjectText(candidate.proposal),
        withVisualIdentity.visualIdentity,
        null,
      ),
    ).toContain("Consistent scene lighting, cohesive fantasy palette.");
  });

  it("validates ProposalIdentityContextSchema, promptVersion 1..9, and rejects PII/contradictions", () => {
    const unspecifiedList = {
      requirement: "unknown" as const,
      values: [],
      status: "unspecified" as const,
    };
    const unspecifiedSingle = {
      requirement: "unknown" as const,
      value: null,
      status: "unspecified" as const,
    };
    const apoloniaContext = {
      version: 1 as const,
      variantMode: "requested-identity" as const,
      signalOrigin: "public-generator" as const,
      representativeVariantSuggested: false,
      nonDeterministicContext: true as const,
      facets: {
        nationality: {
          requirement: "requested" as const,
          values: ["filipino"],
          status: "explicit" as const,
        },
        culturalHeritage: unspecifiedList,
        complexion: unspecifiedSingle,
        hairColour: unspecifiedList,
        hairTexture: unspecifiedSingle,
      },
    };
    expect(ProposalIdentityContextSchema.parse(apoloniaContext)).toEqual(
      apoloniaContext,
    );

    expect(NPC_VISUAL_IDENTITY_PROMPT_VERSION).toBe(9);
    expect(NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    for (const version of [1, 2, 3, 4, 5, 6, 7, 8, 9] as const) {
      expect(
        AdminNpcVisualIdentityMetaSchema.parse({
          schemaVersion: 1,
          promptVersion: version,
          source: "llm",
          model: "luna-fast",
        }).promptVersion,
      ).toBe(version);
    }
    expect(
      AdminNpcVisualIdentityMetaSchema.safeParse({
        schemaVersion: 1,
        promptVersion: 10,
        source: "llm",
        model: "luna-fast",
      }).success,
    ).toBe(false);

    // Rejects contradictory requirement + status
    expect(
      ProposalIdentityContextSchema.safeParse({
        ...apoloniaContext,
        facets: {
          ...apoloniaContext.facets,
          nationality: {
            requirement: "requested",
            values: [],
            status: "unspecified",
          },
        },
      }).success,
    ).toBe(false);

    // Rejects uppercase/PII/prose in cues
    for (const badCue of ["Apolonia", "Manila", "filipino accountant"]) {
      expect(
        ProposalIdentityContextSchema.safeParse({
          ...apoloniaContext,
          facets: {
            ...apoloniaContext.facets,
            nationality: {
              requirement: "requested",
              values: [badCue],
              status: "explicit",
            },
          },
        }).success,
      ).toBe(false);
    }
  });

  it("validates non-NPC prompt enhancement schemas and enforces generate mutual exclusion (#5983)", () => {
    expect(NON_NPC_ARTWORK_TYPES).toEqual([
      "monster",
      "location",
      "scene",
      "atmosphere",
    ]);
    for (const type of NON_NPC_ARTWORK_TYPES) {
      const candidate = NonNpcPromptCandidateSchema.parse({
        key: `new:${type}:fantasy`,
        type,
        genre: "fantasy",
        primaryCues: ["dragon"],
      });
      expect(candidate).toEqual({
        key: `new:${type}:fantasy`,
        type,
        genre: "fantasy",
        primaryCues: ["dragon"],
        settingCues: [],
        moodCues: [],
        timeCues: [],
        excludes: [],
      });
    }

    expect(
      NonNpcPromptCandidateSchema.safeParse({
        key: "new:npc:fantasy",
        type: "npc",
        genre: "fantasy",
        primaryCues: ["smith"],
      }).success,
    ).toBe(false);
    expect(
      NonNpcPromptCandidateSchema.safeParse({
        key: "new:monster:fantasy",
        type: "monster",
        genre: "fantasy",
        primaryCues: ["Bad Cue!"],
      }).success,
    ).toBe(false);
    expect(
      ArtworkPromptEnhanceRequestSchema.parse({
        key: "gap:abc123",
        type: "location",
        genre: "horror",
        primaryCues: ["crypt"],
        settingCues: ["underground"],
        moodCues: ["eerie"],
        timeCues: ["night"],
        excludes: ["modern-tech"],
        currentPrompt: "  Base location prompt  ",
        promptEdited: true,
        reviewer: "Mira Voss",
      }),
    ).toMatchObject({
      type: "location",
      currentPrompt: "Base location prompt",
      promptEdited: true,
      reviewer: "Mira Voss",
    });

    const promptMeta = AdminArtworkPromptMetaSchema.parse({
      promptVersion: NON_NPC_PROMPT_VERSION,
      source: "llm",
      model: "luna-fast",
    });
    expect(promptMeta.promptVersion).toBe(1);
    expect(
      AdminArtworkPromptMetaSchema.safeParse({
        promptVersion: 2,
        source: "llm",
      }).success,
    ).toBe(false);

    const validNonNpcGenerate = {
      prompt: "Painterly tabletop RPG environment illustration...",
      orientation: "landscape" as const,
      quality: "high" as const,
      proposalKey: "gap:abc123",
      promptCandidate: {
        key: "gap:abc123",
        type: "location" as const,
        genre: "horror",
        primaryCues: ["crypt"],
      },
      promptMeta,
    };
    expect(
      ArtworkGenerateRequestSchema.safeParse(validNonNpcGenerate).success,
    ).toBe(true);

    // Rejects combining promptCandidate with npcCandidate or visualIdentity
    const npcCandidate = {
      proposal: {
        key: "npc:fantasy:smith",
        genre: "fantasy",
        archetype: "smith",
        requiredPrimary: ["smith"],
        requiredDemographic: ["female"],
        optionalCues: [],
      },
      composition: {
        pose: "side-tinkering",
        framing: "three-quarter",
        cameraAngle: "low-angle",
        expression: "focused-calm",
        age: "middle-aged",
        physique: "broad-stocky",
        genderPresentation: "female",
        lightingMood: "warm-ambient",
      },
    };
    expect(
      ArtworkGenerateRequestSchema.safeParse({
        ...validNonNpcGenerate,
        npcCandidate,
      }).success,
    ).toBe(false);
    expect(
      ArtworkGenerateRequestSchema.safeParse({
        ...validNonNpcGenerate,
        visualIdentity: {
          apparentAge: "late forties",
          physique: "broad-shouldered",
          presentation: "female",
          faceMorphology: "square jaw",
          hairAndGrooming: "chestnut braid",
          complexionAndMarks: "olive skin",
          attireAndAccessories: "leather apron",
        },
      }).success,
    ).toBe(false);
  });

  it("validates ArtworkCueSlugSchema and AdminArtworkAliasUpsertSchema (#5991)", () => {
    expect(ArtworkCueSlugSchema.safeParse("warrior").success).toBe(true);
    expect(ArtworkCueSlugSchema.safeParse("town-watchman").success).toBe(true);
    expect(ArtworkCueSlugSchema.safeParse("a").success).toBe(false);
    expect(ArtworkCueSlugSchema.safeParse("a".repeat(65)).success).toBe(false);
    expect(ArtworkCueSlugSchema.safeParse("Not Valid").success).toBe(false);

    expect(
      AdminArtworkAliasUpsertSchema.safeParse({
        alias: "warrior",
        canonicalCue: "fighter",
        reviewer: "Mira",
      }).success,
    ).toBe(true);
    expect(
      AdminArtworkAliasUpsertSchema.safeParse({
        alias: "fighter",
        canonicalCue: "fighter",
      }).success,
    ).toBe(false);
    expect(
      AdminArtworkAliasUpsertSchema.safeParse({
        alias: "warrior",
        canonicalCue: "fighter",
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("supports monster-only requiredAnatomyCues and preferredCues on NonNpcPromptCandidateSchema (#6002)", () => {
    const monsterWithAnatomy = NonNpcPromptCandidateSchema.parse({
      key: "gap:mirage-cantor",
      type: "monster",
      genre: "fantasy",
      primaryCues: ["chimera", "three-heads-total", "tawny-fur"],
      requiredAnatomyCues: ["chimera", "three-heads-total"],
      preferredCues: ["tawny-fur"],
      settingCues: ["desert"],
    });
    expect(monsterWithAnatomy.requiredAnatomyCues).toEqual([
      "chimera",
      "three-heads-total",
    ]);
    expect(monsterWithAnatomy.preferredCues).toEqual(["tawny-fur"]);

    for (const nonMonster of ["location", "scene", "atmosphere"] as const) {
      expect(
        NonNpcPromptCandidateSchema.safeParse({
          key: `new:${nonMonster}:fantasy`,
          type: nonMonster,
          genre: "fantasy",
          primaryCues: ["forest"],
          requiredAnatomyCues: ["forest"],
        }).success,
      ).toBe(false);
      expect(
        ArtworkPromptEnhanceRequestSchema.safeParse({
          key: `new:${nonMonster}:fantasy`,
          type: nonMonster,
          genre: "fantasy",
          primaryCues: ["forest"],
          preferredCues: ["misty"],
        }).success,
      ).toBe(false);
    }
  });

  it("allows multi-signal speciesTraits up to 240 chars within the 1,400-byte JSON budget while rejecting >240 chars", () => {
    expect(NPC_VISUAL_IDENTITY_MAX_BYTES).toBe(1400);

    // 184-char multi-signal ancestry description alongside rich face/attire fields (within 1,400-byte budget)
    const richSpeciesTraits =
      "clearly protruding ivory lower tusks curving over lower lip, heavy overhanging brow ridge, broad flattened nasal bridge, matte sage-green skin, and broad ruggedly flared ears";
    expect(richSpeciesTraits.length).toBeGreaterThan(170);
    expect(richSpeciesTraits.length).toBeLessThanOrEqual(240);

    const richIdentity = {
      apparentAge: "late thirties with battle-hardened bearing",
      physique: "towering, heavily muscled broad-shouldered build",
      presentation: "male",
      faceMorphology:
        "wide jutting square jaw, deep-set amber eyes beneath thick brow, broad scarred cheekbones, firm determined mouth and heavy neck",
      hairAndGrooming:
        "coarse black hair cropped tight along the temples with a braided iron-ringed crest",
      complexionAndMarks:
        "matte sage-green weathered skin with pale healed blade scars along the left jaw and collarbone",
      attireAndAccessories:
        "riveted boiled-leather brigandine over chainmail hauberk, weathered wool cloak clasped with bronze, iron-bossed belt",
      speciesTraits: richSpeciesTraits,
    };
    expect(AdminNpcVisualIdentitySchema.parse(richIdentity).speciesTraits).toBe(
      richSpeciesTraits,
    );

    // Payload exceeding the old 1,200-byte cap (1,208 bytes) now fits within the 1,400-byte budget
    const nearBudgetIdentity = {
      apparentAge: "a".repeat(60),
      physique: "b".repeat(80),
      presentation: "c".repeat(60),
      faceMorphology: "d".repeat(160),
      hairAndGrooming: "e".repeat(140),
      complexionAndMarks: "f".repeat(140),
      attireAndAccessories: "g".repeat(180),
      speciesTraits: "h".repeat(240),
    };
    const nearBudgetBytes = new TextEncoder().encode(
      JSON.stringify(nearBudgetIdentity),
    ).length;
    expect(nearBudgetBytes).toBeGreaterThan(1200);
    expect(nearBudgetBytes).toBeLessThanOrEqual(1400);
    expect(
      AdminNpcVisualIdentitySchema.safeParse(nearBudgetIdentity).success,
    ).toBe(true);

    const exact240 = {
      apparentAge: "mid thirties",
      physique: "lean, poised build",
      presentation: "female",
      faceMorphology: "high sculpted cheekbones, silver-blue almond eyes",
      hairAndGrooming: "sleek silver-white hair braided back",
      complexionAndMarks: "smooth unweathered fair skin",
      attireAndAccessories: "fine-woven silk robes with silver leaf clasps",
      speciesTraits: "a".repeat(240),
    };
    expect(AdminNpcVisualIdentitySchema.safeParse(exact240).success).toBe(true);

    const tooLongSpeciesTraits = AdminNpcVisualIdentitySchema.safeParse({
      ...exact240,
      speciesTraits: "a".repeat(241),
    });
    expect(tooLongSpeciesTraits.success).toBe(false);

    const overByteBudget = AdminNpcVisualIdentitySchema.safeParse({
      apparentAge: "é".repeat(60),
      physique: "é".repeat(80),
      presentation: "é".repeat(60),
      faceMorphology: "é".repeat(160),
      hairAndGrooming: "é".repeat(140),
      complexionAndMarks: "é".repeat(140),
      attireAndAccessories: "é".repeat(180),
      speciesTraits: "é".repeat(240),
    });
    expect(overByteBudget.success).toBe(false);
    if (!overByteBudget.success) {
      expect(
        overByteBudget.error.issues.some((issue) =>
          issue.message.includes(
            "Visual identity exceeds 1400-byte JSON budget",
          ),
        ),
      ).toBe(true);
    }
  });
});
