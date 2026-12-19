import { describe, expect, it } from "vitest";
import type { AdminNpcVisualIdentity } from "./admin-artwork";
import {
  PORTRAIT_ANCESTRY_TOKENS,
  assemblePortraitFromClauses,
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
  extractExplicitAncestry,
  genreStyleBucket,
  getNpcVisualIdentityJsonSchema,
  summarizeNpcVisualIdentity,
  validateNpcPortraitEnrichment,
  validateNpcVisualIdentity,
  type PortraitProposalLike,
} from "./npc-portrait-identity";
import type { ProposalIdentityContextData } from "./proposal-identity-context";

const BASE_COMPOSITION = {
  pose: "seated-command",
  framing: "bust",
  cameraAngle: "eye-level",
  expression: "focused-calm",
  age: "adult",
  physique: "lean-wiry",
  genderPresentation: "female",
  lightingMood: "warm-ambient",
} as const;

const UNSPECIFIED_LIST = {
  requirement: "unknown" as const,
  values: [],
  status: "unspecified" as const,
};

const UNSPECIFIED_SINGLE = {
  requirement: "unknown" as const,
  value: null,
  status: "unspecified" as const,
};

function makeContext(
  overrides: Partial<ProposalIdentityContextData["facets"]> = {},
  extra: Partial<Omit<ProposalIdentityContextData, "facets">> = {},
): ProposalIdentityContextData {
  return {
    version: 1,
    variantMode: "requested-identity",
    signalOrigin: "public-generator",
    representativeVariantSuggested: false,
    nonDeterministicContext: true,
    facets: {
      nationality: UNSPECIFIED_LIST,
      culturalHeritage: UNSPECIFIED_LIST,
      complexion: UNSPECIFIED_SINGLE,
      hairColour: UNSPECIFIED_LIST,
      hairTexture: UNSPECIFIED_SINGLE,
      ...overrides,
    },
    ...extra,
  };
}

function makeIdentity(
  overrides: Partial<AdminNpcVisualIdentity> = {},
): AdminNpcVisualIdentity {
  return {
    apparentAge: "early thirties",
    physique: "lean, poised build",
    presentation: "female",
    faceMorphology: "oval face, steady dark eyes, defined cheekbones",
    hairAndGrooming: "sleek dark-brown bob tucked behind her ear",
    complexionAndMarks: "warm golden-tan skin with a small mole by the jaw",
    attireAndAccessories: "tailored charcoal blazer over a crisp linen shirt",
    ...overrides,
  };
}

