import { describe, expect, it } from "vitest";
import { matchArtwork, matchArtworkWithEvidence } from "../src/matching";
import { readApprovedAssetIdentity } from "../src/identity-matching";
import type { ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import { partitionVisualCues } from "../src/visual-cues";
const asset = (
  id: string,
  overrides: Partial<ArtworkAsset> = {},
): ArtworkAsset =>
  ({
    id,
    type: "location",
    genres: ["fantasy"],
    primaryCues: ["forest"],
    settingCues: [],
    moodCues: ["quiet"],
    timeCues: [],
    excludes: [],
    review: {
      status: "approved",
      reviewer: "a",
      date: "2026-01-01",
      notes: "ok",
    },
    ...overrides,
  }) as ArtworkAsset;
describe("matching", () => {
  it("chooses deterministically by ID for equal scores", () =>
    expect(
      matchArtwork([asset("z"), asset("a")], {
        type: "location",
        genre: "fantasy",
        primaryCues: ["forest"],
      })?.id,
    ).toBe("a"));
  it("requires primary overlap and compatible genre", () => {
    expect(
      matchArtwork([asset("a")], {
        type: "location",
        genre: "fantasy",
        primaryCues: [],
        moodCues: ["quiet"],
      }),
    ).toBeNull();
    expect(
      matchArtwork([asset("a")], { type: "location", primaryCues: ["forest"] }),
    ).toBeNull();
    expect(
      matchArtwork([asset("a", { genres: ["neutral"] })], {
        type: "location",
        primaryCues: ["forest"],
      })?.id,
    ).toBe("a");
    expect(
      matchArtwork([asset("a", { withdrawn: true })], {
        type: "location",
        genre: "fantasy",
        primaryCues: ["forest"],
      }),
    ).toBeNull();
  });
});

it("drops unknown and duplicate cues before applying the input limit", () => {
  expect(
    matchArtwork([asset("forest")], {
      type: "location",
      genre: "fantasy",
      primaryCues: [...Array(25).fill("unknown-cue"), "forest"],
    })?.id,
  ).toBe("forest");
});

it("prefers exact race and class combo and rejects explicit ancestry and role conflicts", () => {
  const npc = (id: string, primaryCues: string[]): ArtworkAsset => ({
    ...asset(id),
    type: "npc",
    primaryCues,
  });
  const pool = [
    npc("npc-dwarf-cleric", ["dwarf", "cleric"]),
    npc("npc-elf-ranger", ["elf", "ranger"]),
    npc("npc-elf-wizard", ["elf", "wizard"]),
  ];
  expect(
    matchArtwork(pool, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["elf", "wizard"],
    })?.id,
  ).toBe("npc-elf-wizard");
  expect(
    matchArtwork(pool, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["dwarf", "wizard"],
    }),
  ).toBeNull();
});

it("prefers generic worker over specialized race/class worker when only worker is requested", () => {
  const npc = (
    id: string,
    primaryCues: string[],
    excludes: string[] = [],
  ): ArtworkAsset => ({
    ...asset(id),
    type: "npc",
    primaryCues,
    excludes,
  });
  const pool = [
    npc("npc-fantasy-dwarf-cleric-01", ["dwarf", "cleric", "worker"]),
    npc("npc-fantasy-worker-02", ["worker"]),
  ];
  expect(
    matchArtwork(pool, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["worker"],
    })?.id,
  ).toBe("npc-fantasy-worker-02");
});

