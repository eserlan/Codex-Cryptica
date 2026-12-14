import { describe, expect, it } from "vitest";
import type { AdminNpcVisualIdentity } from "./admin-artwork";
import {
  assemblePortraitFromClauses,
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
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
  });
});
