import { describe, expect, it } from "vitest";
import {
  INTENDED_IDENTITY_MAX_BYTES,
  IntendedPortraitIdentitySchema,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  REVIEWED_IDENTITY_MAX_BYTES,
  ReviewedPortraitIdentitySchema,
  assembleNpcPortraitPrompt,
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
  formatNpcPortraitPrompt,
  getNpcVisualIdentityJsonSchema,
  planNpcPortraitComposition,
  summarizeNpcVisualIdentity,
  toIntendedPortraitIdentity,
  validateNpcPortraitEnrichment,
  validateNpcVisualIdentity,
  type NpcVisualIdentity,
  type PortraitProposalInput,
  type ProposalIdentityContext,
} from "../src/curation";
import * as rootExports from "../src/index";

function requestedNationalityContext(value: string): ProposalIdentityContext {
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
  return {
    version: 1,
    variantMode: "requested-identity",
    signalOrigin: "public-generator",
    representativeVariantSuggested: false,
    nonDeterministicContext: true,
    facets: {
      nationality: {
        requirement: "requested",
        values: [value],
        status: "explicit",
      },
      culturalHeritage: unspecifiedList,
      complexion: unspecifiedSingle,
      hairColour: unspecifiedList,
      hairTexture: unspecifiedSingle,
    },
  };
}

const makeProposal = (
  overrides: Partial<PortraitProposalInput> = {},
): PortraitProposalInput => ({
  key: "npc:fantasy:smith:smith:female",
  type: "npc",
  genre: "fantasy",
  archetype: "smith",
  requiredPrimary: ["smith"],
  requiredDemographic: ["female"],
  optionalCues: [],
  ...overrides,
});

const makeIdentity = (
  overrides: Partial<NpcVisualIdentity> = {},
): NpcVisualIdentity => ({
  apparentAge: "late thirties",
  physique: "broad-shouldered, sturdy frame",
  presentation: "female",
  faceMorphology:
    "square jaw, prominent brow, warm hazel eyes, short upturned nose",
  hairAndGrooming: "thick chestnut braid pinned with an iron bodkin",
  complexionAndMarks: "soot-smudged olive skin with faint forearm burn scars",
  attireAndAccessories: "heavy waxed leather apron over a rolled linen tunic",
  ...overrides,
});