describe("seedArtwork NPC role matching and collision avoidance", () => {
  it("matches direct role queries to the distinguished fantasy portraits", () => {
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["cleric"],
      })?.id,
    ).toBe("npc-fantasy-cleric-01");
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["healer"],
      })?.id,
    ).toBe("npc-fantasy-cleric-01");
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["innkeeper"],
      })?.id,
    ).toBe("npc-fantasy-merchant-02");
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["noble"],
      })?.id,
    ).toBe("npc-fantasy-noble-01");
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["rogue"],
      })?.id,
    ).toBe("npc-fantasy-rogue-01");
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["bard"],
      })?.id,
    ).toBe("npc-fantasy-bard-01");
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["smith"],
      })?.id,
    ).toBe("npc-fantasy-worker-01");
  });

  it("avoids merchant/noble and bard/rogue collisions", () => {
    const merchantMatch = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["merchant"],
    });
    expect(merchantMatch?.id).toBe("npc-fantasy-merchant-01");
    expect(merchantMatch?.id).not.toBe("npc-fantasy-noble-01");

    const bardMatch = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["bard"],
    });
    expect(bardMatch?.id).toBe("npc-fantasy-bard-01");
    expect(bardMatch?.id).not.toBe("npc-fantasy-rogue-01");

    const rogueMatch = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["rogue"],
    });
    expect(rogueMatch?.id).toBe("npc-fantasy-rogue-01");
    expect(rogueMatch?.id).not.toBe("npc-fantasy-bard-01");
  });

  it("selects all eight published fantasy narrative roles and rejects unsupported roles", () => {
    const archetypes = [
      "elder",
      "witch",
      "cultist",
      "bandit",
      "official",
      "urchin",
      "goblin",
      "necromancer",
    ] as const;
    for (const role of archetypes) {
      expect(
        matchArtwork(seedArtwork, {
          type: "npc",
          genre: "fantasy",
          primaryCues: [role],
        })?.id,
      ).toBe(`npc-fantasy-${role}-01`);
    }
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["clockmaker"],
      }),
    ).toBeNull();
  });

  it("resolves occult and outlaw synonyms to the dedicated portraits", () => {
    for (const synonym of ["seer", "oracle"]) {
      expect(
        matchArtwork(seedArtwork, {
          type: "npc",
          genre: "fantasy",
          primaryCues: [synonym],
        })?.id,
      ).toBe("npc-fantasy-witch-01");
    }

    for (const synonym of ["highwayman", "outlaw"]) {
      expect(
        matchArtwork(seedArtwork, {
          type: "npc",
          genre: "fantasy",
          primaryCues: [synonym],
        })?.id,
      ).toBe("npc-fantasy-bandit-01");
    }
  });

  it("prioritizes witch, bandit, and necromancer roles over ancestry and setting", () => {
    const witchInTempleVillage = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["human", "witch"],
      settingCues: ["temple", "village"],
    });
    expect(witchInTempleVillage?.id).toBe("npc-fantasy-witch-01");
    expect(witchInTempleVillage?.id).not.toBe("npc-fantasy-cleric-01");
    expect(witchInTempleVillage?.id).not.toBe("npc-fantasy-scholar-02");

    const banditInTownRoad = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["human", "bandit"],
      settingCues: ["town", "road"],
    });
    expect(banditInTownRoad?.id).toBe("npc-fantasy-bandit-01");
    expect(banditInTownRoad?.id).not.toBe("npc-fantasy-guard-01");

    const necromancerInLabTemple = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["human", "necromancer"],
      settingCues: ["laboratory", "temple"],
    });
    expect(necromancerInLabTemple?.id).toBe("npc-fantasy-necromancer-01");
    expect(necromancerInLabTemple?.id).not.toBe("npc-fantasy-scholar-02");
  });

  it("separates urchin and informant cues and resolves social/civic synonyms on seedArtwork", () => {
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["informant"],
      })?.id,
    ).toBe("npc-fantasy-informant-01");

    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["informant"],
        settingCues: ["city", "urban"],
      })?.id,
    ).toBe("npc-fantasy-informant-01");

    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["human", "elder"],
        settingCues: ["village", "rural"],
      })?.id,
    ).toBe("npc-fantasy-elder-01");

    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["human", "official"],
        settingCues: ["city", "tavern"],
      })?.id,
    ).toBe("npc-fantasy-official-01");

    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["urchin"],
        settingCues: ["city"],
        timeCues: ["night"],
      })?.id,
    ).toBe("npc-fantasy-urchin-01");

    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["goblin"],
        settingCues: ["cave", "tavern"],
      })?.id,
    ).toBe("npc-fantasy-goblin-01");
  });

  it("prioritizes explicit NPC role matches over ancestry and setting matches", () => {
    const noble01 = seedArtwork.find((a) => a.id === "npc-fantasy-noble-01")!;
    const merchant02 = seedArtwork.find(
      (a) => a.id === "npc-fantasy-merchant-02",
    )!;
    const cleric01 = seedArtwork.find((a) => a.id === "npc-fantasy-cleric-01")!;
    const worker02 = seedArtwork.find((a) => a.id === "npc-fantasy-worker-02")!;

    expect(
      matchArtwork([merchant02, noble01], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["human", "noble"],
        settingCues: ["tavern"],
      })?.id,
    ).toBe("npc-fantasy-noble-01");
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["human", "noble"],
        settingCues: ["tavern"],
      })?.id,
    ).not.toBe("npc-fantasy-merchant-02");

    expect(
      matchArtwork([worker02, cleric01], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["human", "cleric"],
        settingCues: ["village", "rural"],
      })?.id,
    ).toBe("npc-fantasy-cleric-01");
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["human", "cleric"],
        settingCues: ["village", "rural"],
      })?.id,
    ).not.toBe("npc-fantasy-worker-02");

    const bardInCity = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["human", "bard"],
      settingCues: ["city"],
    });
    expect(bardInCity?.id).toBe("npc-fantasy-bard-01");
    expect(bardInCity?.id).not.toBe("npc-fantasy-guard-01");
    expect(bardInCity?.id).not.toBe("npc-fantasy-scholar-01");
  });

  it("selects npc-fantasy-informant-01 for informant queries without colliding with rogue or urchin", () => {
    const informantMatch = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["informant"],
    });
    expect(informantMatch?.id).toBe("npc-fantasy-informant-01");

    const rogueMatch = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["rogue"],
    });
    expect(rogueMatch?.id).toBe("npc-fantasy-rogue-01");
    expect(rogueMatch?.id).not.toBe("npc-fantasy-informant-01");

    const urchinOnSeed = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["urchin"],
    });
    expect(urchinOnSeed?.id).toBe("npc-fantasy-urchin-01");
    expect(urchinOnSeed?.id).not.toBe("npc-fantasy-informant-01");

    const informantInTavern = matchArtwork(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["informant"],
      settingCues: ["urban", "tavern"],
    });
    expect(informantInTavern?.id).toBe("npc-fantasy-informant-01");
  });

  it("rejects contradictory known demographics without penalizing unknown metadata", () => {
    const maleGuard = asset("npc-guard-male", {
      type: "npc",
      primaryCues: ["guard"],
      demographicCues: ["male", "adult"],
    });
    const femaleGuard = asset("npc-guard-female", {
      type: "npc",
      primaryCues: ["guard"],
      demographicCues: ["female", "adult"],
    });
    const agedWizard = asset("npc-wizard-aged", {
      type: "npc",
      primaryCues: ["wizard"],
      demographicCues: ["male", "aged"],
    });
    const youngUrchin = asset("npc-urchin-young", {
      type: "npc",
      primaryCues: ["urchin"],
      demographicCues: ["female", "young"],
    });

    expect(
      matchArtwork([maleGuard, femaleGuard], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["guard"],
        demographicCues: ["female"],
      })?.id,
    ).toBe("npc-guard-female");

    expect(
      matchArtwork([maleGuard, femaleGuard], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["guard"],
      })?.id,
    ).toBe("npc-guard-female");

    // Explicitly conflicting age and gender are unsafe; abstain instead.
    expect(
      matchArtwork([agedWizard, youngUrchin], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["wizard"],
        demographicCues: ["female", "young"],
      }),
    ).toBeNull();

    // Explicit excludes on demographic cues still act as a hard gate when set.
    const excludedGuard = asset("npc-guard-excluded", {
      type: "npc",
      primaryCues: ["guard"],
      excludes: ["female"],
    });
    expect(
      matchArtwork([excludedGuard], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["guard"],
        demographicCues: ["female"],
      }),
    ).toBeNull();
  });
});