describe("npc portrait identity messages, validation, and subject assembly (#5963)", () => {
  it("separates requested context from creative-choice dimensions and forbids stereotyping for Apolonia", () => {
    const identityContext = makeContext({
      nationality: {
        requirement: "requested",
        values: ["filipino"],
        status: "explicit",
      },
    });
    const messages = buildNpcVisualIdentityMessages({
      genre: "contemporary",
      archetype: "forensic-accountant",
      requiredPrimary: ["forensic-accountant"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
      identityContext,
      composition: BASE_COMPOSITION,
    });

    expect(messages[0]?.content).toContain("Never stereotype");
    expect(messages[1]?.content).toContain(
      "Requested identity context (preserve without stereotyping): nationality=filipino",
    );
    expect(messages[1]?.content).toContain(
      "Creative-choice appearance dimensions (unspecified/unresolved): culturalHeritage (unspecified); complexion (unspecified); hairColour (unspecified); hairTexture (unspecified)",
    );

    const subject = buildNpcSubjectText({
      requiredDemographic: ["adult", "female"],
      requiredPrimary: ["forensic-accountant"],
      optionalCues: [],
      identityContext,
    });
    expect(subject).toBe("adult female Filipino forensic accountant");

    // Any coherent complexion/hair choice is accepted when visual facets are unspecified
    const varied = validateNpcVisualIdentity(
      makeIdentity({
        complexionAndMarks: "fair skin with light freckles across the bridge",
        hairAndGrooming: "cropped curly auburn hair",
      }),
      {
        genre: "contemporary",
        archetype: "forensic-accountant",
        requiredPrimary: ["forensic-accountant"],
        requiredDemographic: ["adult", "female"],
        optionalCues: [],
        identityContext,
      },
      { composition: BASE_COMPOSITION },
    );
    expect(varied.ok).toBe(true);
  });

  it("rejects overrides of explicit requested complexion, hairColour, and hairTexture, and rejects bald when hair requested", () => {
    const proposal: PortraitProposalLike = {
      genre: "contemporary",
      archetype: "official",
      requiredPrimary: ["official"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
      identityContext: makeContext({
        complexion: {
          requirement: "requested",
          value: "dark-brown",
          status: "explicit",
        },
        hairColour: {
          requirement: "requested",
          values: ["black"],
          status: "explicit",
        },
        hairTexture: {
          requirement: "requested",
          value: "coily",
          status: "explicit",
        },
      }),
    };

    expect(
      validateNpcVisualIdentity(
        makeIdentity({
          complexionAndMarks: "pale porcelain skin",
          hairAndGrooming: "sleek blonde pin-straight hair",
        }),
        proposal,
        { composition: BASE_COMPOSITION },
      ),
    ).toEqual({
      ok: false,
      issues: [
        'complexionAndMarks overrides explicit requested complexion "dark-brown"',
        'hairAndGrooming overrides explicit requested hairTexture "coily"',
        'hairAndGrooming overrides explicit requested hairColour "black"',
      ],
    });

    expect(
      validateNpcVisualIdentity(
        makeIdentity({
          complexionAndMarks: "rich dark-brown skin",
          hairAndGrooming: "completely bald scalp",
        }),
        proposal,
        { composition: BASE_COMPOSITION },
      ),
    ).toEqual({
      ok: false,
      issues: [
        'hairAndGrooming overrides explicit requested hairTexture "coily"',
        'hairAndGrooming is bald despite explicit hairColour "black"',
      ],
    });

    expect(
      validateNpcVisualIdentity(
        makeIdentity({
          complexionAndMarks: "rich dark-brown skin with faint smile lines",
          hairAndGrooming: "tightly coiled jet-black hair gathered at the nape",
        }),
        proposal,
        { composition: BASE_COMPOSITION },
      ).ok,
    ).toBe(true);
  });

  it("handles mixed heritage, non-human ancestry, ambiguous/contradictory facets, and custom subject preservation", () => {
    const mixedContext = makeContext({
      nationality: {
        requirement: "requested",
        values: ["british"],
        status: "explicit",
      },
      culturalHeritage: {
        requirement: "requested",
        values: ["filipino", "nigerian"],
        status: "explicit",
      },
      complexion: {
        requirement: "unknown",
        value: null,
        status: "ambiguous",
      },
      hairColour: {
        requirement: "unknown",
        values: [],
        status: "contradictory",
      },
    });
    const subject = buildNpcSubjectText({
      requiredDemographic: [],
      requiredPrimary: ["elf", "scholar"],
      optionalCues: [],
      identityContext: mixedContext,
    });
    expect(subject).toBe("elf British scholar, Filipino and Nigerian heritage");
    expect(subject).not.toMatch(/ambiguous|contradictory/i);

    const prompt = assemblePortraitFromClauses(
      {
        genre: "contemporary",
        archetype: "scholar",
        identityContext: mixedContext,
      },
      "scholar",
      makeIdentity(),
      null,
    );
    expect(prompt).toContain("British scholar, Filipino and Nigerian heritage");

    // Deduplicates identical nationality & cultural heritage
    const dedupSubject = buildNpcSubjectText({
      requiredDemographic: [],
      requiredPrimary: ["official"],
      optionalCues: [],
      identityContext: makeContext({
        nationality: {
          requirement: "requested",
          values: ["filipino"],
          status: "explicit",
        },
        culturalHeritage: {
          requirement: "requested",
          values: ["filipino"],
          status: "explicit",
        },
        complexion: {
          requirement: "requested",
          value: "medium-brown",
          status: "explicit",
        },
      }),
    });
    expect(dedupSubject).toBe("Filipino official, medium brown complexion");

    const strippedSubject = buildNpcSubjectText(
      {
        requiredDemographic: [],
        requiredPrimary: ["official"],
        optionalCues: [],
        identityContext: makeContext({
          nationality: {
            requirement: "requested",
            values: ["filipino"],
            status: "explicit",
          },
          complexion: {
            requirement: "requested",
            value: "medium-brown",
            status: "explicit",
          },
        }),
      },
      { includeExplicitAppearance: false },
    );
    expect(strippedSubject).toBe("Filipino official");

    const optionalOnlySubject = buildNpcSubjectText({
      requiredDemographic: [],
      requiredPrimary: [],
      optionalCues: ["scarred"],
    });
    expect(optionalOnlySubject).toBe("scarred");
  });
});

describe("v3 portrait enrichment schema, messages, summary, and validation (#5975)", () => {
  const validPromptFor = (body: string, genre = "fantasy") =>
    `Painterly tabletop RPG character illustration, vertical 3:4 portrait: ${body}. Cohesive ${genre} palette. No text, watermarks, borders or UI.`;

  it("exposes an OpenAI-strict { prompt, identity } JSON schema without maxLength or $ref", () => {
    const schema = getNpcVisualIdentityJsonSchema();
    const serialized = JSON.stringify(schema);
    expect(serialized).not.toContain("$ref");
    expect(serialized).not.toContain("maxLength");
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(["prompt", "identity"]);
    const idSchema = (
      schema.properties as Record<string, Record<string, unknown>>
    ).identity!;
    expect(idSchema.additionalProperties).toBe(false);
    expect(idSchema.required).toEqual([
      "apparentAge",
      "physique",
      "presentation",
      "faceMorphology",
      "hairAndGrooming",
      "complexionAndMarks",
      "attireAndAccessories",
      "speciesTraits",
    ]);
  });

  it("summarizes all visual facets compactly within 400 chars and omits hardcoded exemplars in system prompt", () => {
    const summary = summarizeNpcVisualIdentity(
      makeIdentity({
        apparentAge: "early forties",
        faceMorphology:
          "broad cheekbones, deep-set dark eyes, aquiline nose, determined chin, subtle crow's feet",
        hairAndGrooming:
          "thick silver-streaked black curls gathered in a loose low knot with brass pins",
        complexionAndMarks:
          "warm brown, unmarked skin with sun-weathered tone across the brow",
        attireAndAccessories:
          "waxed wool coat with brass buttons, leather satchel strap, and folded chart",
      }),
    );
    expect(summary.length).toBeLessThanOrEqual(400);
    expect(summary).toContain("age:");
    expect(summary).toContain("face:");
    expect(summary).toContain("hair:");
    expect(summary).toContain("skin:");
    expect(summary).toContain("gear:");
    expect(summary).toContain("unmarked skin");

    const messages = buildNpcVisualIdentityMessages({
      genre: "fantasy",
      archetype: "pirate+half-elf+rogue",
      requiredPrimary: ["half-elf", "rogue", "pirate"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["cord", "knot", "cutlass"],
      composition: {
        ...BASE_COMPOSITION,
        framing: "waist-up",
      },
      clauses: {
        age: "adult",
        genderPresentation: "female presentation",
        physique: "lean, wiry build",
        expression: "focused, composed expression",
        pose: "leaning casually against a ship rail",
        framing: "waist-up half-body framing",
        cameraAngle: "eye-level camera angle",
        lightingMood: "soft diffused overcast daylight",
      },
      collectionSummary:
        "Collection NPCs (4, fantasy): overrepresented optional motifs to vary: facial scar (3/4).",
    });
    expect(messages[0]!.content).not.toMatch(
      /\b(?:auburn|olive|amber|scar|braid|30s|sunburst)\b/i,
    );
    expect(messages[1]!.content).toContain(
      "Required demographic cues: female, adult",
    );
    expect(messages[1]!.content).toContain(
      "Required ancestry & role cues: half-elf, rogue, pirate",
    );
    expect(messages[1]!.content).toContain(
      "Optional character, gear & setting cues",
    );
    expect(messages[1]!.content).toContain("Collection context");

    const varyMessages = buildNpcVisualIdentityMessages({
      genre: "fantasy",
      archetype: "rogue",
      requiredPrimary: ["rogue"],
      requiredDemographic: ["female"],
      optionalCues: [],
      composition: { ...BASE_COMPOSITION, framing: "close-up" },
      previousSummary: "should not appear when preservedIdentity is set",
      collectionSummary: "should not appear when preservedIdentity is set",
      preservedIdentity: makeIdentity(),
    });
    expect(varyMessages[1]!.content).toContain("Preserved character identity");
    expect(varyMessages[1]!.content).not.toContain(
      "Previous identity to avoid repeating",
    );
    expect(varyMessages[1]!.content).not.toContain("Collection context");
  });

  it("recognizes all ANCESTRY_CUES including aasimar and goliath in PORTRAIT_ANCESTRY_TOKENS and extractExplicitAncestry", () => {
    for (const ancestry of [
      "human",
      "elf",
      "dwarf",
      "halfling",
      "half-elf",
      "half-orc",
      "orc",
      "tiefling",
      "dragonborn",
      "aasimar",
      "goliath",
      "gnome",
      "goblin",
    ]) {
      expect(PORTRAIT_ANCESTRY_TOKENS.has(ancestry)).toBe(true);
    }

    expect(
      extractExplicitAncestry({
        genre: "fantasy",
        archetype: "aasimar+smith",
        requiredPrimary: ["smith", "aasimar"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
      }),
    ).toBe("aasimar");

    expect(
      extractExplicitAncestry({
        genre: "fantasy",
        archetype: "goliath+guard",
        requiredPrimary: ["guard", "goliath"],
        requiredDemographic: ["adult", "female"],
        optionalCues: [],
      }),
    ).toBe("goliath");

    expect(
      buildNpcSubjectText({
        requiredDemographic: ["adult", "male"],
        requiredPrimary: ["smith", "aasimar"],
        optionalCues: [],
      }),
    ).toBe("adult male aasimar smith");
  });

  it("scopes ancestry visual guidance to aasimar and enforces role-first visual hierarchy", () => {
    const aasimarMessages = buildNpcVisualIdentityMessages({
      genre: "fantasy",
      archetype: "aasimar+smith",
      requiredPrimary: ["aasimar", "smith"],
      requiredDemographic: ["adult", "male"],
      optionalCues: ["leather-apron", "hammer"],
      composition: {
        ...BASE_COMPOSITION,
        genderPresentation: "male",
        physique: "broad-stocky",
        framing: "waist-up",
        lightingMood: "warm-forge-glow",
      },
    });
    const aasimarSystem = aasimarMessages[0]?.content ?? "";
    expect(aasimarMessages).toHaveLength(2);
    expect(aasimarSystem).toContain("Role-first visual hierarchy");
    expect(aasimarSystem).toContain("primary role first");
    expect(aasimarSystem).toContain("secondary accents");
    expect(aasimarSystem).toContain("2-3 clear visual signals");
    expect(aasimarSystem).toContain("aasimar: luminous pale-gold/silver eyes");
    expect(aasimarSystem).toContain("pupilless glowing opalescent eyes");
    expect(aasimarSystem).toContain("pale-gold or pearlescent skin sheen");
    expect(aasimarSystem).toContain("silver-gold hair streaks");
    expect(aasimarSystem).toContain(
      "glowing geometric celestial markings along temples or collarbone",
    );
    expect(aasimarSystem).toContain(
      "floating halo ring or soft radiant light motes behind the head/shoulders",
    );
    expect(aasimarSystem).not.toMatch(
      /\borc\b|\btusks?\b|\bgoliath\b|\btiefling\b|\bdragonborn\b/i,
    );
    expect(aasimarMessages[1]?.content ?? "").toContain(
      "Required ancestry & role cues: aasimar, smith",
    );
  });

  it("keeps goliath prompt messages free of orc or tusk bleed while preserving goliath anatomy and role-first guidance", () => {
    const goliathMessages = buildNpcVisualIdentityMessages({
      genre: "fantasy",
      archetype: "goliath+fighter",
      requiredPrimary: ["goliath", "fighter"],
      requiredDemographic: ["adult", "male"],
      optionalCues: ["battle-worn"],
      composition: {
        ...BASE_COMPOSITION,
        genderPresentation: "male",
        physique: "broad-stocky",
        framing: "waist-up",
      },
    });
    const goliathSystem = goliathMessages[0]?.content ?? "";
    const goliathUser = goliathMessages[1]?.content ?? "";
    expect(goliathSystem).toContain(
      "goliath: towering build, stone-toned skin",
    );
    expect(goliathSystem).toContain(
      "ash-grey, granite, or pale slate-blue mottled complexion",
    );
    expect(goliathSystem).toContain(
      "dark-charcoal or chalk-white natural geometric skin bands/swirls",
    );
    expect(goliathSystem).toContain("bald or shaved scalp");
    expect(goliathSystem).toContain(
      "lithoderm ridges along brow, temples, or shoulders",
    );
    expect(goliathSystem).toContain("human-proportioned jaw");
    expect(goliathSystem).toContain("7-8 ft half-giant neck/shoulder scale");
    expect(goliathSystem).toContain("Role-first visual hierarchy");
    expect(goliathSystem).not.toMatch(/orc|tusk/i);
    expect(goliathUser).not.toMatch(/orc|tusk/i);
    expect(goliathSystem).not.toMatch(
      /\baasimar\b|\btiefling\b|\bdragonborn\b/i,
    );
  });

  it("preserves full orc and half-orc lower tusk guidance without bleeding onto humans", () => {
    for (const orcToken of ["orc", "half-orc"] as const) {
      const orcMessages = buildNpcVisualIdentityMessages({
        genre: "fantasy",
        archetype: `${orcToken}+warrior`,
        requiredPrimary: [orcToken, "warrior"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
        composition: {
          ...BASE_COMPOSITION,
          genderPresentation: "male",
          physique: "broad-stocky",
        },
      });
      const orcSystem = orcMessages[0]?.content ?? "";
      expect(orcSystem).toContain("orc/half-orc: lower tusks");
      expect(orcSystem).toContain("clearly protruding ivory lower tusks");
      expect(orcSystem).toContain(
        "heavier and thicker on full orc, sturdy and unmistakable on half-orc",
      );
      expect(orcSystem).toContain("heavy-boned non-elven facial anatomy");
      expect(orcSystem).toContain("thick overhanging brow ridge");
      expect(orcSystem).toContain("broad flattened/rugged nasal bridge");
      expect(orcSystem).toContain("wide jutting square jaw/mandible");
      expect(orcSystem).toContain("thick muscular neck/traps");
      expect(orcSystem).toContain("matte ash-grey/slate-green/sage-green skin");
      expect(orcSystem).toContain("broad ruggedly flared/tapered ears");
      expect(orcSystem).toContain(
        "never delicate human/elven cheekbones or tiny barely visible teeth",
      );
      expect(orcSystem).not.toMatch(
        /\bgoliath\b|\baasimar\b|\btiefling\b|\bdragonborn\b/i,
      );
    }

    const humanMessages = buildNpcVisualIdentityMessages({
      genre: "fantasy",
      archetype: "human+fighter",
      requiredPrimary: ["human", "fighter"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
      composition: BASE_COMPOSITION,
    });
    const humanSystem = humanMessages[0]?.content ?? "";
    expect(humanSystem).toContain("Role-first visual hierarchy");
    expect(humanSystem).not.toContain("2-3 clear visual signals");
    expect(humanSystem).not.toMatch(
      /\b(?:aasimar|goliath|tiefling|dragonborn|orc|tusks?|dwarf|halfling|gnome|goblin|vampire|dhampir)\b/i,
    );
  });

  it("includes unmistakable elven anatomy, ageless aging, sleek/woven hair, and medieval tailoring guidance for elf while keeping half-elf grounded", () => {
    const elfMessages = buildNpcVisualIdentityMessages({
      genre: "fantasy",
      archetype: "elf+scholar",
      requiredPrimary: ["elf", "scholar"],
      requiredDemographic: ["aged", "female"],
      optionalCues: [],
      composition: {
        ...BASE_COMPOSITION,
        age: "aged",
        framing: "waist-up",
      },
    });
    const elfSystem = elfMessages[0]?.content ?? "";
    expect(elfSystem).toContain(
      "elegantly pointed ears of moderate length that sweep back close to the head, visible but in natural proportion (not oversized, not jutting out sideways, not buried under loose hair)",
    );
    expect(elfSystem).toContain("high sculpted cheekbones");
    expect(elfSystem).toContain("narrow tapering chin");
    expect(elfSystem).toContain("fine straight brows");
    expect(elfSystem).toContain(
      "slightly tilted/upswept almond-shaped luminous eyes (pale amber, slate-grey, sea-green, or silver-blue)",
    );
    expect(elfSystem).toContain(
      "centuries-old, serene, and ageless with smooth, unweathered skin",
    );
    expect(elfSystem).toContain(
      "knowing gaze, poised bearing, and silver-white hair rather than human wrinkles, deep nasolabial folds, or sun-weathered skin",
    );
    expect(elfSystem).toContain(
      "straight, sleek, glossy, lustrous, or intricately woven/braided hair (even when silver or white) rather than loose/frizzy curls",
    );
    expect(elfSystem).toContain(
      "deliberate, fine-woven, botanical or geometric medieval fantasy attire (fine-woven wool, muted silk, embroidered velvet, slender silver or brass leaf-motif clasps, sleeker high-collared lines) rather than coarse homespun peasant wool/linen",
    );
    expect(elfSystem).not.toMatch(/\byouthful\b/i);
    expect(elfSystem).not.toMatch(
      /\borc\b|\btusks?\b|\bgoliath\b|\baasimar\b|\btiefling\b|\bdragonborn\b/i,
    );

    const halfElfMessages = buildNpcVisualIdentityMessages({
      genre: "fantasy",
      archetype: "half-elf+ranger",
      requiredPrimary: ["half-elf", "ranger"],
      requiredDemographic: ["adult", "male"],
      optionalCues: [],
      composition: {
        ...BASE_COMPOSITION,
        genderPresentation: "male",
      },
    });
    const halfElfSystem = halfElfMessages[0]?.content ?? "";
    expect(halfElfSystem).toContain(
      "half-elf: subtly/moderately tapered ears and refined angular features blending human warmth with elven poise",
    );
    expect(halfElfSystem).not.toContain("centuries-old, serene, and ageless");

    const agedElfProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "elf+scholar",
      requiredPrimary: ["elf", "scholar"],
      requiredDemographic: ["aged", "female"],
      optionalCues: [],
    };
    const agedElfIdentity = makeIdentity({
      apparentAge: "centuries-old, serene, and ageless",
      physique: "lean, poised build",
      presentation: "female",
      faceMorphology:
        "high sculpted cheekbones, narrow tapering chin, fine straight brows, slightly upswept almond-shaped luminous silver-blue eyes",
      hairAndGrooming:
        "lustrous silver-white hair intricately braided back from clearly exposed backward-swept tapered ears",
      complexionAndMarks: "smooth, unweathered fair skin",
      attireAndAccessories:
        "high-collared muted silk and embroidered velvet robes fastened with slender silver leaf-motif clasps, carrying a parchment scroll",
      speciesTraits:
        "long, finely tapered backward-swept ears, luminous almond-shaped eyes, ageless elven poise",
    });
    const validAgedElf = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An aged female elf scholar of centuries-old, serene, and ageless bearing, lean poised build, long finely tapered backward-swept ears clearly exposed, high sculpted cheekbones, narrow tapering chin, fine straight brows, slightly upswept almond-shaped luminous silver-blue eyes, lustrous silver-white hair intricately braided back, smooth unweathered skin, wearing high-collared muted silk and embroidered velvet robes with slender silver leaf-motif clasps and holding a parchment scroll, waist-up framing, eye-level angle, warm ambient light",
        ),
        identity: agedElfIdentity,
      },
      agedElfProposal,
      {
        composition: {
          ...BASE_COMPOSITION,
          age: "aged",
          framing: "waist-up",
        },
      },
    );
    expect(validAgedElf.ok).toBe(true);

    const youthfulWordRejected = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An aged female elf scholar with youthful smooth skin, long finely tapered ears, silver-white braided hair, muted silk robes with silver leaf clasps, waist-up framing, eye-level angle, warm ambient light",
        ),
        identity: {
          ...agedElfIdentity,
          apparentAge: "ageless with a youthful appearance",
        },
      },
      agedElfProposal,
      {
        composition: {
          ...BASE_COMPOSITION,
          age: "aged",
          framing: "waist-up",
        },
      },
    );
    expect(youthfulWordRejected.ok).toBe(false);
    if (!youthfulWordRejected.ok) {
      expect(youthfulWordRejected.issues.join(" ")).toContain(
        'conflicts with age axis "aged"',
      );
    }
  });

  it("validates upgraded aasimar, goliath, orc, and half-orc payloads within prompt length and identity byte budgets", () => {
    const baseCtx = {
      composition: {
        age: "adult",
        genderPresentation: "male",
        physique: "broad-stocky",
        framing: "waist-up",
        cameraAngle: "eye-level",
        lightingMood: "warm-ambient",
      },
    } as const;

    const aasimarRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult male aasimar smith in his thirties, broad, stocky frame, pupilless luminous pale-gold eyes, subtle pearlescent skin sheen, silver-gold hair streaks through dark waves, fine glowing geometric celestial markings along his temples and collarbone, and a faint floating halo ring behind his shoulders, wearing a soot-smudged leather apron over linen sleeves, waist-up framing, eye-level angle, warm ambient forge light",
        ),
        identity: makeIdentity({
          apparentAge: "mid thirties",
          physique: "broad-shouldered, stocky build",
          presentation: "male",
          faceMorphology:
            "pupilless luminous pale-gold eyes, strong nose, calm expression",
          hairAndGrooming: "dark waves threaded with silver-gold hair streaks",
          complexionAndMarks:
            "pearlescent skin sheen with fine glowing geometric celestial markings at temples",
          attireAndAccessories:
            "heavy leather apron over rolled linen shirt and blacksmith hammer",
          speciesTraits:
            "pupilless glowing pale-gold eyes, temple celestial markings, faint floating halo ring",
        }),
      },
      {
        genre: "fantasy",
        archetype: "aasimar+smith",
        requiredPrimary: ["aasimar", "smith"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
      },
      baseCtx,
    );
    expect(aasimarRes.ok).toBe(true);

    const goliathRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult male goliath guard in his thirties, massive 7-8 ft half-giant neck and shoulder scale dwarfing the stone doorway behind him, naturally bald scalp with bony pebble-like lithoderm ridges along his brow and temples, granite mottled skin crossed by bold symmetrical dark-charcoal geometric skin bands, steel breastplate, waist-up framing, eye-level angle, warm ambient torchlight",
        ),
        identity: makeIdentity({
          apparentAge: "late thirties",
          physique: "towering half-giant, massive broad-shouldered build",
          presentation: "male",
          faceMorphology:
            "heavy square jaw, grey eyes, bony pebble-like lithoderm ridges along brow",
          hairAndGrooming: "naturally bald scalp with lithoderm temple ridges",
          complexionAndMarks:
            "granite mottled skin with symmetrical dark-charcoal natural geometric bands",
          attireAndAccessories: "brushed steel breastplate and wool cloak",
          speciesTraits:
            "7-8 ft half-giant scale, stone-toned skin bands, brow lithoderm ridges",
        }),
      },
      {
        genre: "fantasy",
        archetype: "goliath+guard",
        requiredPrimary: ["goliath", "guard"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
      },
      baseCtx,
    );
    expect(goliathRes.ok).toBe(true);

    const goliathWithTusks = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult male goliath guard in his thirties, massive 7-8 ft half-giant neck and shoulder scale, granite mottled skin with dark-charcoal geometric bands, protruding ivory lower tusks, steel breastplate, waist-up framing, eye-level angle",
        ),
        identity: makeIdentity({
          apparentAge: "late thirties",
          physique: "towering half-giant, massive broad-shouldered build",
          presentation: "male",
          faceMorphology: "heavy jaw with small lower tusks, grey eyes",
          hairAndGrooming: "naturally bald scalp with lithoderm temple ridges",
          complexionAndMarks:
            "granite mottled skin with symmetrical dark-charcoal natural geometric bands",
          attireAndAccessories: "brushed steel breastplate and wool cloak",
          speciesTraits:
            "7-8 ft half-giant scale, stone-toned skin bands, lower tusks",
        }),
      },
      {
        genre: "fantasy",
        archetype: "goliath+guard",
        requiredPrimary: ["goliath", "guard"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
      },
      baseCtx,
    );
    expect(goliathWithTusks.ok).toBe(false);
    if (!goliathWithTusks.ok) {
      expect(goliathWithTusks.issues.join(" ")).toContain(
        'contradict ancestry "goliath"',
      );
    }

    const orcRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult male orc warrior in his forties, thick muscular neck and traps, heavy-boned facial anatomy with thick overhanging brow ridge, broad flattened nasal bridge, wide jutting square mandible, heavy protruding ivory lower tusks curving over the lower lip, broad ruggedly flared tapered ears, matte slate-green skin, iron-studded leather harness, waist-up framing, eye-level angle, warm ambient firelight",
        ),
        identity: makeIdentity({
          apparentAge: "early forties",
          physique: "thick-necked, heavily muscled broad build",
          presentation: "male",
          faceMorphology:
            "thick overhanging brow ridge, broad rugged nasal bridge, wide jutting square jaw",
          hairAndGrooming: "coarse black topknot pulled tight at the crown",
          complexionAndMarks: "matte slate-green weathered skin",
          attireAndAccessories: "iron-studded boiled leather harness",
          speciesTraits:
            "heavy protruding ivory lower tusks, heavy brow ridge, broad flared tapered ears",
        }),
      },
      {
        genre: "fantasy",
        archetype: "orc+warrior",
        requiredPrimary: ["orc", "warrior"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
      },
      baseCtx,
    );
    expect(orcRes.ok).toBe(true);

    const halfOrcRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female half-orc smith in her thirties, broad, stocky frame with thick muscular neck, heavy brow ridge, flattened nasal bridge, wide square mandible with sturdy unmistakable ivory lower tusks curving over the lower lip, ruggedly tapered ears, matte ash-grey skin, canvas apron over smithing tunic, waist-up framing, eye-level angle, warm ambient hearth glow",
        ),
        identity: makeIdentity({
          apparentAge: "mid thirties",
          physique: "broad, stocky, thick-necked muscular build",
          presentation: "female",
          faceMorphology:
            "heavy brow ridge, broad nasal bridge, wide square mandible",
          hairAndGrooming: "short black hair swept back from temples",
          complexionAndMarks: "matte ash-grey skin",
          attireAndAccessories: "soot-dusted canvas smithing apron",
          speciesTraits:
            "sturdy protruding ivory lower tusks, heavy brow, ruggedly tapered ears",
        }),
      },
      {
        genre: "fantasy",
        archetype: "half-orc+smith",
        requiredPrimary: ["half-orc", "smith"],
        requiredDemographic: ["adult", "female"],
        optionalCues: [],
      },
      {
        composition: {
          ...baseCtx.composition,
          genderPresentation: "female",
        },
      },
    );
    expect(halfOrcRes.ok).toBe(true);

    const systemPrompt =
      buildNpcVisualIdentityMessages({
        genre: "fantasy",
        archetype: "orc+warrior",
        requiredPrimary: ["orc", "warrior"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
        composition: { ...BASE_COMPOSITION, ...baseCtx.composition },
      })[0]?.content ?? "";
    expect(systemPrompt).toContain("under 1,400 bytes");
    expect(systemPrompt).toContain("under 220 chars");

    // Rich ~180-char multi-signal speciesTraits passes validateNpcPortraitEnrichment cleanly
    const richOrcSpeciesTraits =
      "clearly protruding ivory lower tusks curving over lower lip, heavy overhanging brow ridge, broad flattened nasal bridge, matte sage-green skin, and broad ruggedly flared ears";
    expect(richOrcSpeciesTraits.length).toBeGreaterThan(170);
    expect(richOrcSpeciesTraits.length).toBeLessThanOrEqual(240);
    const richOrcRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult male orc warrior in his thirties, broad, stocky frame, clearly protruding ivory lower tusks curving over his lower lip, thick overhanging brow ridge, broad flattened nasal bridge, matte sage-green skin, and broad ruggedly flared ears, wearing riveted leather brigandine over chainmail, waist-up framing, eye-level angle, warm ambient light",
        ),
        identity: makeIdentity({
          apparentAge: "mid thirties",
          physique: "heavy-muscled, broad-stocky build",
          presentation: "male",
          faceMorphology:
            "heavy-boned brow ridge, broad flattened nasal bridge, wide jutting square jaw",
          hairAndGrooming: "coarse black topknot braided with iron rings",
          complexionAndMarks: "matte sage-green skin with weathered scars",
          attireAndAccessories:
            "riveted boiled-leather brigandine over chainmail hauberk and war-belt",
          speciesTraits: richOrcSpeciesTraits,
        }),
      },
      {
        genre: "fantasy",
        archetype: "orc+warrior",
        requiredPrimary: ["orc", "warrior"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
      },
      baseCtx,
    );
    expect(richOrcRes.ok).toBe(true);

    // Negative check: speciesTraits > 240 chars still fails validateNpcPortraitEnrichment
    const overSpeciesTraits = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult male orc warrior in his thirties, broad, stocky frame, clearly protruding ivory lower tusks, thick brow ridge, matte sage-green skin, leather brigandine, waist-up framing, eye-level angle, warm ambient light",
        ),
        identity: makeIdentity({
          presentation: "male",
          physique: "broad, stocky build",
          speciesTraits: `ivory lower tusks, ${"x".repeat(230)}`,
        }),
      },
      {
        genre: "fantasy",
        archetype: "orc+warrior",
        requiredPrimary: ["orc", "warrior"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
      },
      baseCtx,
    );
    expect(overSpeciesTraits.ok).toBe(false);

    // Negative check: prompt exceeding max char contract fails validation
    const tooLongPrompt = validPromptFor(
      `An adult male aasimar smith in his thirties, ${"detailed celestial filigree ".repeat(65)}waist-up framing, eye-level angle`,
    );
    const overLimit = validateNpcPortraitEnrichment(
      {
        prompt: tooLongPrompt,
        identity: makeIdentity({
          presentation: "male",
          physique: "broad, stocky build",
          speciesTraits: "luminous pale-gold eyes and floating halo ring",
        }),
      },
      {
        genre: "fantasy",
        archetype: "aasimar+smith",
        requiredPrimary: ["aasimar", "smith"],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
      },
      baseCtx,
    );
    expect(overLimit.ok).toBe(false);
    if (!overLimit.ok) {
      expect(overLimit.issues.join(" ")).toContain("1400");
    }
  });

  it("accepts #5975 halfling clerics A & B, dragonborn noble, ordinary unmarked skin, and natural cord/knot/cutlass prose", () => {
    // Halfling Cleric A (standing, high-angle, three-quarter, boots without conflicting bare feet)
    const clericAProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "halfling+cleric",
      requiredPrimary: ["halfling", "cleric"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["lantern"],
    };
    const clericARes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female halfling cleric in her mid forties, sturdy build, rounded cheerful face with clear warm brown unmarked skin and dark cropped curls, wearing plain homespun vestments and sturdy leather boots while holding a hooded brass lantern, standing upright in three-quarter length framing from a subtle high-angle perspective, calm welcoming expression, soft warm lantern glow",
        ),
        identity: makeIdentity({
          apparentAge: "mid forties",
          physique: "sturdy, compact build",
          faceMorphology: "rounded cheeks, warm brown eyes, broad bridge",
          hairAndGrooming:
            "short cropped dark curls tucked behind pointed ears",
          complexionAndMarks: "warm brown, unmarked skin",
          attireAndAccessories:
            "homespun grey vestments, sturdy leather boots, brass lantern",
          speciesTraits: "diminutive halfling stature and lightly pointed ears",
        }),
      },
      clericAProposal,
      {
        composition: {
          age: "adult",
          genderPresentation: "female",
          physique: "broad-stocky",
          framing: "three-quarter",
          cameraAngle: "high-angle",
          lightingMood: "warm-ambient",
        },
      },
    );
    expect(clericARes.ok).toBe(true);

    // Halfling Cleric B (working at a bench, side-profile, environmental framing)
    const clericBProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "halfling+cleric",
      requiredPrimary: ["halfling", "cleric"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["apron", "herbs", "bench"],
    };
    const clericBRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female halfling cleric in her late fifties, weathered hands sorting dried herbs over a timber bench in a canvas apron over wool robes, silver-streaked black hair tied in a practical bun, ordinary clear olive skin, environmental three-quarter framing from an off-center side-profile camera angle, focused expression, diffused daylight",
        ),
        identity: makeIdentity({
          apparentAge: "late fifties",
          physique: "compact, steady build",
          faceMorphology: "soft jaw, calm dark eyes, fine laugh lines",
          hairAndGrooming: "silver-streaked black hair in a practical low bun",
          complexionAndMarks: "ordinary clear olive skin",
          attireAndAccessories:
            "canvas apron over wool robes, bundles of herbs on timber bench",
          speciesTraits: "halfling proportions",
        }),
      },
      clericBProposal,
      {
        composition: {
          age: "adult",
          genderPresentation: "female",
          physique: "average-build",
          framing: "environmental-medium",
          cameraAngle: "side-profile",
          lightingMood: "overcast-soft",
        },
      },
    );
    expect(clericBRes.ok).toBe(true);

    // Dragonborn noble
    const dragonbornRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An aged male dragonborn noble in his late fifties, tall broad-shouldered scaled figure with burnished bronze snout, swept-back cranial ridges, and deep crimson silk mantle pinned with a tarnished family signet, seated at a carved timber table in waist-up half-body framing, eye-level camera angle, guarded gaze, rim lighting",
        ),
        identity: makeIdentity({
          apparentAge: "late fifties",
          physique: "broad-shouldered, imposing build",
          presentation: "male",
          faceMorphology:
            "angular bronze-scaled muzzle, slit gold pupils, weathered brow ridges",
          hairAndGrooming: "cleanly groomed cranial crests and horn-spurs",
          complexionAndMarks:
            "dull bronze scales with matte patina along the jaw",
          attireAndAccessories:
            "deep crimson velvet mantle, silver signet brooch, high collar",
          speciesTraits:
            "dragonborn scaled muzzle, sweeping cranial horns, clawed fingers",
        }),
      },
      {
        genre: "fantasy",
        archetype: "dragonborn+noble",
        requiredPrimary: ["dragonborn", "noble"],
        requiredDemographic: ["male", "aged"],
        optionalCues: [],
      },
      {
        composition: {
          age: "aged",
          genderPresentation: "male",
          physique: "broad-stocky",
          framing: "waist-up",
          cameraAngle: "eye-level",
        },
      },
    );
    expect(dragonbornRes.ok).toBe(true);

    // Half-elf rogue with cord, knot, cutlass expressed in natural prose
    const pirateRogueRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female half-elf rogue in her twenties, lean wiry build, subtly pointed ears, dark brown wavy hair tucked under a salt-stained cap, ordinary unmarked tan skin, weathered canvas coat cinched with a knotted cord belt and curved cutlass at her hip, three-quarter framing, glancing over her shoulder, overcast daylight",
        ),
        identity: makeIdentity({
          apparentAge: "mid twenties",
          physique: "lean, wiry build",
          faceMorphology: "narrow chin, alert grey eyes, straight nose",
          hairAndGrooming:
            "wavy dark brown hair tucked beneath a salt-stained cap",
          complexionAndMarks: "ordinary unmarked tan skin",
          attireAndAccessories:
            "canvas coat with knotted cord sash and curved cutlass",
          speciesTraits: "subtly tapered half-elf ears",
        }),
      },
      {
        genre: "pirate",
        archetype: "half-elf+rogue",
        requiredPrimary: ["half-elf", "rogue"],
        requiredDemographic: ["female", "adult"],
        optionalCues: ["cord", "knot", "cutlass"],
      },
      {
        composition: {
          age: "adult",
          genderPresentation: "female",
          physique: "lean-wiry",
          framing: "three-quarter",
          cameraAngle: "three-quarter-angle",
        },
      },
    );
    expect(pirateRogueRes.ok).toBe(true);
  });

  it("allows pointed ears on half-orc and orc while still blocking elven ears", () => {
    const halfOrcProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "half-orc+warrior",
      requiredPrimary: ["half-orc", "warrior"],
      requiredDemographic: ["adult", "female"],
      optionalCues: ["scarred"],
    };
    const halfOrcIdentity = makeIdentity({
      apparentAge: "late twenties",
      physique: "broad-shouldered, muscular build",
      faceMorphology: "strong jaw, small lower tusks, amber eyes, heavy brow",
      hairAndGrooming: "dark braided hair shaved at the temples",
      complexionAndMarks: "muted olive-grey skin with a healed brow scar",
      attireAndAccessories: "dented steel pauldrons over boiled leather armor",
      speciesTraits: "pointed ears and subtle lower tusks",
    });

    const accepted = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female half-orc warrior in her late twenties, broad-shouldered muscular build, pointed ears, subtle lower tusks, olive-grey skin with a healed scar across her brow, dark braided hair, wearing dented steel pauldrons over boiled leather armor, waist-up framing, eye-level angle, focused gaze, warm torchlight",
        ),
        identity: halfOrcIdentity,
      },
      halfOrcProposal,
      {
        composition: {
          age: "adult",
          genderPresentation: "female",
          physique: "broad-stocky",
          framing: "waist-up",
          cameraAngle: "eye-level",
        },
      },
    );
    expect(accepted.ok).toBe(true);

    const elvenEarsRejected = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female half-orc warrior in her late twenties, broad-shouldered muscular build, long elven ears, subtle lower tusks, olive-grey skin with a healed scar across her brow, dark braided hair, wearing dented steel pauldrons over boiled leather armor, waist-up framing, eye-level angle, focused gaze",
        ),
        identity: {
          ...halfOrcIdentity,
          speciesTraits: "long elven ears and subtle lower tusks",
        },
      },
      halfOrcProposal,
      {
        composition: {
          age: "adult",
          genderPresentation: "female",
          physique: "broad-stocky",
          framing: "waist-up",
          cameraAngle: "eye-level",
        },
      },
    );
    expect(elvenEarsRejected.ok).toBe(false);
    if (!elvenEarsRejected.ok) {
      expect(elvenEarsRejected.issues.join(" ")).toContain(
        'contradict ancestry "half-orc"',
      );
    }
  });

  it("bypasses ANCESTRY_CONFLICTS when enforceAncestryConflicts is false while enforcing when true or omitted", () => {
    const halfOrcProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "half-orc+warrior",
      requiredPrimary: ["half-orc", "warrior"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
    };
    const conflictingPayload = {
      prompt: validPromptFor(
        "An adult female half-orc warrior in her late twenties, long elven ears, olive-grey skin, dark braided hair, leather armor, waist-up framing, eye-level angle",
      ),
      identity: makeIdentity({
        apparentAge: "late twenties",
        physique: "broad-shouldered build",
        speciesTraits: "long elven ears",
      }),
    };
    const baseCtx = {
      composition: {
        age: "adult",
        genderPresentation: "female",
        physique: "broad-stocky",
        framing: "waist-up",
        cameraAngle: "eye-level",
      },
    };

    expect(
      validateNpcPortraitEnrichment(conflictingPayload, halfOrcProposal, {
        ...baseCtx,
        enforceAncestryConflicts: false,
      }).ok,
    ).toBe(true);

    const enforcedExplicit = validateNpcPortraitEnrichment(
      conflictingPayload,
      halfOrcProposal,
      { ...baseCtx, enforceAncestryConflicts: true },
    );
    expect(enforcedExplicit.ok).toBe(false);
    if (!enforcedExplicit.ok) {
      expect(enforcedExplicit.issues).toContain(
        'Identity traits contradict ancestry "half-orc"',
      );
      expect(enforcedExplicit.issues).toContain(
        'Prompt traits contradict ancestry "half-orc"',
      );
    }

    const humanProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "guard",
      requiredPrimary: ["guard"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
    };
    const humanWithTraits = makeIdentity({
      speciesTraits: "pointed ears",
    });
    expect(
      validateNpcVisualIdentity(humanWithTraits, humanProposal, {
        ...baseCtx,
        enforceAncestryConflicts: false,
      }).ok,
    ).toBe(true);
    expect(
      validateNpcVisualIdentity(humanWithTraits, humanProposal, baseCtx).ok,
    ).toBe(false);
  });

  it("rejects punctuation artefacts, raw axis slugs, raw token dumps, out-of-crop feet/tails, and boots+bare-feet", () => {
    const tieflingProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "tiefling+rogue",
      requiredPrimary: ["tiefling", "rogue"],
      requiredDemographic: ["androgynous", "adult"],
      optionalCues: ["cord", "knot", "cutlass"],
    };
    const tieflingId = makeIdentity({
      apparentAge: "early thirties",
      physique: "lean, wiry build",
      presentation: "androgynous",
      speciesTraits: "curved horns and spade-tipped tail",
    });

    const badCloseUp = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "Adult, around 30., Androgynous tiefling rogue with focused-calm expression in tight close-up head-and-shoulders framing, bare furred feet in leather boots, long tail and coin pouch at waist, carrying cord knot cutlass",
        ),
        identity: tieflingId,
      },
      tieflingProposal,
      {
        composition: {
          age: "adult",
          genderPresentation: "androgynous",
          physique: "lean-wiry",
          framing: "close-up",
          cameraAngle: "high-angle",
          lightingMood: "overcast-soft",
        },
      },
    );
    expect(badCloseUp.ok).toBe(false);
    if (!badCloseUp.ok) {
      const joined = badCloseUp.issues.join("\n");
      expect(joined).toContain("malformed punctuation");
      expect(joined).toContain("internal composition axis slugs");
      expect(joined).toContain("raw cue token dump");
      expect(joined).toContain("boots and bare or furred feet");
      expect(joined).toContain("out-of-frame");
      expect(joined).toContain("tail");
      expect(joined).toContain("coin pouch");
    }

    // Side-profile + front-facing conflict & overcast-soft + moonlit conflict
    const conflictRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult androgynous tiefling rogue in waist-up framing, straight-on front-facing view under cold moonlit shadows, wearing knotted cord sash and steel cutlass",
        ),
        identity: tieflingId,
      },
      tieflingProposal,
      {
        composition: {
          age: "adult",
          genderPresentation: "androgynous",
          physique: "lean-wiry",
          framing: "waist-up",
          cameraAngle: "side-profile",
          lightingMood: "overcast-soft",
        },
      },
    );
    expect(conflictRes.ok).toBe(false);
    if (!conflictRes.ok) {
      expect(conflictRes.issues.join(" ")).toMatch(/side-profile/i);
      expect(conflictRes.issues.join(" ")).toMatch(/overcast-soft/i);
    }

    // Front-facing succeeds with viewer-facing prose (even when lit from behind) and flags side-profile/facing-away conflicts
    const frontFacingValid = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult androgynous tiefling rogue in waist-up framing, front-facing portrait oriented toward the viewer, lit from behind under overcast soft daylight, wearing knotted cord sash and steel cutlass",
        ),
        identity: tieflingId,
      },
      tieflingProposal,
      {
        composition: {
          age: "adult",
          genderPresentation: "androgynous",
          physique: "lean-wiry",
          framing: "waist-up",
          cameraAngle: "front-facing",
          lightingMood: "overcast-soft",
        },
      },
    );
    expect(frontFacingValid.ok).toBe(true);

    for (const badAnglePhrase of [
      "off-center side-profile camera angle",
      "profile view",
      "facing away",
      "viewed from behind",
    ]) {
      const frontFacingConflict = validateNpcPortraitEnrichment(
        {
          prompt: validPromptFor(
            `An adult androgynous tiefling rogue in waist-up framing, ${badAnglePhrase} under overcast soft daylight, wearing knotted cord sash and steel cutlass`,
          ),
          identity: tieflingId,
        },
        tieflingProposal,
        {
          composition: {
            age: "adult",
            genderPresentation: "androgynous",
            physique: "lean-wiry",
            framing: "waist-up",
            cameraAngle: "front-facing",
            lightingMood: "overcast-soft",
          },
        },
      );
      expect(frontFacingConflict.ok).toBe(false);
      if (!frontFacingConflict.ok) {
        expect(frontFacingConflict.issues.join(" ")).toMatch(/front-facing/i);
      }
    }
  });

  it("enforces Apolonia nationality, explicit appearance facets, and preservedIdentity consistency across prompt and identity", () => {
    const apoloniaContext = makeContext({
      nationality: {
        requirement: "requested",
        values: ["filipino"],
        status: "explicit",
      },
      complexion: {
        requirement: "requested",
        value: "dark-brown",
        status: "explicit",
      },
      hairColour: {
        requirement: "requested",
        values: ["black"],
        status: "explicit",
      },
    });
    const apoloniaProposal: PortraitProposalLike = {
      genre: "contemporary",
      archetype: "forensic-accountant",
      requiredPrimary: ["forensic-accountant"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
      identityContext: apoloniaContext,
    };
    const apoloniaId = makeIdentity({
      complexionAndMarks: "rich dark-brown unmarked skin",
      hairAndGrooming: "jet-black wavy hair pinned in a low chignon",
      attireAndAccessories: "tailored charcoal blazer and audit lanyard",
    });

    // Missing nationality in prompt -> rejected
    const missingNationality = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female forensic accountant in her early thirties with rich dark-brown unmarked skin and jet-black hair, tailored charcoal blazer, medium close-up chest-up framing, eye-level camera angle",
          "contemporary",
        ),
        identity: apoloniaId,
      },
      apoloniaProposal,
      { composition: { ...BASE_COMPOSITION, framing: "medium-close" } },
    );
    expect(missingNationality.ok).toBe(false);

    // Valid Apolonia prompt -> accepted
    const validApolonia = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female Filipino forensic accountant in her early thirties with rich dark-brown unmarked skin and jet-black wavy hair pinned in a low chignon, tailored charcoal blazer, medium close-up chest-up framing, eye-level camera angle",
          "contemporary",
        ),
        identity: apoloniaId,
      },
      apoloniaProposal,
      { composition: { ...BASE_COMPOSITION, framing: "medium-close" } },
    );
    expect(validApolonia.ok).toBe(true);

    // Vary composition drift against preservedIdentity (on open visual facets) -> rejected
    const openVisualProposal: PortraitProposalLike = {
      ...apoloniaProposal,
      identityContext: makeContext({
        nationality: apoloniaContext.facets.nationality,
      }),
    };
    const driftedVariation = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female Filipino forensic accountant in her fifties with pale porcelain skin and blonde hair, tailored charcoal blazer, waist-up framing, low-angle perspective",
          "contemporary",
        ),
        identity: makeIdentity({
          apparentAge: "mid fifties",
          complexionAndMarks: "pale porcelain skin",
          hairAndGrooming: "shoulder-length blonde hair",
        }),
      },
      openVisualProposal,
      {
        composition: { ...BASE_COMPOSITION, framing: "waist-up" },
        preservedIdentity: apoloniaId,
      },
    );
    expect(driftedVariation.ok).toBe(false);
    if (!driftedVariation.ok) {
      expect(driftedVariation.issues.join(" ")).toMatch(/preservedIdentity/i);
    }
  });

  it("allows hyphenated year-old ages and inanimate old props for young portraits while rejecting genuinely aged descriptors", () => {
    const youngFemaleProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "courier",
      requiredPrimary: ["courier"],
      requiredDemographic: ["female", "young"],
      optionalCues: [],
    };
    const youngComposition = {
      ...BASE_COMPOSITION,
      age: "young" as const,
      framing: "three-quarter" as const,
    };

    for (const [apparentAge, promptBody] of [
      [
        "22-year-old",
        "A young female courier, a 22-year-old woman in an old leather coat leaning against an old stone archway, lean wiry build, waist-up three-quarter framing, eye-level angle",
      ],
      [
        "19-year-old",
        "A young 19-year-old female courier wearing an old leather coat and old boots beside old stone steps, lean wiry build, three-quarter framing, eye-level angle",
      ],
    ] as const) {
      const res = validateNpcPortraitEnrichment(
        {
          prompt: validPromptFor(promptBody),
          identity: makeIdentity({
            apparentAge,
            attireAndAccessories: "old leather coat and worn leather boots",
          }),
        },
        youngFemaleProposal,
        { composition: youngComposition },
      );
      expect(res.ok).toBe(true);
    }

    const youngMaleProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "courier",
      requiredPrimary: ["courier"],
      requiredDemographic: ["male", "young"],
      optionalCues: [],
    };

    for (const [apparentAge, phrase, proposal, presentation] of [
      [
        "elderly",
        "An elderly female courier in an old coat, lean wiry build, three-quarter framing, eye-level angle",
        youngFemaleProposal,
        "female",
      ],
      [
        "old man",
        "An old man working as a courier in a leather coat, lean wiry build, three-quarter framing, eye-level angle",
        youngMaleProposal,
        "male",
      ],
      [
        "early twenties",
        "A young female courier in her fifties wearing a leather coat, lean wiry build, three-quarter framing, eye-level angle",
        youngFemaleProposal,
        "female",
      ],
      [
        "early twenties",
        "A young female courier in her sixties wearing a leather coat, lean wiry build, three-quarter framing, eye-level angle",
        youngFemaleProposal,
        "female",
      ],
      [
        "aged face",
        "A young female courier with an aged face wearing a leather coat, lean wiry build, three-quarter framing, eye-level angle",
        youngFemaleProposal,
        "female",
      ],
      [
        "early twenties",
        "An old woman working as a courier wearing a leather coat, lean wiry build, three-quarter framing, eye-level angle",
        youngFemaleProposal,
        "female",
      ],
      [
        "early twenties",
        "An old person working as a courier wearing a leather coat, lean wiry build, three-quarter framing, eye-level angle",
        youngFemaleProposal,
        "female",
      ],
      [
        "early twenties",
        "A young female courier among old folk wearing a leather coat, lean wiry build, three-quarter framing, eye-level angle",
        youngFemaleProposal,
        "female",
      ],
      [
        "early twenties",
        "A courier with old skin wearing a leather coat, lean wiry build, three-quarter framing, eye-level angle",
        youngFemaleProposal,
        "female",
      ],
    ] as const) {
      const rejected = validateNpcPortraitEnrichment(
        {
          prompt: validPromptFor(phrase),
          identity: makeIdentity({ apparentAge, presentation }),
        },
        proposal,
        {
          composition: {
            ...youngComposition,
            genderPresentation: presentation,
          },
        },
      );
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) {
        expect(rejected.issues.join(" ")).toContain('age axis "young"');
      }
    }
  });

  it("classifies urban-noir as tech for modern attire and guides vampiric traits without overriding requested complexions", () => {
    expect(genreStyleBucket("urban-noir")).toBe("tech");
    expect(genreStyleBucket("horror")).toBe("historical");

    const messages = buildNpcVisualIdentityMessages({
      genre: "urban-noir",
      archetype: "vampire-enforcer",
      requiredPrimary: ["vampire", "enforcer"],
      requiredDemographic: ["adult", "female", "deep brown skin"],
      optionalCues: ["leather-jacket"],
      composition: BASE_COMPOSITION,
    });
    const systemPrompt = messages[0]?.content ?? "";
    expect(systemPrompt).toContain("vampire/dhampir/revenant/thin-blood/ghoul");
    expect(systemPrompt).toContain(
      "preserving any explicitly requested skin tone or complexion faithfully",
    );
  });

  it("scopes medieval-fantasy era wardrobe, props, and arms guidance to fantasy and dark-fantasy only", () => {
    for (const genre of [
      "fantasy",
      "dark-fantasy",
      " Fantasy ",
      "DARK-FANTASY",
    ]) {
      const messages = buildNpcVisualIdentityMessages({
        genre,
        archetype: "scholar",
        requiredPrimary: ["scholar"],
        requiredDemographic: ["adult", "female"],
        optionalCues: [],
        composition: BASE_COMPOSITION,
      });
      const systemPrompt = messages[0]?.content ?? "";
      expect(systemPrompt).toContain("Medieval-fantasy era discipline");
      expect(systemPrompt).toContain("tunics, laced doublets, tabards");
      expect(systemPrompt).toContain("goose-feather quills");
      expect(systemPrompt).toContain("gambeson, brigandine");
      expect(systemPrompt).toContain("waistcoat");
      expect(systemPrompt).toContain("fountain pen");
      expect(systemPrompt).toContain("flintlock");
    }

    for (const nonMedievalGenre of [
      "pirate",
      "western",
      "steampunk",
      "gothic-horror",
      "vampire",
      "cosmic-horror",
      "contemporary",
      "cyberpunk",
      "sci-fi",
      "post-apoc",
    ]) {
      const messages = buildNpcVisualIdentityMessages({
        genre: nonMedievalGenre,
        archetype: "scholar",
        requiredPrimary: ["scholar"],
        requiredDemographic: ["adult", "female"],
        optionalCues: [],
        composition: BASE_COMPOSITION,
      });
      expect(messages[0]?.content ?? "").not.toContain(
        "Medieval-fantasy era discipline",
      );
    }
  });

  it("accepts medieval-fantasy scholar and warrior prompts while rejecting Victorian/modern tailoring, stationery, and firearms", () => {
    const scholarProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "scholar",
      requiredPrimary: ["scholar"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
    };
    const scholarRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female scholar in her thirties, lean build, belted wool robes with wide sleeves and brass clasps over a linen tunic, holding a goose-feather quill beside an inkhorn, parchment scroll with wax seal, tallow candle, and wire-rimmed spectacles, waist-up framing, eye-level angle, warm ambient light",
        ),
        identity: makeIdentity({
          attireAndAccessories:
            "belted wool robes with brass clasps, wire-rimmed spectacles, goose-feather quill",
        }),
      },
      scholarProposal,
      {
        composition: {
          ...BASE_COMPOSITION,
          framing: "waist-up",
        },
      },
    );
    expect(scholarRes.ok).toBe(true);

    const warriorProposal: PortraitProposalLike = {
      genre: "dark-fantasy",
      archetype: "warrior",
      requiredPrimary: ["warrior"],
      requiredDemographic: ["adult", "male"],
      optionalCues: [],
    };
    const warriorRes = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult male warrior in his thirties, broad stocky frame, riveted plate over chainmail and padded gambeson, leather girdle pouch, heater shield strapped to his arm, steel sword and dagger at his hip, waist-up framing, eye-level angle, warm ambient light",
          "dark fantasy",
        ),
        identity: makeIdentity({
          presentation: "male",
          physique: "broad-shouldered, stocky build",
          attireAndAccessories:
            "riveted plate over chainmail and gambeson, heater shield, sword",
        }),
      },
      warriorProposal,
      {
        composition: {
          ...BASE_COMPOSITION,
          genderPresentation: "male",
          physique: "broad-stocky",
          framing: "waist-up",
        },
      },
    );
    expect(warriorRes.ok).toBe(true);

    // Non-flagged medieval prose words that share substrings with "pen", "holster", or "rifle"
    const boundarySafe = validateNpcPortraitEnrichment(
      {
        prompt: validPromptFor(
          "An adult female scholar in her thirties, lean build, open wool cloak fastened with a gold pendant, pensive expression beside a crimson pennant and an upholstered timber bench with parchment, waist-up framing, eye-level angle, warm ambient light",
        ),
        identity: makeIdentity({
          attireAndAccessories: "open wool cloak, gold pendant, linen tunic",
        }),
      },
      scholarProposal,
      {
        composition: {
          ...BASE_COMPOSITION,
          framing: "waist-up",
        },
      },
    );
    expect(boundarySafe.ok).toBe(true);

    // Flagged anachronisms in fantasy & dark-fantasy
    for (const anachronism of [
      "tailored waistcoat",
      "dark frock coat",
      "velvet tailcoat",
      "felt top hat",
      "silk cravat",
      "silk bow tie",
      "striped necktie",
      "folded handkerchief in a breast pocket",
      "brass pince-nez",
      "glass monocle",
      "chained pocket watch",
      "gold fountain pen",
      "cheap ballpoint",
      "brass pen in hand",
      "steel revolver",
      "dueling pistol",
      "long rifle",
      "heavy shotgun",
      "powder musket",
      "ornate flintlock",
      "leather holster",
      "brass zipper",
    ]) {
      for (const genre of ["fantasy", "dark-fantasy"] as const) {
        const rejected = validateNpcPortraitEnrichment(
          {
            prompt: validPromptFor(
              `An adult female scholar in her thirties, lean build, linen tunic with a ${anachronism}, waist-up framing, eye-level angle, warm ambient light`,
              genre.replaceAll("-", " "),
            ),
            identity: makeIdentity({
              attireAndAccessories: "linen tunic and leather belt",
            }),
          },
          { ...scholarProposal, genre },
          {
            composition: {
              ...BASE_COMPOSITION,
              framing: "waist-up",
            },
          },
        );
        expect(rejected.ok).toBe(false);
        if (!rejected.ok) {
          expect(rejected.issues.join(" ")).toContain(
            "Victorian/modern tailoring, stationery, or firearm anachronisms",
          );
        }
      }
    }

    // Non-medieval genres remain unaffected
    for (const [genre, attirePhrase] of [
      [
        "steampunk",
        "brass-buttoned waistcoat, monocle, pocket watch, and fountain pen",
      ],
      [
        "pirate",
        "weathered frock coat, silk cravat, and brass-mounted flintlock pistol",
      ],
      ["western", "wool waistcoat, leather holster, and six-shot revolver"],
      [
        "gothic-horror",
        "tailcoat, top hat, pince-nez, and silver pocket watch",
      ],
      [
        "contemporary",
        "zippered jacket with breast pocket, necktie, and ballpoint pen",
      ],
    ] as const) {
      const allowed = validateNpcPortraitEnrichment(
        {
          prompt: validPromptFor(
            `An adult female scholar in her thirties, lean build, wearing ${attirePhrase}, waist-up framing, eye-level angle, warm ambient light`,
            genre.replaceAll("-", " "),
          ),
          identity: makeIdentity({
            attireAndAccessories: attirePhrase,
          }),
        },
        { ...scholarProposal, genre },
        {
          composition: {
            ...BASE_COMPOSITION,
            framing: "waist-up",
          },
        },
      );
      expect(allowed.ok).toBe(true);
    }
  });

  it("injects divine domain visual guidance for divine roles and domain cues", () => {
    for (const role of ["cleric", "priest", "paladin", "cultist"] as const) {
      const messages = buildNpcVisualIdentityMessages({
        genre: "fantasy",
        archetype: role,
        requiredPrimary: [role],
        requiredDemographic: ["adult", "female"],
        optionalCues: [],
        composition: BASE_COMPOSITION,
      });
      const systemPrompt = messages[0]?.content ?? "";
      expect(systemPrompt).toContain("Divine domain visual language");
      for (const domain of [
        "sun:",
        "death:",
        "life:",
        "nature:",
        "tyranny:",
        "war:",
        "tempest:",
        "trickery:",
      ]) {
        expect(systemPrompt).toContain(domain);
      }
      expect(systemPrompt).not.toContain("Arcane school visual language");
    }

    const sunClericSystem =
      buildNpcVisualIdentityMessages({
        genre: "fantasy",
        archetype: "cleric",
        requiredPrimary: ["cleric"],
        requiredDemographic: ["adult", "female"],
        optionalCues: ["sun-domain", "sunburst-medallion"],
        composition: BASE_COMPOSITION,
      })[0]?.content ?? "";
    expect(sunClericSystem).toContain("Divine domain visual language");
    expect(sunClericSystem).toContain("sunburst bronze or gold medallion");
    expect(sunClericSystem).not.toContain("death:");
    expect(sunClericSystem).not.toContain("Arcane school visual language");
  });

  it("injects arcane school visual guidance for arcane roles and school cues", () => {
    for (const role of ["wizard", "mage", "sorcerer", "warlock"] as const) {
      const messages = buildNpcVisualIdentityMessages({
        genre: "fantasy",
        archetype: role,
        requiredPrimary: [role],
        requiredDemographic: ["adult", "male"],
        optionalCues: [],
        composition: BASE_COMPOSITION,
      });
      const systemPrompt = messages[0]?.content ?? "";
      expect(systemPrompt).toContain("Arcane school visual language");
      for (const school of [
        "necromancy:",
        "evocation:",
        "divination:",
        "illusion:",
        "abjuration:",
        "conjuration:",
        "transmutation:",
        "enchantment:",
      ]) {
        expect(systemPrompt).toContain(school);
      }
      expect(systemPrompt).not.toContain("Divine domain visual language");
    }

    const necromancerSystem =
      buildNpcVisualIdentityMessages({
        genre: "fantasy",
        archetype: "scholar",
        requiredPrimary: ["scholar"],
        requiredDemographic: ["adult", "female"],
        optionalCues: ["necromancy", "bone-tome"],
        composition: BASE_COMPOSITION,
      })[0]?.content ?? "";
    expect(necromancerSystem).toContain("Arcane school visual language");
    expect(necromancerSystem).toContain("bone-bound tome");
    expect(necromancerSystem).not.toContain("evocation:");
    expect(necromancerSystem).not.toContain("Divine domain visual language");
  });

  it("omits divine domain and arcane school guidance for unrelated roles", () => {
    for (const [role, optionalCues] of [
      ["smith", ["bearded", "hammer"]],
      ["guard", ["halberd", "scarred"]],
      ["fighter", ["lantern"]],
    ] as const) {
      const systemPrompt =
        buildNpcVisualIdentityMessages({
          genre: "fantasy",
          archetype: "cleric",
          requiredPrimary: [role],
          requiredDemographic: ["adult", "male"],
          optionalCues: [...optionalCues],
          composition: BASE_COMPOSITION,
        })[0]?.content ?? "";
      expect(systemPrompt).not.toContain("Divine domain visual language");
      expect(systemPrompt).not.toContain("Arcane school visual language");
    }
  });

  it("validates child age axis and rejects conflicting adult or elder descriptors", () => {
    const childProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "urchin",
      requiredPrimary: ["urchin"],
      requiredDemographic: ["female", "child"],
      optionalCues: [],
    };
    const childComposition = {
      ...BASE_COMPOSITION,
      age: "child" as const,
      framing: "three-quarter" as const,
    };

    for (const [apparentAge, promptBody] of [
      [
        "9-year-old child",
        "A 9-year-old female child urchin in a patched wool tunic beside old stone steps, lean wiry build, three-quarter framing, eye-level angle",
      ],
      [
        "aged 9",
        "A female child urchin aged 9 in a patched wool tunic beside old stone steps, lean wiry build, three-quarter framing, eye-level angle",
      ],
      [
        "aged nine",
        "A female child urchin aged nine in a patched wool tunic beside old stone steps, lean wiry build, three-quarter framing, eye-level angle",
      ],
    ] as const) {
      expect(
        validateNpcPortraitEnrichment(
          {
            prompt: validPromptFor(promptBody),
            identity: makeIdentity({
              apparentAge,
              attireAndAccessories:
                "patched wool tunic and worn leather satchel",
            }),
          },
          childProposal,
          { composition: childComposition },
        ).ok,
      ).toBe(true);
    }

    for (const conflictTerm of [
      "adult",
      "middle-aged",
      "elder",
      "elderly",
      "aged",
      "aged face",
      "aged 16",
      "aged 70",
      "twenties",
      "20s",
      "thirties",
      "30s",
      "forties",
      "40s",
      "fifties",
      "50s",
      "sixties",
      "60s",
      "seventies",
      "70s",
      "eighties",
      "80s",
      "geriatric",
    ]) {
      const res = validateNpcPortraitEnrichment(
        {
          prompt: validPromptFor(
            `A female urchin in a patched wool tunic (${conflictTerm}), lean wiry build, three-quarter framing, eye-level angle`,
          ),
          identity: makeIdentity({
            apparentAge: conflictTerm,
            attireAndAccessories: "patched wool tunic and worn leather satchel",
          }),
        },
        childProposal,
        { composition: childComposition },
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.issues.join(" ")).toContain('age axis "child"');
      }
    }
  });

  it("validates teen age axis and rejects conflicting child, middle-aged, or elder descriptors", () => {
    const teenProposal: PortraitProposalLike = {
      genre: "fantasy",
      archetype: "courier",
      requiredPrimary: ["courier"],
      requiredDemographic: ["male", "teen"],
      optionalCues: [],
    };
    const teenComposition = {
      ...BASE_COMPOSITION,
      age: "teen" as const,
      genderPresentation: "male" as const,
      framing: "three-quarter" as const,
    };

    for (const [apparentAge, promptBody] of [
      [
        "16-year-old teenager",
        "A 16-year-old male teenager working as a courier in a leather cloak, lean wiry build, three-quarter framing, eye-level angle",
      ],
      [
        "aged 16",
        "A male teenager aged 16 working as a courier in a leather cloak, lean wiry build, three-quarter framing, eye-level angle",
      ],
      [
        "aged sixteen",
        "A male teenager aged sixteen working as a courier in a leather cloak, lean wiry build, three-quarter framing, eye-level angle",
      ],
    ] as const) {
      expect(
        validateNpcPortraitEnrichment(
          {
            prompt: validPromptFor(promptBody),
            identity: makeIdentity({
              apparentAge,
              presentation: "male",
              attireAndAccessories: "weathered leather cloak and messenger bag",
            }),
          },
          teenProposal,
          { composition: teenComposition },
        ).ok,
      ).toBe(true);
    }

    for (const conflictTerm of [
      "child",
      "middle-aged",
      "elder",
      "elderly",
      "aged",
      "aged face",
      "aged 9",
      "aged 35",
      "thirties",
      "30s",
      "forties",
      "40s",
      "fifties",
      "50s",
      "sixties",
      "60s",
      "seventies",
      "70s",
      "eighties",
      "80s",
      "geriatric",
    ]) {
      const res = validateNpcPortraitEnrichment(
        {
          prompt: validPromptFor(
            `A male courier in a leather cloak (${conflictTerm}), lean wiry build, three-quarter framing, eye-level angle`,
          ),
          identity: makeIdentity({
            apparentAge: conflictTerm,
            presentation: "male",
            attireAndAccessories: "weathered leather cloak and messenger bag",
          }),
        },
        teenProposal,
        { composition: teenComposition },
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.issues.join(" ")).toContain('age axis "teen"');
      }
    }
  });
});
