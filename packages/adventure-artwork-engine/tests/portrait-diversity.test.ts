import { describe, expect, it } from "vitest";
import {
  IntendedPortraitCompositionSchema,
  type ArtworkAsset,
} from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import {
  PORTRAIT_AGES,
  PORTRAIT_CAMERA_ANGLES,
  PORTRAIT_EXPRESSIONS,
  PORTRAIT_FRAMINGS,
  PORTRAIT_GENDER_PRESENTATIONS,
  PORTRAIT_LIGHTING_MOODS,
  PORTRAIT_PHYSIQUES,
  PORTRAIT_POSES,
  extractExplicitPortraitConstraints,
  formatNpcPortraitPrompt,
  inspectPortraitCollectionCoverage,
  planForNpcComposition,
  planNpcPortraitComposition,
  type PortraitProposalInput,
} from "../src/curation";

const npcTemplate = seedArtwork.find((asset) => asset.type === "npc")!;

const makeProposal = (
  overrides: Partial<PortraitProposalInput> = {},
): PortraitProposalInput => ({
  key: "npc:cyberpunk:fixer:fixer:any",
  type: "npc",
  genre: "cyberpunk",
  archetype: "fixer",
  requiredPrimary: ["fixer"],
  requiredDemographic: [],
  optionalCues: [],
  ...overrides,
});

const makePublishedNpc = (
  id: string,
  genre: ArtworkAsset["genres"][number],
  composition: NonNullable<ArtworkAsset["provenance"]["intendedComposition"]>,
  extra: Partial<ArtworkAsset> = {},
): ArtworkAsset => ({
  ...structuredClone(npcTemplate),
  id,
  genres: [genre],
  primaryCues: ["scholar"],
  demographicCues: [],
  settingCues: [],
  moodCues: [],
  timeCues: [],
  provenance: {
    ...npcTemplate.provenance,
    intendedComposition: composition,
  },
  ...extra,
});

