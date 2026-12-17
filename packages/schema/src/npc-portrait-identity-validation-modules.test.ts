import { describe, expect, it } from "vitest";
import type { AdminNpcVisualIdentity } from "./admin-artwork";
import type {
  IdentityValidationContext,
  PortraitProposalLike,
} from "./npc-portrait-identity-types";
import { validateNpcVisualIdentity } from "./npc-visual-identity-validation";
import { validateNpcPortraitEnrichment } from "./npc-portrait-identity-validation";
import {
  checkExplicitHairColour,
  checkExplicitAppearance,
  checkExplicitIdentityAppearance,
} from "./npc-portrait-identity-appearance";
import { checkPromptFormatAndArtefacts } from "./npc-portrait-identity-prompt-format";
import { checkPromptSourceRequirements } from "./npc-portrait-identity-prompt-source";
import { checkPromptCompositionAndGenre } from "./npc-portrait-identity-prompt-composition";
import { checkPromptIdentityConsistency } from "./npc-portrait-identity-consistency";
import {
  escapeRegex,
  stripWeaponBeards,
  isExplicitFacet,
  resolveIdentityValidationMeta,
} from "./npc-portrait-identity-helpers";
import {
  AGE_CONFLICTS,
  ANCESTRY_CONFLICTS,
} from "./npc-portrait-identity-patterns";

const proposal: PortraitProposalLike = {
  genre: "fantasy",
  archetype: "scribe",
  requiredPrimary: ["scribe"],
  requiredDemographic: ["human"],
  optionalCues: [],
};
const context: IdentityValidationContext = {
  composition: {
    age: "adult",
    genderPresentation: "female",
    physique: "lean-wiry",
  },
};
const identity: AdminNpcVisualIdentity = {
  apparentAge: "early thirties",
  physique: "lean, poised build",
  presentation: "female",
  faceMorphology: "oval face with steady eyes and defined cheekbones",
  hairAndGrooming: "brown hair tucked behind her ear",
  complexionAndMarks: "warm tan skin with a small mole by the jaw",
  attireAndAccessories: "linen tunic with a bronze clasp",
};
const prompt =
  "A female scribe in her early thirties, with a lean build, brown hair tucked behind her ear, warm tan skin and a small mole by the jaw. She wears a linen tunic with a bronze clasp, seated at a wooden desk with a thoughtful expression. Vertical 3:4 portrait. No text, watermarks.";

function collect(check: (issues: string[]) => void): string[] {
  const issues: string[] = [];
  check(issues);
  return issues;
}

