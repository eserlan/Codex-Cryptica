import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import { isKnownArtworkCue } from "../src/cues";
import { matchArtwork } from "../src/matching";
import {
  ApprovedNpcIdentityHandoffSchema,
  BUNDLED_NPC_IDENTITY_VOCABULARY,
  EXCLUDED_NPC_IDENTITY_ORIGINS,
  ELIGIBLE_NPC_IDENTITY_ORIGINS,
  ExtractedNpcIdentitySchema,
  MAX_CULTURAL_HERITAGE_VALUES,
  MAX_HAIR_COLOUR_VALUES,
  MAX_INITIAL_IDENTITY_TERMS,
  MAX_NATIONALITY_VALUES,
  NpcIdentityExtractor,
  NpcIdentityVocabularyOverlaySchema,
  countCanonicalIdentityTerms,
  createNpcIdentityVocabulary,
  extractExplicitNpcIdentity,
  projectApprovedNpcIdentityHandoff,
  resolveIdentityTerm,
} from "../src/npc-identity";
import { projectPersonVisualCues } from "../src/person-visual-cues";
import { partitionVisualCues } from "../src/visual-cues";
import {
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isNpcPersonCue,
  normalizeKnownArtworkCue,
} from "../src/cues";

describe("npc identity vocabulary governance & bounds", () => {
  it("keeps the initial reviewed lexicon compact (<= 120 canonical entries) and separate from bundled artwork vocabulary", () => {
    const totalTerms = countCanonicalIdentityTerms();
    expect(totalTerms).toBeGreaterThan(0);
    expect(totalTerms).toBeLessThanOrEqual(MAX_INITIAL_IDENTITY_TERMS);
    expect(MAX_NATIONALITY_VALUES).toBe(3);
    expect(MAX_CULTURAL_HERITAGE_VALUES).toBe(3);
    expect(MAX_HAIR_COLOUR_VALUES).toBe(3);
    expect(BUNDLED_NPC_IDENTITY_VOCABULARY.version).toBe(1);
  });

  it("normalizes canonical aliases in British English and rejects fantasy ancestries or roles", () => {
    expect(resolveIdentityTerm("nationality", "Filipina")).toBe("filipino");
    expect(resolveIdentityTerm("nationality", "Philippine")).toBe("filipino");
    expect(resolveIdentityTerm("hairColour", "gray")).toBe("grey");
    expect(resolveIdentityTerm("hairColour", "Silver-Haired")).toBe("silver");
    expect(resolveIdentityTerm("hairTexture", "shaved")).toBe("bald");
    expect(resolveIdentityTerm("complexion", "Dark Skinned")).toBe("deep");
    expect(resolveIdentityTerm("culturalHeritage", "Latin American")).toBe(
      "hispanic",
    );

    // Fantasy ancestries, roles, and places must never resolve as identity terms.
    expect(resolveIdentityTerm("nationality", "elf")).toBeUndefined();
    expect(resolveIdentityTerm("culturalHeritage", "dwarf")).toBeUndefined();
    expect(resolveIdentityTerm("nationality", "manila")).toBeUndefined();
    expect(
      resolveIdentityTerm("culturalHeritage", "forensic-accountant"),
    ).toBeUndefined();
  });

  it("supports compatible dynamic release overlays while rejecting fantasy ancestry collisions", () => {
    const overlay = NpcIdentityVocabularyOverlaySchema.parse({
      version: 1,
      releaseLabel: "r2-test",
      additions: {
        nationality: [{ word: "singaporean", synonyms: [] }],
        culturalHeritage: [{ word: "peranakan", synonyms: [] }],
      },
      retired: {
        complexion: ["ashen"],
      },
    });
    const compiled = createNpcIdentityVocabulary(overlay);

    expect(resolveIdentityTerm("nationality", "Singaporean", compiled)).toBe(
      "singaporean",
    );
    expect(resolveIdentityTerm("culturalHeritage", "Peranakan", compiled)).toBe(
      "peranakan",
    );
    expect(
      resolveIdentityTerm("complexion", "ashen", compiled),
    ).toBeUndefined();

    expect(() =>
      createNpcIdentityVocabulary({
        version: 1,
        releaseLabel: "bad-fantasy-overlay",
        additions: {
          nationality: [{ word: "elf", synonyms: [] }],
        },
        retired: {},
      }),
    ).toThrow(/fantasy ancestry/i);
  });
});