describe("portrait diversity engine", () => {
  it("plans all 8 valid axes without 1:1 archetype hardcoding and falls back to 6 general poses for unmapped roles", () => {
    const cyberpunkRoles = [
      "corporate",
      "fixer",
      "hacker",
      "medtech",
      "solo",
      "techie",
    ];
    for (const role of cyberpunkRoles) {
      const seenPoses = new Set<string>();
      for (let variantIndex = 0; variantIndex < 6; variantIndex += 1) {
        const plan = planNpcPortraitComposition(
          makeProposal({
            key: `npc:cyberpunk:${role}:${role}:any`,
            archetype: role,
            requiredPrimary: [role],
          }),
          { variantIndex },
        );
        expect(
          IntendedPortraitCompositionSchema.parse(plan.composition),
        ).toEqual(plan.composition);
        expect(plan.chips).toHaveLength(8);
        seenPoses.add(plan.composition.pose);
      }
      expect(seenPoses.size).toBeGreaterThanOrEqual(3);
      expect(seenPoses.size).toBeLessThanOrEqual(4);
    }

    const fallbackPoses = new Set<string>();
    for (let variantIndex = 0; variantIndex < 8; variantIndex += 1) {
      const plan = planNpcPortraitComposition(
        makeProposal({
          key: "npc:fantasy:custom-role:custom-role:any",
          genre: "fantasy",
          archetype: "custom-role",
          requiredPrimary: ["custom-role"],
        }),
        { variantIndex },
      );
      fallbackPoses.add(plan.composition.pose);
    }
    expect(fallbackPoses.size).toBe(6);

    expect(PORTRAIT_POSES.length).toBeGreaterThanOrEqual(10);
    expect(PORTRAIT_FRAMINGS.length).toBe(6);
    expect(PORTRAIT_CAMERA_ANGLES.length).toBe(5);
    expect(PORTRAIT_EXPRESSIONS.length).toBe(7);
    expect(PORTRAIT_AGES.length).toBe(4);
    expect(PORTRAIT_PHYSIQUES.length).toBe(5);
    expect(PORTRAIT_GENDER_PRESENTATIONS.length).toBe(3);
    expect(PORTRAIT_LIGHTING_MOODS.length).toBe(6);
  });

  it("produces genre-appropriate tech vs historical wording and drops the bust boilerplate", () => {
    const tech = formatNpcPortraitPrompt(
      makeProposal({
        genre: "cyberpunk",
        archetype: "hacker",
        requiredPrimary: ["hacker"],
      }),
      "hacker",
    );
    expect(tech.prompt).not.toContain("expressive bust or half-body");
    expect(tech.prompt).toContain("cohesive cyberpunk palette");
    expect(tech.prompt).not.toMatch(/ledger|tome|candlelight|hearthside/i);

    const historical = formatNpcPortraitPrompt(
      makeProposal({
        key: "npc:fantasy:scholar:scholar:any",
        genre: "fantasy",
        archetype: "scholar",
        requiredPrimary: ["scholar"],
      }),
      "scholar",
    );
    expect(historical.prompt).not.toContain("expressive bust or half-body");
    expect(historical.prompt).toContain("cohesive fantasy palette");
    expect(historical.prompt).not.toMatch(
      /terminal|executive desk|screen glow/i,
    );
  });

  it("anti-clusters a sequential 6-archetype cyberpunk batch and ignores withdrawn assets", () => {
    const roles = ["corporate", "fixer", "hacker", "medtech", "solo", "techie"];
    const catalogue: ArtworkAsset[] = [
      makePublishedNpc(
        "npc-cyberpunk-withdrawn-01",
        "cyberpunk",
        {
          pose: "seated-command",
          framing: "waist-up",
          cameraAngle: "eye-level",
        },
        { withdrawn: true },
      ),
    ];
    const selected: NonNullable<
      ArtworkAsset["provenance"]["intendedComposition"]
    >[] = [];

    for (const [index, role] of roles.entries()) {
      const plan = planNpcPortraitComposition(
        makeProposal({
          key: `npc:cyberpunk:${role}:${role}:any`,
          genre: "cyberpunk",
          archetype: role,
          requiredPrimary: [role],
        }),
        { catalogue },
      );
      selected.push(plan.composition);
      catalogue.push(
        makePublishedNpc(
          `npc-cyberpunk-${role}-0${index + 1}`,
          "cyberpunk",
          plan.composition,
        ),
      );
    }

    const distinctPoses = new Set(selected.map((c) => c.pose));
    const distinctAngleFraming = new Set(
      selected.map((c) => `${c.cameraAngle}|${c.framing}`),
    );
    const poseFramingCounts = new Map<string, number>();
    for (const c of selected) {
      const pair = `${c.pose}|${c.framing}`;
      poseFramingCounts.set(pair, (poseFramingCounts.get(pair) ?? 0) + 1);
    }

    expect(distinctPoses.size).toBeGreaterThanOrEqual(4);
    expect(distinctAngleFraming.size).toBeGreaterThanOrEqual(3);
    expect(Math.max(...poseFramingCounts.values())).toBeLessThanOrEqual(2);
  });

  it("shifts away from overrepresented bust crops and adult defaults against existing fantasy seedArtwork", () => {
    const coverage = inspectPortraitCollectionCoverage(seedArtwork, "fantasy");
    expect(coverage.totalAssets).toBeGreaterThan(50);
    expect(coverage.framingCounts["medium-close"]).toBeGreaterThan(20);
    expect(coverage.framingCounts["waist-up"]).toBeGreaterThan(20);
    expect(coverage.ageCounts.adult).toBeGreaterThan(40);

    const plan = planNpcPortraitComposition(
      makeProposal({
        key: "npc:fantasy:merchant:merchant:any",
        genre: "fantasy",
        archetype: "merchant",
        requiredPrimary: ["merchant"],
      }),
      { catalogue: seedArtwork },
    );

    expect(["medium-close", "waist-up"]).not.toContain(
      plan.composition.framing,
    );
    expect(plan.composition.age).not.toBe("adult");
    expect(plan.composition.cameraAngle).not.toBe("eye-level");
  });

  it("preserves explicit description constraints without overriding, contradicting or duplicating them", () => {
    const elderDwarf = makeProposal({
      key: "npc:fantasy:elder:dwarf+elder:male",
      genre: "fantasy",
      archetype: "elder",
      requiredPrimary: ["dwarf", "elder"],
      requiredDemographic: ["male"],
      optionalCues: ["bearded", "armoured", "sunlit", "exterior"],
    });
    const constraints = extractExplicitPortraitConstraints(elderDwarf);
    expect(constraints).toMatchObject({
      age: "aged",
      genderPresentation: "male",
      ancestry: "dwarf",
      setting: "exterior",
      lighting: "sunlit",
    });

    for (let variantIndex = 0; variantIndex < 5; variantIndex += 1) {
      const { prompt, plan } = formatNpcPortraitPrompt(
        elderDwarf,
        "male dwarf elder, bearded, armoured, sunlit, exterior",
        { variantIndex },
      );
      expect(plan.composition.age).toBe("aged");
      expect(plan.composition.genderPresentation).toBe("male");
      expect(plan.composition.lightingMood).toBe("sunlit");
      expect(plan.composition.pose).not.toBe("seated-command");
      expect(["lean-wiry"]).not.toContain(plan.composition.physique);

      const lower = prompt.toLowerCase();
      expect(lower).not.toMatch(/\byoung\b|\bfemale\b|\bandrogynous\b/);
      expect(lower).not.toMatch(
        /candlelight|neon|clean-shaven|unarmed|executive desk/,
      );
      expect(lower.match(/\bsunlit\b/g)?.length ?? 0).toBe(1);
      expect(lower.match(/\bmale\b/g)?.length ?? 0).toBe(1);
    }
  });

  it("preserves neon-lit, androgynous, young and elf cues without duplication or contradiction", () => {
    const neonAndrogynousElf = makeProposal({
      key: "npc:cyberpunk:informant:elf+informant:androgynous+young",
      genre: "cyberpunk",
      archetype: "informant",
      requiredPrimary: ["elf", "informant"],
      requiredDemographic: ["androgynous", "young"],
      optionalCues: ["neon-lit"],
    });
    const { prompt: elfPrompt, plan: elfPlan } = formatNpcPortraitPrompt(
      neonAndrogynousElf,
      "androgynous young elf informant, neon lit",
    );
    expect(elfPlan.composition.age).toBe("young");
    expect(elfPlan.composition.genderPresentation).toBe("androgynous");
    expect(elfPlan.composition.lightingMood).toBe("neon-lit");
    expect(["broad-stocky", "heavy-set"]).not.toContain(
      elfPlan.composition.physique,
    );
    expect(elfPrompt.toLowerCase().match(/\byoung\b/g)?.length ?? 0).toBe(1);
    expect(elfPrompt.toLowerCase().match(/\bandrogynous\b/g)?.length ?? 0).toBe(
      1,
    );
    expect(elfPrompt.toLowerCase().match(/neon[\s-]lit/g)?.length ?? 0).toBe(1);
  });

  it("extracts lanternlit and noon as lighting/daypart constraints with Lanternlit label", () => {
    const proposal = makeProposal({
      optionalCues: ["lanternlit", "noon", "scarred"],
    });
    const constraints = extractExplicitPortraitConstraints(proposal);
    expect(constraints.lighting).toBe("lanternlit");
    expect(constraints.daypart).toBe("noon");
    expect(constraints.features).toEqual(["scarred"]);

    const plan = planNpcPortraitComposition(proposal, {
      catalogue: seedArtwork,
    });
    const lightingChip = plan.chips.find(
      (chip) => chip.axis === "lightingMood",
    );
    expect(lightingChip).toMatchObject({
      value: "lanternlit",
      label: "Lanternlit",
    });
  });

  it("is deterministic for identical inputs, cycles across variantIndex and handles empty/negative edge inputs", () => {
    const prop = makeProposal();
    const first = formatNpcPortraitPrompt(prop, "fixer", {
      catalogue: seedArtwork,
      variantIndex: 2,
      seed: "fixed-seed",
    });
    const repeat = formatNpcPortraitPrompt(prop, "fixer", {
      catalogue: seedArtwork,
      variantIndex: 2,
      seed: "fixed-seed",
    });
    expect(repeat).toEqual(first);

    const variant0 = planNpcPortraitComposition(prop, { variantIndex: 0 });
    const variant1 = planNpcPortraitComposition(prop, { variantIndex: 1 });
    const variant2 = planNpcPortraitComposition(prop, { variantIndex: 2 });
    expect(variant1.composition).not.toEqual(variant0.composition);
    expect(variant2.composition).not.toEqual(variant1.composition);

    const negativeVariant = planNpcPortraitComposition(prop, {
      variantIndex: -3,
    });
    expect(negativeVariant.composition).toEqual(variant0.composition);
    expect(
      planNpcPortraitComposition(prop, { variantIndex: Number.NaN })
        .composition,
    ).toEqual(variant0.composition);
    expect(
      planNpcPortraitComposition(prop, {
        variantIndex: Number.POSITIVE_INFINITY,
      }).composition,
    ).toEqual(variant0.composition);

    const emptySubject = formatNpcPortraitPrompt(prop, "   ");
    expect(emptySubject.prompt).toContain("fixer");
  });

  it("keeps age, physique, and genderPresentation invariant across variantIndex when lockedAxes is supplied", () => {
    const prop = makeProposal({
      key: "npc:fantasy:rogue:half-elf+rogue:any",
      genre: "fantasy",
      archetype: "half-elf+rogue",
      requiredPrimary: ["half-elf", "rogue"],
      requiredDemographic: [],
    });
    const base = planNpcPortraitComposition(prop, { variantIndex: 0 });
    const lockedAxes = {
      age: base.composition.age,
      physique: base.composition.physique,
      genderPresentation: base.composition.genderPresentation,
    };

    const seenPoses = new Set<string>();
    const seenFramings = new Set<string>();
    for (let variantIndex = 0; variantIndex < 6; variantIndex += 1) {
      const varied = planNpcPortraitComposition(prop, {
        variantIndex,
        lockedAxes,
      });
      expect(varied.composition.age).toBe(lockedAxes.age);
      expect(varied.composition.physique).toBe(lockedAxes.physique);
      expect(varied.composition.genderPresentation).toBe(
        lockedAxes.genderPresentation,
      );
      seenPoses.add(varied.composition.pose);
      seenFramings.add(varied.composition.framing);
    }
    expect(seenPoses.size).toBeGreaterThanOrEqual(2);
    expect(seenFramings.size).toBeGreaterThanOrEqual(2);
  });

  it("uses viewer-facing camera angles and poses without selecting side-profile, while preserving legacy side-profile compatibility", () => {
    const angleIds = PORTRAIT_CAMERA_ANGLES.map((angle) => angle.id);
    expect(angleIds).not.toContain("side-profile");
    expect(angleIds).toEqual([
      "eye-level",
      "low-angle",
      "high-angle",
      "three-quarter-angle",
      "front-facing",
    ]);

    const frontFacing = PORTRAIT_CAMERA_ANGLES.find(
      (angle) => angle.id === "front-facing",
    );
    const threeQuarter = PORTRAIT_CAMERA_ANGLES.find(
      (angle) => angle.id === "three-quarter-angle",
    );
    expect(frontFacing?.prompt).toContain("toward the viewer");
    expect(threeQuarter?.prompt).toContain("toward the viewer");

    for (const pose of PORTRAIT_POSES) {
      for (const clause of [pose.prompt.tech, pose.prompt.historical]) {
        expect(clause).not.toMatch(/viewed from the side|side[- ]profile/i);
        if (pose.id === "glancing-over-shoulder") {
          expect(clause).toContain("toward the viewer");
        }
      }
    }

    const legacyAsset = makePublishedNpc("npc-fantasy-legacy-01", "fantasy", {
      pose: "side-tinkering",
      framing: "environmental-medium",
      cameraAngle: "side-profile",
      expression: "focused-calm",
      age: "adult",
      physique: "average-build",
      genderPresentation: "female",
      lightingMood: "overcast-soft",
    });
    expect(
      IntendedPortraitCompositionSchema.parse(
        legacyAsset.provenance.intendedComposition,
      ).cameraAngle,
    ).toBe("side-profile");

    const coverage = inspectPortraitCollectionCoverage(
      [legacyAsset],
      "fantasy",
    );
    expect(coverage.cameraAngleCounts["side-profile"]).toBe(1);

    const legacyPlan = planForNpcComposition(
      makeProposal({
        key: "npc:fantasy:cleric:cleric:female",
        genre: "fantasy",
        archetype: "cleric",
        requiredPrimary: ["cleric"],
      }),
      {
        pose: "side-tinkering",
        framing: "environmental-medium",
        cameraAngle: "side-profile",
        expression: "focused-calm",
        age: "adult",
        physique: "average-build",
        genderPresentation: "female",
        lightingMood: "overcast-soft",
      },
    );
    expect(legacyPlan.composition.cameraAngle).toBe("side-profile");
    expect(legacyPlan.clauses.cameraAngle).toBe("side profile");

    const seenAngles = new Set<string>();
    const proposal = makeProposal({
      key: "npc:fantasy:scholar:scholar:any",
      genre: "fantasy",
      archetype: "scholar",
      requiredPrimary: ["scholar"],
    });
    for (let variantIndex = 0; variantIndex < 20; variantIndex += 1) {
      const plan = planNpcPortraitComposition(proposal, {
        catalogue: [legacyAsset],
        variantIndex,
      });
      expect(plan.composition.cameraAngle).not.toBe("side-profile");
      expect(angleIds).toContain(plan.composition.cameraAngle);
      seenAngles.add(plan.composition.cameraAngle);
    }
    expect(seenAngles).toEqual(new Set(angleIds));
  });
});
