import { describe, expect, it } from "vitest";
import { matchArtwork, matchArtworkWithEvidence } from "../src/matching";
import type { ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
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