describe("Apolonia Dizon reference fixture", () => {
  const apoloniaInput = {
    origin: "public-npc" as const,
    curatedForm: {
      nationality: "Filipino",
      fantasyAncestry: "Human",
      specificRole: "Forensic Accountant",
    },
    names: ["Apolonia Dizon"],
    upbringingOrLocations: ["Manila"],
    prose: [
      "Apolonia Dizon is a sharp-eyed corporate forensic accountant raised in Manila who audits shell conglomerates.",
    ],
  };

  it("preserves explicit Filipino nationality, human ancestry, and forensic-accountant role candidate without inferring heritage/appearance or leaking PII", () => {
    const extracted = extractExplicitNpcIdentity(apoloniaInput);
    expect(extracted).not.toBeNull();
    expect(ExtractedNpcIdentitySchema.safeParse(extracted).success).toBe(true);

    expect(extracted!.nationality).toEqual({
      status: "explicit",
      values: ["filipino"],
    });
    expect(extracted!.culturalHeritage).toEqual({
      status: "unspecified",
      values: [],
    });
    expect(extracted!.visualAppearance).toEqual({
      complexion: { status: "unspecified", value: null },
      hairColour: { status: "unspecified", values: [] },
      hairTexture: { status: "unspecified", value: null },
    });
    expect(extracted!.fantasyAncestry).toEqual({
      status: "explicit",
      value: "human",
    });
    expect(extracted!.specificRole).toEqual({
      status: "explicit",
      value: "forensic-accountant",
    });
    expect(extracted!.roleCandidates).toEqual([]);

    expect(extracted!.excludedContext.hasLocationOrUpbringingContext).toBe(
      true,
    );
    expect(extracted!.excludedContext.locationContextCount).toBe(1);
    expect(extracted!.excludedContext.ignoredFieldReasons).toEqual(
      expect.arrayContaining(["location-or-upbringing", "name", "prose"]),
    );

    const handoff = projectApprovedNpcIdentityHandoff(extracted!);
    expect(handoff).not.toBeNull();
    expect(ApprovedNpcIdentityHandoffSchema.safeParse(handoff).success).toBe(
      true,
    );
    expect(handoff!.hasExcludedLocationContext).toBe(true);
    expect(handoff!.nationality).toEqual({
      status: "explicit",
      values: ["filipino"],
    });
    expect(handoff!.specificRole).toEqual({
      status: "explicit",
      value: "forensic-accountant",
    });
    expect(handoff!.roleCandidates).toEqual([]);

    const serializedExtracted = JSON.stringify(extracted);
    const serializedHandoff = JSON.stringify(handoff);
    expect(serializedExtracted).not.toMatch(/apolonia|dizon|manila/i);
    expect(serializedHandoff).not.toMatch(/apolonia|dizon|manila/i);
  });

  it("falls back to roleCandidates when an injected strict lookup rejects open roles", () => {
    const extracted = extractExplicitNpcIdentity(apoloniaInput, {
      artworkCueLookup: {
        normalizeCue: (raw) => normalizeKnownArtworkCue(raw),
        isAncestryCue: isNpcAncestryCue,
        isGenericRoleCue: isNpcGenericRoleCue,
        isGenderCue: isNpcGenderCue,
        isAgeCue: isNpcAgeCue,
        isPersonCue: (cue) => isNpcPersonCue(cue),
      },
    })!;
    expect(extracted.specificRole).toEqual({
      status: "unspecified",
      value: null,
    });
    expect(extracted.roleCandidates).toEqual([
      { word: "forensic-accountant", source: "role" },
    ]);
    expect(extracted.nationality).toEqual({
      status: "explicit",
      values: ["filipino"],
    });
  });

  it("preserves open fantasyAncestry and specificRole through extract and toHandoff while keeping human identity vocab closed and PII scrubbed", () => {
    const extracted = extractExplicitNpcIdentity({
      origin: "public-dnd-npc",
      curatedForm: {
        fantasyAncestry: "Warforged",
        specificRole: "Clockwork Smith",
        genderPresentation: "female-presenting",
        nationality: "Atlantean",
        visualAppearance: { complexion: "iridescent" },
      },
      names: ["Captain Casse"],
      userText: ["secret-forge"],
    })!;
    expect(extracted.fantasyAncestry).toEqual({
      status: "explicit",
      value: "warforged",
    });
    expect(extracted.specificRole).toEqual({
      status: "explicit",
      value: "clockwork-smith",
    });
    expect(extracted.genderPresentation).toEqual({
      status: "explicit",
      value: "female",
    });
    expect(extracted.nationality).toEqual({
      status: "unspecified",
      values: [],
    });
    expect(extracted.unsupportedCounts.nationality).toBe(1);
    expect(extracted.unsupportedCounts.complexion).toBe(1);

    const handoff = projectApprovedNpcIdentityHandoff(extracted)!;
    expect(handoff.fantasyAncestry).toEqual({
      status: "explicit",
      value: "warforged",
    });
    expect(handoff.specificRole).toEqual({
      status: "explicit",
      value: "clockwork-smith",
    });
    expect(handoff.genderPresentation).toEqual({
      status: "explicit",
      value: "female",
    });
    expect(JSON.stringify({ extracted, handoff })).not.toMatch(
      /casse|secret-forge|atlantean|iridescent/i,
    );

    // Structured userText and PII blocking still apply to open fantasyAncestry/specificRole
    const blocked = extractExplicitNpcIdentity({
      origin: "public-npc",
      structuredOutput: {
        fantasyAncestry: "Warforged",
        specificRole: "Clockwork Smith",
      },
      userText: ["warforged", "clockwork"],
    })!;
    expect(blocked.fantasyAncestry).toEqual({
      status: "unspecified",
      value: null,
    });
    expect(blocked.specificRole).toEqual({
      status: "unspecified",
      value: null,
    });
  });
});