describe("typed compatibility on the real catalogue", () => {
  it.each([
    ["orc", "wizard"],
    ["dwarf", "smith"],
  ])("abstains rather than selecting incompatible %s %s", (ancestry, role) => {
    expect(
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: [ancestry, role],
        demographicCues: ["female"],
      }),
    ).toBeNull();
  });

  it("uses contextual weather and time to distinguish the real forest variants", () => {
    expect(
      matchArtwork(seedArtwork, {
        type: "location",
        genre: "fantasy",
        primaryCues: ["forest", "fog", "dawn"],
      })?.id,
    ).toBe("loc-fantasy-forest-02");
  });

  it("does not use a town workshop for a civic hall", () => {
    expect(
      matchArtwork(seedArtwork, {
        type: "location",
        genre: "fantasy",
        primaryCues: ["town", "town hall", "interior"],
      }),
    ).toBeNull();
  });

  it("permits reviewed neutral atmosphere for a fantasy world", () => {
    expect(
      matchArtwork(seedArtwork, {
        type: "atmosphere",
        genre: "fantasy",
        primaryCues: ["fog", "dawn"],
      })?.id,
    ).toBe("atmo-neutral-fog-01");
  });
});

describe("local match evidence", () => {
  it("never lets an untagged portrait stand in for a named non-human ancestry", () => {
    const generic = asset("generic", { type: "npc", primaryCues: ["wizard"] });
    const exact = asset("exact", {
      type: "npc",
      primaryCues: ["orc", "wizard"],
      demographicCues: ["female"],
    });
    const wrong = asset("wrong", {
      type: "npc",
      primaryCues: ["elf", "wizard"],
      demographicCues: ["female"],
    });
    const query = {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["orcish", "wizards"],
      demographicCues: ["female"],
    } as const;
    // Untagged art shows a human in practice, and the elf is the wrong people:
    // no portrait at all, so the caller can fall back to a silhouette.
    expect(matchArtworkWithEvidence([wrong, generic], query)).toBeNull();
    // An unspecified or human subject may still use the untagged portrait.
    for (const primaryCues of [["wizard"], ["human", "wizard"]])
      expect(
        matchArtworkWithEvidence([wrong, generic], {
          ...query,
          primaryCues,
          demographicCues: [],
        }),
      ).toMatchObject({ asset: { id: "generic" } });
    expect(
      matchArtworkWithEvidence([generic, wrong, exact], query),
    ).toMatchObject({
      asset: { id: "exact" },
      evidence: {
        coverage: "complete",
        missingPrimary: [],
        missingDemographic: [],
      },
    });
    expect(
      matchArtworkWithEvidence([exact], {
        ...query,
        primaryCues: ["wizard"],
        demographicCues: [],
      }),
    ).toMatchObject({
      evidence: {
        coverage: "partial",
        additionalPrimary: ["orc"],
        missingDemographic: [],
      },
    });
  });

  it("treats a further reviewed role as covered once the requested role matched", () => {
    const keeper = asset("keeper", {
      type: "npc",
      primaryCues: ["innkeeper", "human", "merchant"],
    });
    const query = { type: "npc", genre: "fantasy" } as const;
    expect(
      matchArtworkWithEvidence([keeper], {
        ...query,
        primaryCues: ["innkeeper", "human"],
      }),
    ).toMatchObject({
      evidence: { coverage: "complete", additionalPrimary: ["merchant"] },
    });
    // Without a requested role the extra role still marks a partial match,
    // and so does an ancestry the subject did not name.
    expect(
      matchArtworkWithEvidence([keeper], { ...query, primaryCues: ["human"] }),
    ).toMatchObject({ evidence: { coverage: "partial" } });
    expect(
      matchArtworkWithEvidence([keeper], {
        ...query,
        primaryCues: ["innkeeper"],
      }),
    ).toMatchObject({ evidence: { coverage: "partial" } });
  });

  it("keeps evidence deterministic across asset and query order", () => {
    const cues = {
      type: "location",
      genre: "fantasy",
      primaryCues: ["forest", "dawn", "fog"],
    } as const;
    const result = matchArtworkWithEvidence(seedArtwork, cues);
    expect(result).toEqual(
      matchArtworkWithEvidence([...seedArtwork].reverse(), {
        ...cues,
        primaryCues: [...cues.primaryCues].reverse(),
      }),
    );
    expect(result).toMatchObject({
      asset: { id: "loc-fantasy-forest-02" },
      evidence: {
        matchedPrimary: ["forest"],
        matchedTime: ["dawn", "fog"],
        missingTime: [],
      },
    });
  });

  it("rejects contradictory ancestry and non-overlapping roles even with ancestry overlap", () => {
    const fighter = asset("orc-fighter", {
      type: "npc",
      primaryCues: ["orc", "fighter"],
    });
    const elfWizard = asset("elf-wizard", {
      type: "npc",
      primaryCues: ["elf", "wizard"],
    });
    expect(
      matchArtwork([fighter, elfWizard], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["orc", "wizard", "scholar"],
      }),
    ).toBeNull();
    expect(
      matchArtwork([elfWizard], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["half-elf", "wizard"],
      }),
    ).toBeNull();
  });

  it("honors exclusions even when they occur in secondary fields", () => {
    const forest = asset("forest", { excludes: ["fog"] });
    expect(
      matchArtwork([forest], {
        type: "location",
        genre: "fantasy",
        primaryCues: ["forest"],
        timeCues: ["misty"],
      }),
    ).toBeNull();
    expect(
      matchArtwork([forest], {
        type: "location",
        genre: "fantasy",
        primaryCues: [],
        settingCues: ["forest"],
        timeCues: ["day"],
      }),
    ).toBeNull();
  });

  it.each(["unknown", "unsupported"] as const)(
    "refuses genre-specific art for %s styles",
    (genre) => {
      expect(
        matchArtwork(seedArtwork, {
          type: "location",
          genre,
          primaryCues: ["market"],
        }),
      ).toBeNull();
      expect(
        matchArtworkWithEvidence(seedArtwork, {
          type: "atmosphere",
          genre,
          primaryCues: ["fog"],
        }),
      ).toMatchObject({
        asset: { id: "atmo-neutral-fog-01" },
        evidence: { genre: "neutral-fallback", coverage: "partial" },
      });
    },
  );
});

