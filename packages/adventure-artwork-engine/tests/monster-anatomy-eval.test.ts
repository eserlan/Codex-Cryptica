import { describe, expect, it } from "bun:test";
import {
  classifyMonsterCues,
  matchArtworkWithEvidence,
  normalizeCreatureCue,
  partitionVisualCues,
  projectCreatureSubject,
  sanitizePublicGeneratorCues,
  type ArtworkAsset,
} from "../src";
import { seedArtwork } from "../src/catalogue/seed";

const baseNpc = seedArtwork.find((asset) => asset.type === "npc")!;

const makeMonsterAsset = (
  id: string,
  primaryCues: string[],
  settingCues: string[] = [],
): ArtworkAsset =>
  ({
    ...baseNpc,
    id,
    type: "monster",
    genres: ["fantasy"],
    primaryCues,
    settingCues,
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    excludes: [],
  }) as ArtworkAsset;

interface MonsterArchetypeFixture {
  readonly name: string;
  readonly curatedFields: readonly string[];
  readonly visualCues: readonly string[];
  readonly expectedRequired: readonly string[];
  readonly expectedSetting: readonly string[];
  readonly expectedPreferred: readonly string[];
  readonly contradictions: readonly string[][];
}

const ARCHETYPE_FIXTURES: readonly MonsterArchetypeFixture[] = [
  {
    name: "Conventional wolf",
    curatedFields: [
      "Natural Beast",
      "Medium / Human-sized",
      "Dense Forest / Deep Jungle",
    ],
    visualCues: ["wolf", "quadruped"],
    expectedRequired: ["beast", "medium", "wolf", "quadruped"],
    expectedSetting: ["forest"],
    expectedPreferred: [],
    contradictions: [
      ["beast", "medium", "wolf", "biped"],
      ["beast", "wolf", "winged"],
    ],
  },
  {
    name: "Hybrid chimera (Mirage Cantor)",
    curatedFields: [
      "Magical Beast / Chimera",
      "Large / Steed-sized",
      "Deserts & Arid Badlands",
    ],
    visualCues: [
      "quadruped",
      "three-heads-total",
      "Lioness Main Head",
      "ibex shoulder head",
      "serpent headed tail",
      "feline-forebody",
      "Split Hind Hooves",
      "pale-feathered-spine",
      "tawny-fur",
      "pebbled-flanks",
      "heat-shimmer",
      "sapient",
    ],
    expectedRequired: [
      "chimera",
      "large",
      "quadruped",
      "three-heads-total",
      "lioness-main-head",
      "ibex-shoulder-head",
      "serpent-headed-tail",
      "feline-forebody",
      "split-hind-hooves",
      "pale-feathered-spine",
    ],
    expectedSetting: ["desert"],
    expectedPreferred: [
      "tawny-fur",
      "pebbled-flanks",
      "heat-shimmer",
      "sapient",
    ],
    contradictions: [
      ["chimera", "large", "quadruped", "four-heads-total"],
      ["chimera", "large", "quadruped", "three-heads-total", "ibex-main-head"],
    ],
  },
  {
    name: "Five-headed swamp hydra",
    curatedFields: [
      "Magical Beast / Chimera",
      "Huge / Wagon-sized",
      "Swamps & Murky Wetlands",
    ],
    visualCues: [
      "hydra",
      "serpentine",
      "five-heads-total",
      "elongated-necks",
      "wingless",
      "moss-covered",
      "amber-scales",
    ],
    expectedRequired: [
      "chimera",
      "huge",
      "hydra",
      "serpentine",
      "five-heads-total",
      "elongated-necks",
      "wingless",
    ],
    expectedSetting: ["swamp"],
    expectedPreferred: ["moss-covered", "amber-scales"],
    contradictions: [
      ["chimera", "huge", "hydra", "three-heads-total"],
      ["chimera", "huge", "hydra", "serpentine", "winged"],
    ],
  },
  {
    name: "Hexapod alien fauna",
    curatedFields: [
      "Alien Fauna / Xenoform",
      "Large / Steed-sized",
      "Derelict Spacecraft & Void",
    ],
    visualCues: [
      "hexapod",
      "chitinous-carapace",
      "four-compound-eyes",
      "acid-spitting-mandibles",
      "bioluminescent",
    ],
    expectedRequired: [
      "xenoform",
      "large",
      "hexapod",
      "chitinous-carapace",
      "four-compound-eyes",
      "acid-spitting-mandibles",
    ],
    expectedSetting: ["derelict-spacecraft"],
    expectedPreferred: ["bioluminescent"],
    contradictions: [["xenoform", "large", "quadruped"]],
  },
  {
    name: "Giant octopod insectoid",
    curatedFields: ["Natural Beast", "Giant", "Subterranean / Caverns"],
    visualCues: [
      "insect",
      "octopod",
      "segmented-abdomen",
      "twin-pincer-forelimbs",
      "wingless",
      "glossy-chitin",
    ],
    expectedRequired: [
      "beast",
      "giant",
      "insect",
      "octopod",
      "segmented-abdomen",
      "twin-pincer-forelimbs",
      "wingless",
    ],
    expectedSetting: ["cave"],
    expectedPreferred: ["glossy-chitin"],
    contradictions: [
      ["beast", "giant", "insect", "biped"],
      ["beast", "giant", "insect", "winged"],
    ],
  },
  {
    name: "Four-armed construct",
    curatedFields: [
      "Construct / Artificial Life",
      "Huge / Wagon-sized",
      "Urban Sewers & Ruins",
    ],
    visualCues: [
      "construct",
      "biped",
      "four-armed",
      "single-glowing-core",
      "obsidian-plating",
    ],
    expectedRequired: [
      "construct",
      "huge",
      "biped",
      "four-armed",
      "single-glowing-core",
      "obsidian-plating",
    ],
    expectedSetting: ["ruins"],
    expectedPreferred: [],
    contradictions: [["construct", "huge", "quadruped"]],
  },
  {
    name: "Headless amorphous aberration",
    curatedFields: [
      "Aberration / Eldritch Horror",
      "Large / Steed-sized",
      "Astral & Ethereal Planes",
    ],
    visualCues: [
      "aberration",
      "amorphous",
      "headless",
      "multiple-eyes",
      "translucent",
      "ethereal-glow",
    ],
    expectedRequired: [
      "aberration",
      "large",
      "amorphous",
      "headless",
      "multiple-eyes",
    ],
    expectedSetting: ["astral-plane"],
    expectedPreferred: ["translucent", "ethereal-glow"],
    contradictions: [
      ["aberration", "large", "quadruped"],
      ["aberration", "large", "amorphous", "two-headed"],
    ],
  },
];