describe("explicit identity facets, mixed heritage, separation & edge resolutions", () => {
  it("supports mixed cultural heritage, dual nationality, and multi-tone hair colour within bounds", () => {
    const extracted = extractExplicitNpcIdentity({
      origin: "public-npc",
      structuredOutput: {
        nationality: ["Filipino", "American"],
        culturalHeritage: ["Filipino", "Spanish", "Chinese", "Irish"],
        visualAppearance: {
          complexion: "warm-brown",
          hairColour: ["black", "silver"],
          hairTexture: "wavy",
        },
        age: "middle-aged",
        genderPresentation: "woman",
      },
    })!;

    expect(extracted.nationality).toEqual({
      status: "explicit",
      values: ["filipino", "american"],
    });
    expect(extracted.culturalHeritage).toEqual({
      status: "explicit",
      values: ["filipino", "spanish", "chinese"],
    });
    expect(extracted.visualAppearance).toEqual({
      complexion: { status: "explicit", value: "medium-brown" },
      hairColour: { status: "explicit", values: ["black", "silver"] },
      hairTexture: { status: "explicit", value: "wavy" },
    });
    expect(extracted.age).toEqual({ status: "explicit", value: "adult" });
    expect(extracted.genderPresentation).toEqual({
      status: "explicit",
      value: "female",
    });

    const nonBinary = extractExplicitNpcIdentity({
      origin: "public-npc",
      structuredOutput: {
        genderPresentation: "non-binary",
        culturalHeritage: "North African",
      },
    })!;
    expect(nonBinary.genderPresentation).toEqual({
      status: "explicit",
      value: "androgynous",
    });
    expect(nonBinary.culturalHeritage).toEqual({
      status: "explicit",
      values: ["north-african"],
    });
  });

  it("keeps nationality, culturalHeritage, visualAppearance, and fantasyAncestry strictly independent", () => {
    const heritageOnly = extractExplicitNpcIdentity({
      origin: "public-dnd-npc",
      curatedForm: {
        fantasyAncestry: "Elf",
        culturalHeritage: ["Celtic", "Nordic"],
      },
    })!;
    expect(heritageOnly.nationality).toEqual({
      status: "unspecified",
      values: [],
    });
    expect(heritageOnly.culturalHeritage).toEqual({
      status: "explicit",
      values: ["celtic", "nordic"],
    });
    expect(heritageOnly.visualAppearance.complexion).toEqual({
      status: "unspecified",
      value: null,
    });
    expect(heritageOnly.fantasyAncestry).toEqual({
      status: "explicit",
      value: "elf",
    });

    const differing = extractExplicitNpcIdentity({
      origin: "public-npc",
      structuredOutput: {
        nationality: "British",
        culturalHeritage: ["Indian", "Irish"],
      },
    })!;
    expect(differing.nationality).toEqual({
      status: "explicit",
      values: ["british"],
    });
    expect(differing.culturalHeritage).toEqual({
      status: "explicit",
      values: ["indian", "irish"],
    });
  });

  it("handles unknown/unspecified, ambiguous, contradictory, and unsupported inputs cleanly", () => {
    const unspecified = extractExplicitNpcIdentity({
      origin: "public-npc",
      structuredOutput: {
        nationality: "unknown",
        culturalHeritage: "unspecified",
        visualAppearance: {
          complexion: "none",
          hairColour: "n/a",
          hairTexture: "",
        },
      },
    })!;
    expect(unspecified.nationality).toEqual({
      status: "unspecified",
      values: [],
    });
    expect(unspecified.culturalHeritage).toEqual({
      status: "unspecified",
      values: [],
    });
    expect(unspecified.visualAppearance).toEqual({
      complexion: { status: "unspecified", value: null },
      hairColour: { status: "unspecified", values: [] },
      hairTexture: { status: "unspecified", value: null },
    });

    const ambiguous = extractExplicitNpcIdentity({
      origin: "public-npc",
      structuredOutput: {
        nationality: "filipino or japanese",
        culturalHeritage: "mixed",
        visualAppearance: {
          complexion: "pale or olive",
          hairColour: "unclear",
          hairTexture: "curly/wavy",
        },
      },
    })!;
    expect(ambiguous.nationality).toEqual({ status: "ambiguous", values: [] });
    expect(ambiguous.culturalHeritage).toEqual({
      status: "ambiguous",
      values: [],
    });
    expect(ambiguous.visualAppearance).toEqual({
      complexion: { status: "ambiguous", value: null },
      hairColour: { status: "ambiguous", values: [] },
      hairTexture: { status: "ambiguous", value: null },
    });

    const contradictory = extractExplicitNpcIdentity({
      origin: "public-npc",
      curatedForm: {
        nationality: "Filipino",
        fantasyAncestry: "Elf",
        visualAppearance: { complexion: "pale" },
      },
      structuredOutput: {
        nationality: "Japanese",
        culturalHeritage: ["Irish", "none"],
        fantasyAncestry: "Dwarf",
        visualAppearance: {
          complexion: "deep",
          hairTexture: ["straight", "coily"],
        },
      },
      visualCues: ["male", "female", "young", "aged"],
    })!;
    expect(contradictory.nationality).toEqual({
      status: "contradictory",
      values: [],
    });
    expect(contradictory.culturalHeritage).toEqual({
      status: "contradictory",
      values: [],
    });
    expect(contradictory.fantasyAncestry).toEqual({
      status: "contradictory",
      value: null,
    });
    expect(contradictory.visualAppearance.complexion).toEqual({
      status: "contradictory",
      value: null,
    });
    expect(contradictory.visualAppearance.hairTexture).toEqual({
      status: "contradictory",
      value: null,
    });
    expect(contradictory.genderPresentation).toEqual({
      status: "contradictory",
      value: null,
    });
    expect(contradictory.age).toEqual({ status: "contradictory", value: null });

    const unsupported = extractExplicitNpcIdentity({
      origin: "public-npc",
      structuredOutput: {
        nationality: ["Elf", "Atlantean"],
        culturalHeritage: ["Martian"],
        visualAppearance: {
          complexion: "iridescent",
          hairColour: "ultraviolet",
          hairTexture: "crystalline",
        },
      },
    })!;
    expect(unsupported.nationality).toEqual({
      status: "unspecified",
      values: [],
    });
    expect(unsupported.unsupportedCounts).toEqual({
      nationality: 2,
      culturalHeritage: 1,
      complexion: 1,
      hairColour: 1,
      hairTexture: 1,
    });
    expect(JSON.stringify(unsupported)).not.toMatch(
      /atlantean|martian|iridescent|ultraviolet|crystalline/i,
    );
  });
});