describe("portrait visual identity schema & exports", () => {
  it("keeps portrait-identity prompt and validator helpers off the root package entry", () => {
    expect("validateNpcVisualIdentity" in rootExports).toBe(false);
    expect("validateNpcPortraitEnrichment" in rootExports).toBe(false);
    expect("buildPortraitCollectionSummary" in rootExports).toBe(false);
    expect("assembleNpcPortraitPrompt" in rootExports).toBe(false);
    expect("buildNpcVisualIdentityMessages" in rootExports).toBe(false);
    expect("getNpcVisualIdentityJsonSchema" in rootExports).toBe(false);
    expect("summarizeNpcVisualIdentity" in rootExports).toBe(false);
    // Schema contracts exported by catalogue.ts remain available on root for parseCatalogue callers.
    expect("NpcVisualIdentityProvenanceSchema" in rootExports).toBe(true);
  });

  it("validates bounded visual identities and rejects oversized UTF-8 payloads", () => {
    const valid = makeIdentity();
    expect(NpcVisualIdentitySchema.parse(valid)).toEqual(valid);
    expect(
      new TextEncoder().encode(JSON.stringify(valid)).length,
    ).toBeLessThanOrEqual(NPC_VISUAL_IDENTITY_MAX_BYTES);

    // Multi-byte UTF-8 characters can pass character caps while exceeding the 1,200-byte JSON budget.
    const oversized = makeIdentity({
      apparentAge: "é".repeat(60),
      physique: "é".repeat(80),
      presentation: "é".repeat(60),
      faceMorphology: "é".repeat(160),
      hairAndGrooming: "é".repeat(140),
      complexionAndMarks: "é".repeat(140),
      attireAndAccessories: "é".repeat(180),
      speciesTraits: "é".repeat(120),
    });
    expect(() => NpcVisualIdentitySchema.parse(oversized)).toThrow(
      /1200-byte JSON budget/,
    );
  });

  it("validates provenance metadata for both llm and fallback records", () => {
    const llmRecord = {
      schemaVersion: NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
      promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
      source: "llm" as const,
      model: "luna-fast",
      identity: makeIdentity(),
    };
    expect(NpcVisualIdentityProvenanceSchema.parse(llmRecord)).toEqual(
      llmRecord,
    );

    const fallbackRecord = {
      schemaVersion: NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
      promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
      source: "fallback" as const,
      fallbackReason: "timeout" as const,
    };
    expect(NpcVisualIdentityProvenanceSchema.parse(fallbackRecord)).toEqual(
      fallbackRecord,
    );

    expect(() =>
      NpcVisualIdentityProvenanceSchema.parse({
        ...fallbackRecord,
        identity: makeIdentity(),
      }),
    ).toThrow();
    expect(() =>
      NpcVisualIdentityProvenanceSchema.parse({
        schemaVersion: 1,
        promptVersion: 1,
        source: "llm",
        model: "luna-fast",
      }),
    ).toThrow();
  });

  it("exposes a flat OpenAI-strict JSON schema without $ref or maxLength for LLM structured output", () => {
    const schema = getNpcVisualIdentityJsonSchema();
    const serialized = JSON.stringify(schema);
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    expect(serialized).not.toContain("$ref");
    expect(serialized).not.toContain("maxLength");
    expect(schema.required).toEqual(["prompt", "identity"]);
    const identitySchema = (
      schema.properties as Record<string, Record<string, unknown>>
    ).identity!;
    expect(identitySchema.additionalProperties).toBe(false);
    expect(identitySchema.required).toEqual([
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
});

describe("validateNpcVisualIdentity", () => {
  it("accepts a coherent identity matching proposal cues and composition plan", () => {
    const proposal = makeProposal();
    const plan = planNpcPortraitComposition(proposal, { variantIndex: 0 });
    const raw = makeIdentity({
      apparentAge:
        plan.composition.age === "aged"
          ? "weathered sixties"
          : plan.composition.age === "young"
            ? "early twenties"
            : plan.composition.age === "middle-aged"
              ? "late forties"
              : "early thirties",
      physique:
        plan.composition.physique === "lean-wiry"
          ? "lean, sinewy build"
          : plan.composition.physique === "heavy-set"
            ? "heavy-set, broad frame"
            : "sturdy, capable frame",
      speciesTraits: null as unknown as string,
    });
    const result = validateNpcVisualIdentity(raw, proposal, plan);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.speciesTraits).toBeUndefined();
    }
  });

  it("rejects age contradictions such as aged vs youthful", () => {
    const proposal = makeProposal({
      key: "npc:fantasy:elder:elder:female",
      archetype: "elder",
      requiredPrimary: ["elder"],
      requiredDemographic: ["female", "aged"],
    });
    const plan = planNpcPortraitComposition(proposal);
    expect(plan.composition.age).toBe("aged");

    const youthful = makeIdentity({ apparentAge: "youthful early twenties" });
    const res = validateNpcVisualIdentity(youthful, proposal, plan);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.issues.join(" ")).toMatch(/age/i);
    }

    const youngProposal = makeProposal({
      requiredDemographic: ["female", "young"],
    });
    const youngPlan = planNpcPortraitComposition(youngProposal);
    const elderly = makeIdentity({ apparentAge: "elderly in her seventies" });
    expect(
      validateNpcVisualIdentity(elderly, youngProposal, youngPlan).ok,
    ).toBe(false);
  });

  it("rejects gender presentation and facial hair contradictions", () => {
    const proposal = makeProposal({
      requiredDemographic: ["female", "adult"],
    });
    const plan = planNpcPortraitComposition(proposal);

    const wrongGender = makeIdentity({
      apparentAge: "mid thirties",
      presentation: "male",
    });
    expect(validateNpcVisualIdentity(wrongGender, proposal, plan).ok).toBe(
      false,
    );

    const unrequestedBeard = makeIdentity({
      apparentAge: "mid thirties",
      hairAndGrooming: "braided hair and thick full beard",
    });
    expect(validateNpcVisualIdentity(unrequestedBeard, proposal, plan).ok).toBe(
      false,
    );

    const unrequestedStubble = makeIdentity({
      apparentAge: "mid thirties",
      complexionAndMarks: "wind-burned cheeks with dark stubble",
    });
    expect(
      validateNpcVisualIdentity(unrequestedStubble, proposal, plan).ok,
    ).toBe(false);

    const beardedAxeProp = makeIdentity({
      apparentAge: "mid thirties",
      attireAndAccessories: "chainmail hauberk and iron bearded axe",
    });
    expect(validateNpcVisualIdentity(beardedAxeProp, proposal, plan).ok).toBe(
      true,
    );

    const beardedProposal = makeProposal({
      requiredPrimary: ["dwarf", "smith"],
      requiredDemographic: ["male", "adult"],
      optionalCues: ["bearded"],
    });
    const beardedPlan = planNpcPortraitComposition(beardedProposal);
    const cleanShaven = makeIdentity({
      apparentAge: "mid thirties",
      presentation: "male",
      hairAndGrooming: "cropped dark hair, clean-shaven jaw",
    });
    expect(
      validateNpcVisualIdentity(cleanShaven, beardedProposal, beardedPlan).ok,
    ).toBe(false);
  });

  it("rejects ancestry contradictions (human with elf ears or orc tusks)", () => {
    const humanProposal = makeProposal({
      requiredPrimary: ["human", "guard"],
      requiredDemographic: ["male", "adult"],
    });
    const plan = planNpcPortraitComposition(humanProposal);
    const elfEars = makeIdentity({
      apparentAge: "early thirties",
      presentation: "male",
      speciesTraits: "long pointed elven ears",
    });
    expect(validateNpcVisualIdentity(elfEars, humanProposal, plan).ok).toBe(
      false,
    );

    const orcTusks = makeIdentity({
      apparentAge: "early thirties",
      presentation: "male",
      faceMorphology: "heavy brow with upturned lower tusks",
    });
    expect(validateNpcVisualIdentity(orcTusks, humanProposal, plan).ok).toBe(
      false,
    );
  });

  it("rejects historical vs cyberpunk/modern gear contradictions", () => {
    const fantasyProposal = makeProposal({
      genre: "fantasy",
      requiredDemographic: ["female", "adult"],
    });
    const fantasyPlan = planNpcPortraitComposition(fantasyProposal);
    const modernGear = makeIdentity({
      apparentAge: "mid thirties",
      attireAndAccessories:
        "cybernetic visor, kevlar tactical vest and sneakers",
    });
    const res = validateNpcVisualIdentity(
      modernGear,
      fantasyProposal,
      fantasyPlan,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.issues.join(" ")).toMatch(/genre|historical/i);
    }
  });

  it("rejects generic filler and prompt boilerplate", () => {
    const proposal = makeProposal({
      requiredDemographic: ["female", "adult"],
    });
    const plan = planNpcPortraitComposition(proposal);
    const filler = makeIdentity({
      apparentAge: "mid thirties",
      faceMorphology: "generic face with typical features",
    });
    expect(validateNpcVisualIdentity(filler, proposal, plan).ok).toBe(false);

    const boilerplate = makeIdentity({
      apparentAge: "mid thirties",
      attireAndAccessories: "painterly linen shirt, no text or watermarks",
    });
    expect(validateNpcVisualIdentity(boilerplate, proposal, plan).ok).toBe(
      false,
    );
  });
});