describe("offline comparative monster anatomy evaluation (#6002)", () => {
  it("retains 100% of required anatomy cues inside the 16-cue budget compared to baseline legacy filtering", () => {
    let baselineRetained = 0;
    let updatedRetained = 0;
    let totalRequired = 0;

    for (const fixture of ARCHETYPE_FIXTURES) {
      const sanitized = sanitizePublicGeneratorCues({
        type: "monster",
        curatedFields: fixture.curatedFields,
        visualCues: fixture.visualCues,
        limit: 16,
      });
      expect(sanitized.length).toBeLessThanOrEqual(16);

      const partitioned = partitionVisualCues("monster", sanitized);
      const classified = classifyMonsterCues(partitioned.primaryCues);

      for (const req of fixture.expectedRequired) {
        totalRequired += 1;
        if (normalizeCreatureCue(req).length > 0 && req.length <= 24) {
          baselineRetained += 1;
        }
        if (classified.required.includes(req)) {
          updatedRetained += 1;
        }
      }
      expect(classified.required).toEqual(
        expect.arrayContaining([...fixture.expectedRequired]),
      );
      expect(partitioned.settingCues).toEqual(
        expect.arrayContaining([...fixture.expectedSetting]),
      );
      expect(partitioned.preferredCues ?? []).toEqual(
        expect.arrayContaining([...fixture.expectedPreferred]),
      );
    }

    expect(updatedRetained).toBe(totalRequired);
    expect(updatedRetained).toBeGreaterThan(baselineRetained);
  });

  it("matches exact assets across all archetypes while rejecting contradictory or unlabelled assets", () => {
    const assets = ARCHETYPE_FIXTURES.map((fixture, index) =>
      makeMonsterAsset(
        `monster-eval-${index}`,
        [...fixture.expectedRequired, ...fixture.expectedPreferred],
        [...fixture.expectedSetting],
      ),
    );
    const genericBeast = makeMonsterAsset("monster-generic-beast", ["beast"]);
    const genericChimera = makeMonsterAsset("monster-generic-chimera", [
      "chimera",
    ]);

    for (const [index, fixture] of ARCHETYPE_FIXTURES.entries()) {
      const sanitized = sanitizePublicGeneratorCues({
        type: "monster",
        curatedFields: fixture.curatedFields,
        visualCues: fixture.visualCues,
        limit: 16,
      });
      const match = matchArtworkWithEvidence(
        [genericBeast, genericChimera, ...assets],
        {
          type: "monster",
          genre: "fantasy",
          primaryCues: sanitized,
        },
      );
      expect(match?.asset.id).toBe(`monster-eval-${index}`);
      expect(match?.evidence.coverage).toBe("complete");

      for (const badCues of fixture.contradictions) {
        const badAsset = makeMonsterAsset(`bad-${index}`, badCues, [
          ...fixture.expectedSetting,
        ]);
        expect(
          matchArtworkWithEvidence([badAsset, genericBeast, genericChimera], {
            type: "monster",
            genre: "fantasy",
            primaryCues: sanitized,
          }),
        ).toBeNull();
      }
    }
  });

  it("keeps conventional 1-3 cue creatures free of padding and preserves Adventure-play creature-projection and NPC matching", () => {
    const wolf = makeMonsterAsset("monster-wolf", [
      "wolf",
      "beast",
      "medium",
      "quadruped",
    ]);
    const wolfSanitized = sanitizePublicGeneratorCues({
      type: "monster",
      curatedFields: ["Natural Beast", "Medium / Human-sized"],
      visualCues: ["wolf", "quadruped"],
    });
    expect(wolfSanitized).toEqual(["beast", "medium", "wolf", "quadruped"]);
    expect(
      matchArtworkWithEvidence([wolf], {
        type: "monster",
        genre: "fantasy",
        primaryCues: wolfSanitized,
      })?.evidence.coverage,
    ).toBe("complete");

    expect(
      projectCreatureSubject(
        [
          {
            text: "A Nameless-Veil watches",
            visualSubject: "monster",
            cues: ["Nameless-Veil", "huge", "cave"],
          },
        ],
        { type: "creature", labels: ["dragon"] },
      ),
    ).toEqual({
      kind: "monster",
      cues: ["creature", "huge", "cave"],
    });

    expect(
      matchArtworkWithEvidence(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["human", "guard"],
      })?.evidence.coverage,
    ).toBe("complete");
  });
});