describe("extracted portrait validation modules", () => {
  it("normalizes empty species without mutating input and rejects invalid visual identities", () => {
    const raw = { ...identity, speciesTraits: null };
    expect(validateNpcVisualIdentity(raw, proposal, context)).toEqual({
      ok: true,
      value: identity,
    });
    expect(raw.speciesTraits).toBeNull();
    expect(validateNpcVisualIdentity([], proposal, context)).toEqual({
      ok: false,
      issues: ["Visual identity must be a JSON object"],
    });
    expect(
      validateNpcVisualIdentity(
        { ...identity, apparentAge: "elderly" },
        proposal,
        context,
      ).ok,
    ).toBe(false);
    expect(validateNpcVisualIdentity({}, proposal, context).ok).toBe(false);
  });

  it("preserves format rule order and accepts a coherent prompt", () => {
    expect(
      collect((issues) =>
        checkPromptFormatAndArtefacts(prompt, proposal, issues),
      ),
    ).toEqual([]);
    expect(
      collect((issues) =>
        checkPromptFormatAndArtefacts("bad", proposal, issues),
      ),
    ).toEqual([
      "Prompt is too short (minimum 120 chars)",
      'Prompt must specify vertical "3:4" portrait framing',
      'Prompt must preserve "No text, watermarks" constraints',
    ]);
  });

  it("enforces source cues but ignores bearded weapons", () => {
    const run = (text: string, ancestry: string | null, enforce = true) =>
      collect((issues) =>
        checkPromptSourceRequirements(
          text,
          proposal,
          ancestry,
          undefined,
          new Set(["clean-shaven"]),
          issues,
          enforce,
        ),
      );
    expect(run("A human scribe holding a bearded axe", "human")).toEqual([]);
    expect(run("A scribe with pointed ears", "human")).toEqual([
      'Prompt traits contradict ancestry "human"',
    ]);
    expect(run("A scribe with pointed ears", "human", false)).toEqual([]);
    expect(run("A traveller", "half-elf")).toEqual([
      'Prompt omits required ancestry "half-elf"',
      'Prompt omits required role or cue "scribe"',
    ]);
  });

  it("checks framing, lighting and genre with explicit lighting exceptions", () => {
    const run = (text: string, tokens = new Set<string>()) =>
      collect((issues) =>
        checkPromptCompositionAndGenre(
          text,
          {
            composition: {
              ...context.composition,
              framing: "close-up",
              lightingMood: "overcast-soft",
            },
          },
          "historical",
          tokens,
          issues,
        ),
      );
    expect(run("A female scribe in daylight")).toEqual([]);
    expect(run("A female scribe with boots, torchlit")).toEqual([
      'Prompt describes out-of-frame full-body or footwear details for "close-up" framing',
      'Prompt lighting conflicts with "overcast-soft" daylight',
    ]);
    expect(run("A female scribe, torchlit", new Set(["torchlit"]))).toEqual([]);
    expect(run("A female scribe with a smartphone")).toEqual([
      "Prompt includes modern/cyberpunk gear in a historical genre",
    ]);

    const runGenre = (text: string, genre?: string) =>
      collect((issues) =>
        checkPromptCompositionAndGenre(
          text,
          { composition: context.composition },
          "historical",
          new Set<string>(),
          issues,
          genre,
        ),
      );
    expect(runGenre("A female scribe in a waistcoat", "fantasy")).toEqual([
      "Prompt includes post-medieval Victorian/modern tailoring, stationery, or firearm anachronisms in a medieval fantasy genre",
    ]);
    expect(
      runGenre("A female scribe with a flintlock", "dark-fantasy"),
    ).toEqual([
      "Prompt includes post-medieval Victorian/modern tailoring, stationery, or firearm anachronisms in a medieval fantasy genre",
    ]);
    expect(runGenre("A female scribe in a waistcoat", "steampunk")).toEqual([]);
    expect(runGenre("A female scribe with a flintlock", "pirate")).toEqual([]);
    expect(runGenre("A female scribe with a revolver", "western")).toEqual([]);
    expect(runGenre("A female scribe in a waistcoat")).toEqual([]);
  });

  it("allows requested mixed hair colours and rejects overrides and unrequested baldness", () => {
    expect(
      collect((issues) =>
        checkExplicitIdentityAppearance(identity, undefined, issues),
      ),
    ).toEqual([]);
    expect(
      collect((issues) =>
        checkExplicitHairColour(
          "black hair and blonde streaks",
          ["black", "blonde"],
          false,
          issues,
        ),
      ),
    ).toEqual([]);
    expect(
      collect((issues) =>
        checkExplicitHairColour("blonde hair", ["black"], false, issues),
      ),
    ).toEqual([
      'hairAndGrooming overrides explicit requested hairColour "black"',
    ]);
    expect(
      collect((issues) =>
        checkExplicitHairColour("bald", ["black"], false, issues),
      ),
    ).toEqual(['hairAndGrooming is bald despite explicit hairColour "black"']);
    expect(
      collect((issues) =>
        checkExplicitHairColour("bald", ["black"], true, issues),
      ),
    ).toEqual([]);
  });

  it("shares ordered appearance checks while retaining each caller's field labels", () => {
    const requested = { requirement: "requested", status: "explicit" } as const;
    const identityContext = {
      version: 1,
      variantMode: "requested-identity",
      signalOrigin: "public-generator",
      representativeVariantSuggested: false,
      nonDeterministicContext: true,
      facets: {
        nationality: { ...requested, values: [] },
        culturalHeritage: { ...requested, values: [] },
        complexion: { ...requested, value: "pale" },
        hairTexture: { ...requested, value: "straight" },
        hairColour: { ...requested, values: ["black"] },
      },
    } as const;
    expect(
      collect((issues) =>
        checkExplicitAppearance(
          "pale skin",
          "straight black hair",
          identityContext,
          issues,
          { complexion: "Prompt", hair: "Prompt" },
        ),
      ),
    ).toEqual([]);
    const conflicting = {
      ...identity,
      complexionAndMarks: "dark-brown skin",
      hairAndGrooming: "curly blonde hair",
    };
    const identityIssues = collect((issues) =>
      checkExplicitIdentityAppearance(conflicting, identityContext, issues),
    );
    expect(identityIssues).toEqual([
      'complexionAndMarks overrides explicit requested complexion "pale"',
      'hairAndGrooming overrides explicit requested hairTexture "straight"',
      'hairAndGrooming overrides explicit requested hairColour "black"',
    ]);
    expect(
      collect((issues) =>
        checkExplicitAppearance(
          conflicting.complexionAndMarks,
          conflicting.hairAndGrooming,
          identityContext,
          issues,
          { complexion: "Prompt", hair: "Prompt" },
        ),
      ),
    ).toEqual(
      identityIssues.map((issue) =>
        issue.replace(/^(complexionAndMarks|hairAndGrooming)/, "Prompt"),
      ),
    );
  });

  it("compares prompt and preserved identity without treating ambiguous hair as definite", () => {
    const run = (text: string, preserved?: AdminNpcVisualIdentity) =>
      collect((issues) =>
        checkPromptIdentityConsistency(text, identity, preserved, issues),
      );
    expect(run(prompt, identity)).toEqual([]);
    expect(run("A scribe with blonde hair")).toEqual([
      'Prompt hair colour contradicts identity hair colour ("brown")',
    ]);
    expect(run(prompt, { ...identity, apparentAge: "late fifties" })).toEqual([
      'New identity apparentAge ("thirties") drifts from preservedIdentity ("fifties")',
    ]);
    expect(
      run(prompt, { ...identity, hairAndGrooming: "silver and black hair" }),
    ).toEqual([]);
  });

  it("resolves overrides including explicit null ancestry and escapes literal source text", () => {
    expect(resolveIdentityValidationMeta(proposal, context).ancestry).toBe(
      "human",
    );
    const meta = resolveIdentityValidationMeta(proposal, {
      ...context,
      genreBucket: "tech",
      explicit: { ancestry: null },
    });
    expect(meta.ancestry).toBeNull();
    expect(meta.genreBucket).toBe("tech");
    expect(meta.tokens.has("scribe")).toBe(true);
    expect(new RegExp(escapeRegex("[a+b]")).test("[a+b]")).toBe(true);
    expect(stripWeaponBeards("bearded axe and bearded face")).toBe(
      " and bearded face",
    );
    expect(
      isExplicitFacet({ requirement: "requested", status: "explicit" }),
    ).toBe(true);
    expect(
      isExplicitFacet({ requirement: "unknown", status: "explicit" }),
    ).toBe(false);
  });

  it("keeps conflict patterns selective", () => {
    expect(AGE_CONFLICTS.young!.test("elderly face")).toBe(true);
    expect(AGE_CONFLICTS.young!.test("twenty-year-old scribe")).toBe(false);
    expect(ANCESTRY_CONFLICTS.orc!.test("pointed ears")).toBe(false);
    expect(ANCESTRY_CONFLICTS.orc!.test("elven ears")).toBe(true);
  });

  it("composes enrichment validation and rejects malformed envelopes", () => {
    expect(
      validateNpcPortraitEnrichment(
        { prompt: ` ${prompt} `, identity },
        proposal,
        context,
      ),
    ).toEqual({ ok: true, value: { prompt, identity } });
    expect(validateNpcPortraitEnrichment(null, proposal, context).ok).toBe(
      false,
    );
    expect(
      validateNpcPortraitEnrichment(
        { prompt: 42, identity },
        proposal,
        context,
      ),
    ).toEqual({ ok: false, issues: ['Enrichment requires a string "prompt"'] });
  });
});