describe("buildNpcVisualIdentityMessages & assembleNpcPortraitPrompt", () => {
  it("constructs bounded prompt messages with zero vault/campaign fields and optional variation summary", () => {
    const proposal = makeProposal({ requiredDemographic: ["female", "adult"] });
    const plan = planNpcPortraitComposition(proposal);
    const messages = buildNpcVisualIdentityMessages(
      {
        genre: proposal.genre,
        archetype: proposal.archetype,
        requiredPrimary: proposal.requiredPrimary,
        requiredDemographic: proposal.requiredDemographic,
        optionalCues: proposal.optionalCues,
        composition: plan.composition,
      },
      summarizeNpcVisualIdentity(makeIdentity({ apparentAge: "mid thirties" })),
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.role).toBe("user");
    expect(messages[1]?.content).toContain(
      "Previous identity to avoid repeating",
    );
  });

  it("returns the exact #5944 formatNpcPortraitPrompt output when identity is null", () => {
    const proposal = makeProposal();
    const expected = formatNpcPortraitPrompt(proposal, "female smith", {
      variantIndex: 1,
    });
    const assembled = assembleNpcPortraitPrompt(proposal, "female smith", {
      variantIndex: 1,
      identity: null,
    });
    expect(assembled).toEqual(expected);
  });

  it("deterministically assembles #5944 composition + validated identity while preserving prefix/suffix", () => {
    const proposal = makeProposal({ requiredDemographic: ["female", "adult"] });
    const identity = makeIdentity({ apparentAge: "mid thirties" });
    const first = assembleNpcPortraitPrompt(proposal, "female smith", {
      variantIndex: 0,
      identity,
    });
    const second = assembleNpcPortraitPrompt(proposal, "female smith", {
      variantIndex: 0,
      identity,
    });
    expect(first).toEqual(second);
    expect(
      first.prompt.startsWith(
        "Painterly tabletop RPG character illustration, vertical 3:4 portrait: ",
      ),
    ).toBe(true);
    expect(first.prompt.endsWith("No text, watermarks, borders or UI.")).toBe(
      true,
    );
    expect(first.prompt).toContain(identity.faceMorphology);
    expect(first.prompt).toContain(identity.hairAndGrooming);
    expect(first.prompt).toContain(identity.complexionAndMarks);
    expect(first.prompt).toContain(identity.attireAndAccessories);
    expect(first.prompt).toContain(first.plan.clauses.pose);
    expect(first.prompt).toContain(first.plan.clauses.framing);
    expect(first.prompt).toContain(first.plan.clauses.cameraAngle);
  });

  it("preserves Apolonia Filipino context and specific role in both enriched and fallback prompts without leaking PII", () => {
    const apoloniaContext = requestedNationalityContext("filipino");
    const apoloniaProposal = makeProposal({
      key: "npc:contemporary:forensic-accountant:nationality:filipino",
      genre: "contemporary",
      archetype: "forensic-accountant",
      requiredPrimary: ["forensic-accountant"],
      requiredDemographic: ["adult", "female"],
      identityContext: apoloniaContext,
    });

    const subject = buildNpcSubjectText(apoloniaProposal);
    expect(subject).toBe("adult female Filipino forensic accountant");

    const fallbackPrompt = assembleNpcPortraitPrompt(
      apoloniaProposal,
      subject,
      {
        variantIndex: 0,
        identity: null,
      },
    );
    expect(fallbackPrompt.prompt).toContain("Filipino forensic accountant");
    expect(fallbackPrompt.prompt).not.toMatch(/apolonia|dizon|manila/i);

    const directFallback = formatNpcPortraitPrompt(
      apoloniaProposal,
      "adult female forensic accountant",
      { variantIndex: 0 },
    );
    expect(directFallback.prompt).toContain("Filipino");

    const identity = makeIdentity({
      complexionAndMarks: "olive skin with subtle under-eye shadows",
      hairAndGrooming: "short wavy auburn hair pinned to one side",
      attireAndAccessories: "tailored charcoal blazer with lanyard badge",
    });
    const enrichedPrompt = assembleNpcPortraitPrompt(
      apoloniaProposal,
      subject,
      {
        variantIndex: 0,
        identity,
      },
    );
    expect(enrichedPrompt.prompt).toContain("Filipino forensic accountant");
    expect(enrichedPrompt.prompt).toContain("olive skin");
    expect(enrichedPrompt.prompt).not.toMatch(/apolonia|dizon|manila/i);
  });

  it("compacts intendedIdentity and rejects ethnicity/nationality on ReviewedPortraitIdentitySchema", () => {
    const apoloniaContext = requestedNationalityContext("filipino");
    const intended = toIntendedPortraitIdentity(apoloniaContext)!;
    expect(IntendedPortraitIdentitySchema.parse(intended)).toEqual(intended);
    expect(Object.keys(intended.facets)).toEqual(["nationality"]);
    expect(
      new TextEncoder().encode(JSON.stringify(intended)).length,
    ).toBeLessThanOrEqual(INTENDED_IDENTITY_MAX_BYTES);

    const reviewed = {
      schemaVersion: 1 as const,
      reviewState: "approved" as const,
      visibleFeatures: {
        apparentAge: "mid thirties",
        presentation: "female",
        complexion: "medium-brown",
        hairColour: "black",
        hairTexture: "wavy",
      },
      notes: "Confirmed visible lighting and hair cues.",
    };
    expect(ReviewedPortraitIdentitySchema.parse(reviewed)).toEqual(reviewed);
    expect(
      new TextEncoder().encode(JSON.stringify(reviewed)).length,
    ).toBeLessThanOrEqual(REVIEWED_IDENTITY_MAX_BYTES);

    // Structurally forbids ethnicity/nationality/culturalHeritage on human review
    for (const forbidden of [
      { ...reviewed, nationality: ["filipino"] },
      { ...reviewed, ethnicity: "filipino" },
      {
        ...reviewed,
        visibleFeatures: {
          ...reviewed.visibleFeatures,
          nationality: "filipino",
        },
      },
      {
        ...reviewed,
        visibleFeatures: {
          ...reviewed.visibleFeatures,
          culturalHeritage: "filipino",
        },
      },
    ]) {
      expect(ReviewedPortraitIdentitySchema.safeParse(forbidden).success).toBe(
        false,
      );
    }

    // Accepts legacy promptVersion 1 alongside promptVersion 2 and 3
    expect(
      NpcVisualIdentityProvenanceSchema.parse({
        schemaVersion: 1,
        promptVersion: 1,
        source: "llm",
        model: "luna-fast",
        identity: makeIdentity(),
      }).promptVersion,
    ).toBe(1);

    // Re-exported validateNpcPortraitEnrichment works through ./curation
    const enrichmentRes = validateNpcPortraitEnrichment(
      {
        prompt:
          "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female human smith in her late thirties, broad-shouldered build, square jaw, hazel eyes, chestnut braid, soot-smudged olive skin, leather apron, side view working at craft gear in three-quarter framing, eye-level angle, warm hearth glow. Cohesive fantasy palette. No text, watermarks, borders or UI.",
        identity: makeIdentity(),
      },
      makeProposal(),
      {
        composition: {
          age: "adult",
          genderPresentation: "female",
          physique: "broad-stocky",
        },
      },
    );
    expect(enrichmentRes.ok).toBe(true);
  });
});