describe("privacy, zero leakage, excluded origins & invariance", () => {
  it("extracts explicit bounded nationality & culturalHeritage tokens from userText (including hyphenated and multi-word terms) without leaking locations, names, or prose", () => {
    const extracted = extractExplicitNpcIdentity({
      origin: "public-npc",
      names: ["Leyla Demir"],
      upbringingOrLocations: ["Ankara", "Toronto"],
      userText: ["A Turkish-Canadian former combat engineer turned activist"],
      prose: [
        "She is a Filipino scholar with olive skin, curly black hair, raised in Manila.",
      ],
    })!;

    expect(extracted.nationality).toEqual({
      status: "explicit",
      values: ["turkish", "canadian"],
    });
    expect(extracted.culturalHeritage).toEqual({
      status: "explicit",
      values: ["turkish"],
    });
    expect(extracted.visualAppearance).toEqual({
      complexion: { status: "unspecified", value: null },
      hairColour: { status: "unspecified", values: [] },
      hairTexture: { status: "unspecified", value: null },
    });

    const handoff = projectApprovedNpcIdentityHandoff(extracted)!;
    expect(handoff.nationality).toEqual({
      status: "explicit",
      values: ["turkish", "canadian"],
    });
    expect(handoff.culturalHeritage).toEqual({
      status: "explicit",
      values: ["turkish"],
    });
    const raw = JSON.stringify({ extracted, handoff });
    expect(raw).not.toMatch(
      /leyla|demir|ankara|toronto|manila|filipino|olive|engineer|activist/i,
    );

    const multiWord = extractExplicitNpcIdentity({
      origin: "public-npc",
      userText: ["A South Korean diplomat who helped us in the harbour"],
    })!;
    expect(multiWord.nationality).toEqual({
      status: "explicit",
      values: ["korean"],
    });
    expect(multiWord.culturalHeritage).toEqual({
      status: "explicit",
      values: ["korean"],
    });

    const explicitOverridesUserText = extractExplicitNpcIdentity({
      origin: "public-npc",
      curatedForm: { nationality: "Filipino" },
      userText: ["A Turkish-Canadian former combat engineer"],
    })!;
    expect(explicitOverridesUserText.nationality).toEqual({
      status: "explicit",
      values: ["filipino"],
    });
    expect(explicitOverridesUserText.culturalHeritage).toEqual({
      status: "explicit",
      values: ["turkish"],
    });
  });

  it("never leaks non-vocabulary userText, custom Own option, names, locations, prose, or artwork tags", () => {
    const extracted = extractExplicitNpcIdentity({
      origin: "public-npc",
      curatedForm: {
        specificRole: "Shadow Auditor",
        isCustomRole: true,
        fantasyAncestry: "Starborn",
        isCustomAncestry: true,
      },
      structuredOutput: {
        nationality: "Korean",
        specificRole: "Forensic Accountant",
      },
      names: ["Kestrel Vale", "Korean"],
      upbringingOrLocations: ["New Manila", "Kyoto", "French Quarter"],
      userText: [
        "Korean accountant in Kyoto",
        "French Quarter contact",
        "forensic",
        "accountant",
      ],
      prose: [
        "She is a Filipino scholar with olive skin, curly black hair, raised in Manila.",
      ],
      artworkTags: ["female", "aged", "elf", "merchant"],
      visualCues: ["Kestrel", "scarred"],
    })!;

    expect(extracted.nationality).toEqual({
      status: "unspecified",
      values: [],
    });
    expect(extracted.culturalHeritage).toEqual({
      status: "unspecified",
      values: [],
    });
    expect(extracted.visualAppearance).toEqual({
      complexion: { status: "unspecified", value: null },
      hairColour: { status: "unspecified", values: [] },
      hairTexture: { status: "unspecified", value: null },
    });
    expect(extracted.fantasyAncestry).toEqual({
      status: "unspecified",
      value: null,
    });
    expect(extracted.specificRole).toEqual({
      status: "unspecified",
      value: null,
    });
    expect(extracted.roleCandidates).toEqual([]);

    const handoff = projectApprovedNpcIdentityHandoff(extracted)!;
    const raw = JSON.stringify({ extracted, handoff });
    expect(raw).not.toMatch(
      /korean|french|shadow-auditor|starborn|kestrel|vale|manila|kyoto|filipino|olive|forensic/i,
    );
  });

  it("rejects all excluded origins (in-app, vault, solo-adventure, excluded-public)", () => {
    const extractor = new NpcIdentityExtractor();
    for (const origin of EXCLUDED_NPC_IDENTITY_ORIGINS) {
      expect(
        extractor.extract({
          origin,
          structuredOutput: { nationality: "Filipino" },
        }),
      ).toBeNull();
      expect(
        extractor.extractHandoff({
          origin,
          structuredOutput: { nationality: "Filipino" },
        }),
      ).toBeNull();
    }
    for (const origin of ELIGIBLE_NPC_IDENTITY_ORIGINS) {
      expect(extractor.extract({ origin })).not.toBeNull();
    }
  });

  it("leaves cues.ts, partitionVisualCues, projectPersonVisualCues, and bundled lexicon invariants intact", () => {
    expect(isKnownArtworkCue("filipino")).toBe(false);
    expect(isKnownArtworkCue("medium-brown")).toBe(false);

    const beforeCues = projectPersonVisualCues({
      structuredCues: ["human", "guard", "female", "adult"],
      facts: ["A guard from Manila"],
    });
    const beforePartition = partitionVisualCues("npc", [
      "human",
      "guard",
      "female",
      "filipino",
    ]);
    const beforeMatch = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["human", "guard"],
      demographicCues: ["female", "adult"],
    });

    // Running identity extraction must not mutate any global vocabulary or matcher state.
    extractExplicitNpcIdentity({
      origin: "public-npc",
      curatedForm: {
        nationality: "Filipino",
        culturalHeritage: ["Spanish"],
        visualAppearance: {
          complexion: "olive",
          hairColour: ["black"],
          hairTexture: "curly",
        },
      },
    });

    expect(
      projectPersonVisualCues({
        structuredCues: ["human", "guard", "female", "adult"],
        facts: ["A guard from Manila"],
      }),
    ).toEqual(beforeCues);
    expect(
      partitionVisualCues("npc", ["human", "guard", "female", "filipino"]),
    ).toEqual(beforePartition);
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["human", "guard"],
        demographicCues: ["female", "adult"],
      }),
    ).toEqual(beforeMatch);
  });
});