describe("reviewed published portrait variants", () => {
  it("chooses appropriate contemporary security, archive and medic portraits", () => {
    const choose = (
      role: string,
      presentation: string,
      context: string[] = [],
    ) =>
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "contemporary",
        primaryCues: [role],
        demographicCues: [presentation, "adult"],
        settingCues: context,
      })?.id;
    expect(choose("guard", "female", ["forest", "rural"])).toBe(
      "npc-contemporary-scholar-01",
    );
    expect(choose("scholar", "female", ["interior", "urban"])).toBe(
      "npc-contemporary-guard-02",
    );
    expect(choose("healer", "female")).toBe("npc-contemporary-medic-01");
    expect(choose("healer", "male")).toBe("npc-contemporary-medic-02");
  });

  it("distinguishes familiar fantasy role variants by apparent age and presentation", () => {
    const choose = (role: string, demographics: string[]) =>
      matchArtwork(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: [role],
        demographicCues: demographics,
      })?.id;
    expect(choose("traveller", ["male", "aged"])).toBe(
      "npc-fantasy-traveller-03",
    );
    expect(choose("worker", ["young"])).toBe("npc-fantasy-worker-04");
    expect(
      seedArtwork.find((a) => a.id === choose("guard", ["female", "adult"]))
        ?.demographicCues,
    ).toContain("female");
    expect(
      matchArtwork(
        seedArtwork.filter((a) => a.id.startsWith("npc-fantasy-guard-")),
        {
          type: "npc",
          genre: "fantasy",
          primaryCues: ["guard"],
          demographicCues: ["male", "young"],
        },
      ),
    ).toBeNull();
  });

  it("does not confuse a noble or minstrel with a merchant or guess a dragonborn's presentation", () => {
    for (const id of [
      "npc-fantasy-human-noble-01",
      "npc-fantasy-halfling-bard-01",
      "npc-contemporary-noble-01",
      "npc-contemporary-merchant-02",
    ]) {
      const portrait = seedArtwork.find((a) => a.id === id)!;
      expect(portrait.primaryCues).not.toContain("merchant");
    }
    const dragonborn = seedArtwork.find(
      (a) => a.id === "npc-fantasy-dragonborn-paladin-01",
    )!;
    expect(dragonborn.demographicCues ?? []).toEqual([]);
    expect(
      matchArtwork([dragonborn], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["dragonborn", "paladin"],
        demographicCues: ["androgynous"],
      })?.id,
    ).toBe(dragonborn.id);
  });
});

it("abstains from ancestry-only NPC substitution when an explicit structured cue is unmapped", () => {
  const sparse = {
    type: "npc",
    genre: "fantasy",
    primaryCues: ["human"],
  } as const;
  expect(matchArtwork(seedArtwork, sparse)).not.toBeNull();
  expect(
    matchArtwork(seedArtwork, { ...sparse, hasUnmappedPersonCue: true }),
  ).toBeNull();
  expect(
    matchArtwork(seedArtwork, {
      ...sparse,
      primaryCues: ["human", "smith"],
      hasUnmappedPersonCue: true,
    })?.id,
  ).toBe("npc-fantasy-worker-01");
});

it("keeps matchArtwork and matchArtworkWithEvidence invariant when NPC metadata layers are added (#5963)", () => {
  const baseNpc: ArtworkAsset = {
    ...asset("npc-contemporary-official-01", {
      type: "npc",
      genres: ["contemporary"],
      primaryCues: ["official"],
      moodCues: [],
      demographicCues: ["adult", "female"],
    }),
  };
  const enrichedNpc: ArtworkAsset = {
    ...baseNpc,
    provenance: {
      ...baseNpc.provenance,
      intendedIdentity: {
        version: 1,
        variantMode: "requested-identity",
        signalOrigin: "public-generator",
        representativeVariantSuggested: false,
        nonDeterministicContext: true,
        facets: {
          nationality: {
            requirement: "requested",
            status: "explicit",
            values: ["filipino"],
          },
        },
      },
      visualIdentity: {
        schemaVersion: 1,
        promptVersion: 2,
        source: "llm",
        model: "luna-fast",
        identity: {
          apparentAge: "mid thirties",
          physique: "lean build",
          presentation: "female",
          faceMorphology: "oval face, dark eyes",
          hairAndGrooming: "wavy black hair",
          complexionAndMarks: "medium-brown skin",
          attireAndAccessories: "charcoal blazer",
        },
      },
    },
    review: {
      ...baseNpc.review,
      identityReview: {
        schemaVersion: 1,
        reviewState: "approved",
        visibleFeatures: {
          complexion: "medium-brown",
          hairColour: "black",
          hairTexture: "wavy",
        },
      },
    },
  };

  const query = {
    type: "npc" as const,
    genre: "contemporary" as const,
    primaryCues: ["official"],
    demographicCues: ["adult", "female"],
  };
  expect(matchArtwork([enrichedNpc], query)?.id).toBe(
    matchArtwork([baseNpc], query)?.id,
  );
  expect(matchArtworkWithEvidence([enrichedNpc], query)?.evidence).toEqual(
    matchArtworkWithEvidence([baseNpc], query)?.evidence,
  );
});

describe("identity-aware matching (#5964)", () => {
  const makeReviewedNpc = (
    id: string,
    opts: {
      primaryCues?: string[];
      demographicCues?: string[];
      genres?: ArtworkAsset["genres"];
      reviewState?: "approved" | "adjusted" | "unverified";
      visibleFeatures?: {
        complexion?: string;
        hairColour?: string;
        hairTexture?: string;
      };
      nationality?: string[];
      culturalHeritage?: string[];
      withdrawn?: boolean;
    } = {},
  ): ArtworkAsset => {
    const base = asset(id, {
      type: "npc",
      genres: opts.genres ?? ["fantasy"],
      primaryCues: opts.primaryCues ?? ["guard"],
      moodCues: [],
      demographicCues: opts.demographicCues ?? ["female", "adult"],
      withdrawn: opts.withdrawn,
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
        visualIdentity: {
          schemaVersion: 1,
          promptVersion: 2,
          source: "llm",
          model: "luna-fast",
          identity: {
            apparentAge: "adult",
            physique: "athletic",
            presentation: "female",
            faceMorphology: "unparsed prose",
            hairAndGrooming: "bright blonde straight hair in prose",
            complexionAndMarks: "pale porcelain skin in prose",
            attireAndAccessories: "cloak",
          },
        },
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
  };

  it("reads only approved/adjusted identityReview and ignores unverified, withdrawn, and visualIdentity prose", () => {
    const unverified = makeReviewedNpc("npc-unverified", {
      reviewState: "unverified",
      nationality: ["filipino"],
      visibleFeatures: { complexion: "medium-brown", hairColour: "black" },
    });
    const withdrawn = makeReviewedNpc("npc-withdrawn", {
      reviewState: "approved",
      withdrawn: true,
      visibleFeatures: { complexion: "medium-brown" },
    });
    const adjusted = makeReviewedNpc("npc-adjusted", {
      reviewState: "adjusted",
      nationality: ["filipino"],
      culturalHeritage: ["southeast-asian"],
      visibleFeatures: {
        complexion: "medium-brown",
        hairColour: "black",
        hairTexture: "wavy",
      },
    });
    const place = asset("loc-1", { type: "location" });

    expect(readApprovedAssetIdentity(unverified)).toBeNull();
    expect(readApprovedAssetIdentity(withdrawn)).toBeNull();
    expect(readApprovedAssetIdentity(place)).toBeNull();
    expect(readApprovedAssetIdentity(adjusted)).toEqual({
      reviewState: "adjusted",
      nationality: ["filipino"],
      culturalHeritage: ["southeast-asian"],
      complexion: "medium-brown",
      hairColour: ["black"],
      hairTexture: "wavy",
    });
  });

  it("elevates compatible reviewed visual features and excludes explicit visual contradictions", () => {
    const unlabelled = asset("npc-guard-legacy", {
      type: "npc",
      primaryCues: ["guard"],
      moodCues: [],
      demographicCues: ["female", "adult"],
    });
    const paleStraight = makeReviewedNpc("npc-guard-pale", {
      reviewState: "approved",
      visibleFeatures: {
        complexion: "pale",
        hairColour: "blonde",
        hairTexture: "straight",
      },
    });
    const adjacent = makeReviewedNpc("npc-guard-adjacent", {
      reviewState: "approved",
      visibleFeatures: {
        complexion: "tan",
        hairColour: "dark-brown",
        hairTexture: "curly",
      },
    });
    const exact = makeReviewedNpc("npc-guard-exact", {
      reviewState: "adjusted",
      visibleFeatures: {
        complexion: "medium-brown",
        hairColour: "black",
        hairTexture: "wavy",
      },
    });

    const query = {
      type: "npc" as const,
      genre: "fantasy" as const,
      primaryCues: ["guard"],
      demographicCues: ["female", "adult"],
      npcIdentity: {
        complexionStatus: "explicit" as const,
        complexion: "medium-brown",
        hairColourStatus: "explicit" as const,
        hairColour: ["black"],
        hairTextureStatus: "explicit" as const,
        hairTexture: "wavy",
      },
    };

    // Exact beats adjacent, unlabelled, and incompatible pale/straight.
    const best = matchArtworkWithEvidence(
      [unlabelled, paleStraight, adjacent, exact],
      query,
    );
    expect(best?.asset.id).toBe("npc-guard-exact");
    expect(best?.evidence.coverage).toBe("complete");
    expect(best?.evidence.identityCoverage).toBe("complete");

    // Adjacent beats unlabelled, with partial identity coverage.
    const next = matchArtworkWithEvidence([unlabelled, adjacent], query);
    expect(next?.asset.id).toBe("npc-guard-adjacent");
    expect(next?.evidence.coverage).toBe("partial");
    expect(next?.evidence.identityCoverage).toBe("partial");

    // Unlabelled remains usable with partial coverage (never exact/complete).
    const legacy = matchArtworkWithEvidence([unlabelled], query);
    expect(legacy?.asset.id).toBe("npc-guard-legacy");
    expect(legacy?.evidence.coverage).toBe("partial");
    expect(legacy?.evidence.identityCoverage).toBe("unlabelled");

    // Only contradictory reviewed portrait exists -> abstain cleanly (null).
    expect(matchArtworkWithEvidence([paleStraight], query)).toBeNull();
  });

  it("never hard-rejects on nationality or culturalHeritage and never infers complexion from them", () => {
    const koreanPortrait = makeReviewedNpc("npc-korean", {
      reviewState: "approved",
      nationality: ["korean"],
      visibleFeatures: { complexion: "fair" },
    });
    const unlabelledPortrait = asset("npc-unlabelled", {
      type: "npc",
      primaryCues: ["guard"],
      moodCues: [],
      demographicCues: ["female", "adult"],
    });

    const filipinoQuery = {
      type: "npc" as const,
      genre: "fantasy" as const,
      primaryCues: ["guard"],
      demographicCues: ["female", "adult"],
      npcIdentity: {
        nationalityStatus: "explicit" as const,
        nationality: ["filipino"],
      },
    };

    // Korean portrait is not hard-rejected when it is the only option,
    // though an unlabelled portrait ranks ahead of a mismatched nationality (-2 vs 0).
    expect(matchArtwork([koreanPortrait], filipinoQuery)?.id).toBe(
      "npc-korean",
    );
    expect(
      matchArtwork([koreanPortrait, unlabelledPortrait], filipinoQuery)?.id,
    ).toBe("npc-unlabelled");

    // Distinct nationality + culturalHeritage (British + West-African + dark-brown):
    // British never rejects or conflicts with dark-brown complexion.
    const britishWestAfrican = makeReviewedNpc("npc-british-wa", {
      reviewState: "approved",
      nationality: ["british"],
      culturalHeritage: ["west-african"],
      visibleFeatures: { complexion: "dark-brown", hairTexture: "coily" },
    });
    const match = matchArtworkWithEvidence([britishWestAfrican], {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["guard"],
      demographicCues: ["female", "adult"],
      npcIdentity: {
        nationalityStatus: "explicit",
        nationality: ["british"],
        culturalHeritageStatus: "explicit",
        culturalHeritage: ["west-african"],
        complexionStatus: "explicit",
        complexion: "dark-brown",
        hairTextureStatus: "explicit",
        hairTexture: "coily",
      },
    });
    expect(match?.asset.id).toBe("npc-british-wa");
    expect(match?.evidence.identityCoverage).toBe("complete");
    expect(match?.evidence.coverage).toBe("complete");
  });

  it("keeps role, ancestry, gender, and age strictly ahead of all identity bonuses", () => {
    const matchingDemographicsOnly = asset("npc-guard-female-aged", {
      type: "npc",
      primaryCues: ["guard"],
      moodCues: [],
      demographicCues: ["female", "aged"],
    });
    const missingAgeFullIdentity = makeReviewedNpc("npc-guard-female-no-age", {
      reviewState: "approved",
      nationality: ["filipino"],
      culturalHeritage: ["filipino"],
      demographicCues: ["female"],
      visibleFeatures: {
        complexion: "medium-brown",
        hairColour: "black",
        hairTexture: "wavy",
      },
    });
    const nonHumanHumanMismatch = makeReviewedNpc("npc-human-matching-skin", {
      reviewState: "approved",
      primaryCues: ["human", "wizard"],
      demographicCues: ["female", "adult"],
      visibleFeatures: { complexion: "medium-brown" },
    });

    // Core demographic (aged) outranks all 5 matching identity facets.
    expect(
      matchArtwork([missingAgeFullIdentity, matchingDemographicsOnly], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["guard"],
        demographicCues: ["female", "aged"],
        npcIdentity: {
          nationalityStatus: "explicit",
          nationality: ["filipino"],
          culturalHeritageStatus: "explicit",
          culturalHeritage: ["filipino"],
          complexionStatus: "explicit",
          complexion: "medium-brown",
          hairColourStatus: "explicit",
          hairColour: ["black"],
          hairTextureStatus: "explicit",
          hairTexture: "wavy",
        },
      })?.id,
    ).toBe("npc-guard-female-aged");

    // Fantasy ancestry conflict still abstains even when complexion matches.
    expect(
      matchArtwork([nonHumanHumanMismatch], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["orc", "wizard"],
        demographicCues: ["female", "adult"],
        npcIdentity: {
          complexionStatus: "explicit",
          complexion: "medium-brown",
        },
      }),
    ).toBeNull();
  });

  it("ignores ambiguous/contradictory query facets and non-NPC npcIdentity, and preserves metadata across tag overrides", () => {
    const palePortrait = makeReviewedNpc("npc-pale", {
      reviewState: "approved",
      visibleFeatures: { complexion: "pale" },
    });
    // Ambiguous complexion does not trigger exclusion against pale.
    const match = matchArtworkWithEvidence([palePortrait], {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["guard"],
      demographicCues: ["female", "adult"],
      npcIdentity: {
        complexionStatus: "ambiguous",
        complexion: "dark-brown",
        nationalityStatus: "contradictory",
        nationality: ["filipino"],
      },
    });
    expect(match?.asset.id).toBe("npc-pale");
    expect(match?.evidence.identityCoverage).toBe("not-requested");
    expect(match?.evidence.coverage).toBe("complete");

    // Non-NPC subjects ignore npcIdentity.
    const loc = asset("loc-forest", { type: "location" });
    expect(
      matchArtworkWithEvidence([loc], {
        type: "location",
        genre: "fantasy",
        primaryCues: ["forest"],
        npcIdentity: {
          complexionStatus: "explicit",
          complexion: "dark-brown",
        },
      })?.evidence.identityCoverage,
    ).toBe("not-requested");

    // Assets tagged via Studio preserve intendedIdentity and identityReview.
    const taggedAsset: ArtworkAsset = {
      ...structuredClone(palePortrait),
      primaryCues: ["guard"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      demographicCues: ["female", "adult"],
      excludes: [],
    };
    expect(taggedAsset.review.identityReview).toEqual(
      palePortrait.review.identityReview,
    );
  });
});

describe("seeded tie-breaking (#5989)", () => {
  const tiedNpc = (id: string, extraCues: string[] = []): ArtworkAsset =>
    asset(id, {
      type: "npc",
      genres: ["fantasy"],
      primaryCues: ["half-elf", "rogue", ...extraCues],
      moodCues: [],
      demographicCues: ["adult", "female"],
    });

  const pool = [
    tiedNpc("npc-half-elf-rogue-03"),
    tiedNpc("npc-half-elf-rogue-01"),
    tiedNpc("npc-half-elf-rogue-04"),
    tiedNpc("npc-half-elf-rogue-02"),
  ];

  const baseQuery = {
    type: "npc" as const,
    genre: "fantasy" as const,
    primaryCues: ["half-elf", "rogue"],
    demographicCues: ["adult", "female"],
  };

  it("rotates across tied top-scoring matches for different seeds while ignoring lower-scoring candidates", () => {
    const lowerScored = tiedNpc("npc-half-elf-rogue-00-extra", ["traveller"]);
    const candidates = [...pool, lowerScored];
    const seeds = [
      "Tavi Orsani",
      "Lyra Vance",
      "Kaelen Dusk",
      "Mira Thorne",
      "Sera Flint",
      "Nyx Vane",
      "Bram Mercer",
      "Orin Ash",
    ];
    const pickedIds = new Set(
      seeds.map((seed) => matchArtwork(candidates, { ...baseQuery, seed })?.id),
    );
    expect(pickedIds.size).toBeGreaterThan(1);
    expect(pickedIds.has(lowerScored.id)).toBe(false);
    for (const id of pickedIds) {
      expect(pool.map((a) => a.id)).toContain(id);
    }
  });

  it("selects the exact same portrait for the same seed regardless of asset array order", () => {
    const forward = matchArtworkWithEvidence(pool, {
      ...baseQuery,
      seed: "Tavi Orsani",
    });
    const reversed = matchArtworkWithEvidence([...pool].reverse(), {
      ...baseQuery,
      seed: "Tavi Orsani",
    });
    const rotated = matchArtworkWithEvidence(
      [pool[2]!, pool[0]!, pool[3]!, pool[1]!],
      { ...baseQuery, seed: "Tavi Orsani" },
    );
    const padded = matchArtworkWithEvidence(pool, {
      ...baseQuery,
      seed: "  Tavi Orsani  ",
    });

    expect(forward?.asset.id).toBeDefined();
    expect(reversed?.asset.id).toBe(forward?.asset.id);
    expect(rotated?.asset.id).toBe(forward?.asset.id);
    expect(padded?.asset.id).toBe(forward?.asset.id);
  });

  it("preserves lowest-asset.id deterministic tie-breaking when seed is missing or empty", () => {
    expect(matchArtwork(pool, baseQuery)?.id).toBe("npc-half-elf-rogue-01");
    expect(matchArtwork(pool, { ...baseQuery, seed: "" })?.id).toBe(
      "npc-half-elf-rogue-01",
    );
    expect(matchArtwork(pool, { ...baseQuery, seed: "   \t " })?.id).toBe(
      "npc-half-elf-rogue-01",
    );
  });

  it("ties plain NPC queries across portraits with extra non-identity props/flavor cues and rotates by seed", () => {
    const plain = tiedNpc("npc-half-elf-rogue-plain");
    const cutlass = {
      ...tiedNpc("npc-half-elf-rogue-cutlass"),
      featureCues: ["cutlass", "weathered"],
    };
    const lockpicks = {
      ...tiedNpc("npc-half-elf-rogue-lockpicks"),
      featureCues: [
        "lockpicks",
        "sea-worn",
        "cord-knot",
        "deckcoat",
        "salt-stained",
      ],
    };
    const propPool = [plain, cutlass, lockpicks];
    const seeds = [
      "Tavi Orsani",
      "Lyra Vance",
      "Kaelen Dusk",
      "Mira Thorne",
      "Sera Flint",
      "Nyx Vane",
      "Bram Mercer",
      "Orin Ash",
    ];
    const plainScore = matchArtworkWithEvidence([plain], baseQuery)?.evidence
      .score;
    expect(matchArtworkWithEvidence([cutlass], baseQuery)?.evidence.score).toBe(
      plainScore,
    );
    expect(
      matchArtworkWithEvidence([lockpicks], baseQuery)?.evidence.score,
    ).toBe(plainScore);

    const pickedIds = new Set(
      seeds.map((seed) => matchArtwork(propPool, { ...baseQuery, seed })?.id),
    );
    expect(pickedIds.size).toBeGreaterThan(1);
    expect(pickedIds.has(cutlass.id)).toBe(true);
    for (const id of pickedIds) {
      expect(propPool.map((a) => a.id)).toContain(id);
    }
  });

  it("deterministically prefers the portrait carrying a requested prop cue", () => {
    const plain = tiedNpc("npc-half-elf-rogue-plain");
    const cutlass = {
      ...tiedNpc("npc-half-elf-rogue-cutlass"),
      featureCues: ["cutlass", "weathered"],
    };
    const lockpicks = {
      ...tiedNpc("npc-half-elf-rogue-lockpicks"),
      featureCues: ["lockpicks", "sea-worn"],
    };
    const propPool = [plain, cutlass, lockpicks];
    const cutlassQuery = {
      ...baseQuery,
      featureCues: ["cutlass"],
    };

    for (const seed of ["", "Tavi Orsani", "Lyra Vance", "Orin Ash"]) {
      expect(matchArtwork(propPool, { ...cutlassQuery, seed })?.id).toBe(
        cutlass.id,
      );
      expect(
        matchArtwork([...propPool].reverse(), { ...cutlassQuery, seed })?.id,
      ).toBe(cutlass.id);
    }
  });

  it("retains the unmatched-primary penalty for non-NPC assets", () => {
    const exactForest = asset("loc-forest-exact", {
      type: "location",
      primaryCues: ["forest"],
    });
    const extraForest = asset("loc-forest-extra", {
      type: "location",
      primaryCues: ["forest", "coast"],
    });
    const picked = new Set(
      ["seed-1", "seed-2", "seed-3", "seed-4"].map(
        (seed) =>
          matchArtwork([extraForest, exactForest], {
            type: "location",
            genre: "fantasy",
            primaryCues: ["forest"],
            seed,
          })?.id,
      ),
    );
    expect([...picked]).toEqual([exactForest.id]);
  });
});

describe("relational monster matching and preferred vs required evidence (#6002)", () => {
  const monsterAsset = (
    id: string,
    primaryCues: string[],
    settingCues: string[] = [],
  ): ArtworkAsset =>
    ({
      ...asset(id),
      type: "monster",
      primaryCues,
      settingCues,
      moodCues: [],
      timeCues: [],
    }) as ArtworkAsset;

  const mirageRequired = [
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
  ];

  it("treats preferred coat/effect/temperament or habitat mismatch as partial compatibility and ranks exact preferred match higher", () => {
    const exactMirage = monsterAsset(
      "monster-mirage-exact",
      [
        ...mirageRequired,
        "tawny-fur",
        "pebbled-flanks",
        "heat-shimmer",
        "sapient",
      ],
      ["desert"],
    );
    const variantMirage = monsterAsset(
      "monster-mirage-amber",
      [...mirageRequired, "amber-fur", "pebbled-flanks", "sapient"],
      ["badlands"],
    );

    const query = {
      type: "monster" as const,
      genre: "fantasy" as const,
      primaryCues: [
        ...mirageRequired,
        "tawny-fur",
        "pebbled-flanks",
        "heat-shimmer",
        "sapient",
      ],
      settingCues: ["desert"],
    };

    const partialOnly = matchArtworkWithEvidence([variantMirage], query);
    expect(partialOnly?.asset.id).toBe("monster-mirage-amber");
    expect(partialOnly?.evidence.coverage).toBe("partial");
    expect(partialOnly?.evidence.missingPrimary).toEqual([]);
    expect(partialOnly?.evidence.missingPreferred).toEqual([
      "heat-shimmer",
      "tawny-fur",
    ]);

    const best = matchArtworkWithEvidence([variantMirage, exactMirage], query);
    expect(best?.asset.id).toBe("monster-mirage-exact");
    expect(best?.evidence.coverage).toBe("complete");
    expect(best?.evidence.missingPreferred).toEqual([]);
  });

  it("retains open monster anchors such as basilisk and manticore through partitionVisualCues", () => {
    const basilisk = monsterAsset(
      "monster-basilisk",
      ["basilisk", "eight-legged"],
      ["cave"],
    );
    const match = matchArtworkWithEvidence([basilisk], {
      type: "monster",
      genre: "fantasy",
      primaryCues: ["basilisk", "eight-legged", "cave"],
    });
    expect(match?.asset.id).toBe("monster-basilisk");
    expect(match?.evidence.coverage).toBe("complete");
  });

  it("retains known preferred cues through partitioning and reports their coverage", () => {
    const scarred = monsterAsset("monster-scarred-wolf", [
      "wolf",
      "beast",
      "medium",
      "quadruped",
      "scarred",
    ]);
    const typed = partitionVisualCues("monster", [
      "wolf",
      "medium",
      "quadruped",
      "scarred",
    ]);
    expect(typed.primaryCues).toContain("scarred");
    expect(typed.preferredCues).toContain("scarred");

    const exact = matchArtworkWithEvidence([scarred], {
      type: "monster",
      genre: "fantasy",
      primaryCues: ["wolf", "medium", "quadruped", "scarred"],
    });
    expect(exact?.asset.id).toBe(scarred.id);
    expect(exact?.evidence.matchedPreferred).toContain("scarred");
    expect(exact?.evidence.coverage).toBe("complete");

    const partial = matchArtworkWithEvidence([scarred], {
      type: "monster",
      genre: "fantasy",
      primaryCues: ["wolf", "medium", "quadruped", "scarred", "weathered"],
    });
    expect(partial?.evidence.missingPreferred).toContain("weathered");
    expect(partial?.evidence.coverage).toBe("partial");
  });
});

describe("open NPC identity cue scoring & partial coverage", () => {
  it("matches Captain Casse open cues against npc-fantasy-guard-02 as partial with missingPrimary", () => {
    const match = matchArtworkWithEvidence(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["paladin", "warforged", "clockwork-driven", "honor-bound"],
      demographicCues: ["female"],
    });
    expect(match?.asset.id).toBe("npc-fantasy-guard-02");
    expect(match?.evidence.coverage).toBe("partial");
    expect(match?.evidence.matchedPrimary).toEqual(["paladin"]);
    expect(match?.evidence.missingPrimary).toEqual([
      "clockwork-driven",
      "honor-bound",
      "warforged",
    ]);

    const twoCueMatch = matchArtworkWithEvidence(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["warforged", "paladin"],
    });
    expect(twoCueMatch?.asset.id).toBe("npc-fantasy-guard-02");
    expect(twoCueMatch?.evidence.coverage).toBe("partial");
    expect(twoCueMatch?.evidence.missingPrimary).toEqual(["warforged"]);
  });

  it("penalises unmatched open identity cues on catalogue assets and avoids false complete coverage on bare role queries", () => {
    const plainPaladin = asset("npc-plain-paladin", {
      type: "npc",
      primaryCues: ["paladin"],
      moodCues: [],
    });
    const warforgedPaladin = asset("npc-warforged-paladin", {
      type: "npc",
      primaryCues: ["warforged", "paladin"],
      moodCues: [],
    });

    const bareMatchAgainstWarforged = matchArtworkWithEvidence(
      [warforgedPaladin],
      {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["paladin"],
      },
    );
    expect(bareMatchAgainstWarforged?.evidence.coverage).toBe("partial");
    expect(bareMatchAgainstWarforged?.evidence.additionalPrimary).toEqual([
      "warforged",
    ]);

    const barePlainScore = matchArtworkWithEvidence([plainPaladin], {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["paladin"],
    })!.evidence.score;
    expect(bareMatchAgainstWarforged!.evidence.score).toBe(barePlainScore - 1);

    expect(
      matchArtwork([warforgedPaladin, plainPaladin], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["paladin"],
      })?.id,
    ).toBe("npc-plain-paladin");

    expect(
      matchArtworkWithEvidence([warforgedPaladin, plainPaladin], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["warforged", "paladin"],
      }),
    ).toMatchObject({
      asset: { id: "npc-warforged-paladin" },
      evidence: { coverage: "complete", missingPrimary: [] },
    });
  });
});
