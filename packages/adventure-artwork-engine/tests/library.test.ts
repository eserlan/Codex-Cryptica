import { describe, test, expect } from "vitest";
import type { ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import { AWAITING_ART_GENRES, COVER_STAND_INS } from "../src/genres";
import { selectFallbackCover, selectIllustration } from "../src/library";

const tavern = { type: "location", title: "River Tavern" };
const npcFixture = seedArtwork.find((asset) => asset.type === "npc")!;
const makeMonster = (
  id: string,
  primaryCues: string[],
  overrides: Partial<ArtworkAsset> = {},
): ArtworkAsset =>
  ({
    ...npcFixture,
    id,
    type: "monster",
    genres: ["fantasy"],
    primaryCues,
    settingCues: [],
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    excludes: [],
    ...overrides,
  }) as ArtworkAsset;

const wolf = makeMonster("monster-wolf", ["wolf", "beast", "medium"], {
  settingCues: ["forest"],
});
const undead = makeMonster("monster-undead", ["undead"], {
  genres: ["fantasy", "horror"],
});
const aberration = makeMonster("monster-aberration", ["aberration"], {
  genres: ["science-fiction", "horror"],
});
const monsterCatalogue = [...seedArtwork, wolf, undead, aberration];

test("stable compatible results and no speculative cross-category matches", () => {
  const pick = selectIllustration(seedArtwork, tavern, "fantasy");
  expect(pick?.primaryCues).toContain("tavern");
  // The neutral workspace ranks genre-neutral art first, then borrows fantasy.
  expect(
    selectIllustration(seedArtwork, tavern, "workspace")?.genres,
  ).toContain("neutral");
  expect(selectIllustration(seedArtwork, tavern, "default")).toEqual(
    selectIllustration(seedArtwork, tavern, "workspace"),
  );
  expect(selectIllustration(seedArtwork, tavern, "Classic Fantasy")).toEqual(
    pick,
  );
  expect(
    selectIllustration(
      seedArtwork,
      { type: "npc", title: "Town Guard" },
      "fantasy",
    )?.type,
  ).toBe("npc");
  for (const type of ["creature", "item", "note"])
    expect(
      selectIllustration(seedArtwork, { ...tavern, type }, "fantasy"),
    ).toBeNull();
  expect(selectIllustration(seedArtwork, tavern, "western")).toBeNull();
  expect(
    selectIllustration(
      seedArtwork,
      { type: "location", title: "Mystery" },
      "fantasy",
    ),
  ).toBeNull();
});

describe("selectIllustration creature, monster, and structured cues", () => {
  test("matches NPCs using structured generator cues and field aliases", () => {
    const bartender = selectIllustration(
      seedArtwork,
      { type: "npc", title: "Bram", cues: ["bartender"] },
      "fantasy",
    );
    expect(bartender?.type).toBe("npc");
    expect(bartender?.primaryCues).toContain("innkeeper");

    const villain = selectIllustration(
      seedArtwork,
      { type: "villain", title: "Lord Vane", cues: ["noble"] },
      "fantasy",
    );
    expect(villain?.type).toBe("npc");
    expect(villain?.primaryCues).toContain("noble");
  });

  test("routes categorized NPC featureCues and settingCues cleanly in selectIllustration without polluting primaryCues", () => {
    const nomadCatalogue: typeof seedArtwork = [
      {
        ...seedArtwork.find((a) => a.type === "npc")!,
        id: "npc-cyberpunk-nomad-01",
        genres: ["cyberpunk"],
        primaryCues: ["nomad"],
        demographicCues: ["male", "adult"],
        featureCues: ["oil-stained"],
        settingCues: ["culvert"],
        moodCues: ["tense"],
        timeCues: ["night"],
      },
    ];
    const matched = selectIllustration(
      nomadCatalogue,
      {
        type: "character",
        title: "Toma Zoric",
        cues: ["nomad"],
        demographicCues: ["male", "adult"],
        featureCues: ["oil-stained"],
        settingCues: ["culvert"],
        moodCues: ["tense"],
        timeCues: ["night"],
      },
      "Cyberpunk / Corporate",
    );
    expect(matched?.id).toBe("npc-cyberpunk-nomad-01");
  });

  test("matches creature, monster, and alien-race subjects using aliases, species, setting, and genre", () => {
    expect(
      selectIllustration(
        monsterCatalogue,
        { type: "creature", title: "Dire Fang", cues: ["wolf", "forest"] },
        "fantasy",
      )?.id,
    ).toBe("monster-wolf");

    expect(
      selectIllustration(
        monsterCatalogue,
        {
          type: "monster",
          title: "Risen Sentinel",
          cues: ["Undead / Reanimated"],
        },
        "horror",
      )?.id,
    ).toBe("monster-undead");

    expect(
      selectIllustration(
        monsterCatalogue,
        {
          type: "creature",
          title: "Hollow Stalker",
          cues: ["Natural Beast"],
          labels: ["wolf"],
        },
        "fantasy",
      )?.id,
    ).toBe("monster-wolf");

    expect(
      selectIllustration(
        monsterCatalogue,
        {
          type: "alien-race",
          title: "Void Chorus",
          cues: ["aberration / eldritch horror"],
        },
        "scifi",
      )?.id,
    ).toBe("monster-aberration");
  });

  test("abstains cleanly when no specific creature anchor or compatible asset exists", () => {
    expect(
      selectIllustration(
        monsterCatalogue,
        {
          type: "creature",
          title: "Unknown Thing",
          cues: ["creature", "large"],
        },
        "fantasy",
      ),
    ).toBeNull();
    expect(
      selectIllustration(
        monsterCatalogue,
        { type: "creature", title: "River Tavern" },
        "fantasy",
      ),
    ).toBeNull();
    expect(
      selectIllustration(
        monsterCatalogue,
        { type: "creature", title: "Cinder Wyrm", cues: ["dragon"] },
        "fantasy",
      ),
    ).toBeNull();
    expect(
      selectIllustration(
        monsterCatalogue,
        { type: "creature", title: "Prairie Wolf", cues: ["wolf"] },
        "western",
      ),
    ).toBeNull();
  });

  test("retains structured open monster anatomy cues without leaking arbitrary title tokens (#6002)", () => {
    const mirageAsset = makeMonster(
      "monster-mirage-cantor-01",
      [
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
        "tawny-fur",
      ],
      {
        settingCues: ["desert"],
      },
    );
    const catalogue = [...monsterCatalogue, mirageAsset];

    // Title words "Mirage Cantor" must not leak into primaryCues
    expect(
      selectIllustration(
        catalogue,
        {
          type: "creature",
          title: "Mirage Cantor",
          cues: [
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
            "tawny-fur",
            "desert",
          ],
        },
        "fantasy",
      )?.id,
    ).toBe("monster-mirage-cantor-01");

    // Arbitrary title tokens on an open species must not block wolf match either
    expect(
      selectIllustration(
        catalogue,
        {
          type: "creature",
          title: "Dire Fang",
          cues: ["wolf", "forest"],
        },
        "fantasy",
      )?.id,
    ).toBe("monster-wolf");
  });

  test("resolves runtime aliases in selectIllustration ahead of ARTWORK_ALIASES (#5991)", () => {
    const watchman = selectIllustration(
      seedArtwork,
      { type: "npc", title: "Kael", cues: ["watchman"] },
      "fantasy",
      { watchman: "guard" },
    );
    expect(watchman?.type).toBe("npc");
    expect(watchman?.primaryCues).toContain("guard");

    const tavernAlias = selectIllustration(
      seedArtwork,
      { type: "location", title: "Rusty Tankard", cues: ["alehouse"] },
      "fantasy",
      new Map([["alehouse", "tavern"]]),
    );
    expect(tavernAlias?.type).toBe("location");
    expect(tavernAlias?.primaryCues).toContain("tavern");
  });
});

describe("selectIllustration tied-portrait rotation (#5989)", () => {
  const makeTiedRogue = (id: string): ArtworkAsset => ({
    ...npcFixture,
    id,
    type: "npc",
    genres: ["fantasy"],
    primaryCues: ["half-elf", "rogue"],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    demographicCues: ["adult", "female"],
    excludes: [],
  });

  const roguePool = [
    makeTiedRogue("npc-fantasy-half-elf-rogue-03"),
    makeTiedRogue("npc-fantasy-half-elf-rogue-01"),
    makeTiedRogue("npc-fantasy-half-elf-rogue-04"),
    makeTiedRogue("npc-fantasy-half-elf-rogue-02"),
  ];
  const cues = ["adult", "female", "half-elf", "rogue"];

  test("different character titles select different tied portraits with identical cues", () => {
    const titles = [
      "Tavi Orsani",
      "Lyra Vance",
      "Kaelen Dusk",
      "Mira Thorne",
      "Sera Flint",
      "Nyx Vane",
      "Vespera Vale",
      "Rowan Pike",
    ];
    const picks = new Set(
      titles.map(
        (title) =>
          selectIllustration(
            roguePool,
            { type: "character", title, cues },
            "fantasy",
          )?.id,
      ),
    );
    expect(picks.size).toBeGreaterThan(1);
    for (const id of picks) {
      expect(roguePool.map((a) => a.id)).toContain(id);
    }
  });

  test("same title selects the exact same portrait regardless of catalogue array order", () => {
    const first = selectIllustration(
      roguePool,
      { type: "character", title: "Tavi Orsani", cues },
      "fantasy",
    );
    const reversed = selectIllustration(
      [...roguePool].reverse(),
      { type: "character", title: "Tavi Orsani", cues },
      "fantasy",
    );
    const rotated = selectIllustration(
      [roguePool[2]!, roguePool[0]!, roguePool[3]!, roguePool[1]!],
      { type: "character", title: "Tavi Orsani", cues },
      "fantasy",
    );
    expect(first?.id).toBeDefined();
    expect(reversed?.id).toBe(first?.id);
    expect(rotated?.id).toBe(first?.id);
  });

  test("missing or blank title preserves lowest-asset.id tie-breaking and respects explicit seed", () => {
    expect(
      selectIllustration(roguePool, { type: "character", cues }, "fantasy")?.id,
    ).toBe("npc-fantasy-half-elf-rogue-01");
    expect(
      selectIllustration(
        roguePool,
        { type: "character", title: "   ", cues },
        "fantasy",
      )?.id,
    ).toBe("npc-fantasy-half-elf-rogue-01");

    const seededPool = ["seed-a", "seed-b", "seed-c", "seed-d", "seed-e"].map(
      (seed) =>
        selectIllustration(
          roguePool,
          { type: "character", title: "", seed, cues },
          "fantasy",
        )?.id,
    );
    expect(new Set(seededPool).size).toBeGreaterThan(1);
    expect(
      selectIllustration(
        roguePool,
        {
          type: "character",
          title: "Tavi Orsani",
          seed: "seed-override",
          cues,
        },
        "fantasy",
      )?.id,
    ).toBe(
      selectIllustration(
        [...roguePool].reverse(),
        { type: "character", title: "", seed: "seed-override", cues },
        "fantasy",
      )?.id,
    );
  });
});

describe("selectIllustration adventure covers (#6072)", () => {
  // The result card passes generator slugs (`adventure-generator`) with the
  // output's visual cues as labels; `-generator` is stripped before matching.
  const cover = (type: string, labels: string[]) =>
    selectIllustration(
      seedArtwork,
      { type, title: "The Tithe of Lantern Ford", labels },
      "fantasy",
    );

  test.each([
    "adventure",
    "adventure-generator",
    "adventure-idea",
    "adventure-idea-generator",
    "one-shot-adventure",
    "one-shot-adventure-generator",
  ])("matches a location asset for %s from its cover cues", (type) => {
    const pick = cover(type, ["fog-bound harbour quays", "grey drizzle"]);
    expect(pick?.type).toBe("location");
    expect(pick?.primaryCues).toContain("harbour");
  });

  test.each([
    "adventure-generator",
    "adventure-idea-generator",
    "one-shot-adventure",
    "one-shot-adventure-generator",
  ])("returns no asset for %s without usable cues", (type) => {
    expect(cover(type, [])).toBeNull();
    expect(cover(type, ["looming dread", "whispered bargains"])).toBeNull();
  });
});

describe("selectFallbackCover (#6092)", () => {
  test("picks a wide atmosphere image for the theme's genre", () => {
    const cover = selectFallbackCover(
      seedArtwork,
      "fantasy",
      "The Bell Beneath the Crown",
    );
    expect(cover?.type).toBe("atmosphere");
    expect(cover?.genres).toContain("fantasy");
    expect(cover!.variants.display.width).toBeGreaterThan(
      cover!.variants.display.height,
    );
  });

  test("is stable for a title and independent of catalogue order", () => {
    const a = selectFallbackCover(seedArtwork, "fantasy", "Saltspire");
    const b = selectFallbackCover(
      [...seedArtwork].reverse(),
      "fantasy",
      "Saltspire",
    );
    expect(a?.id).toBe(b?.id);
  });

  test("uses a checked stand-in when a genre has no atmosphere art", () => {
    const titles = ["The Flood Has a Price", "Saltspire", "Last Light", "x"];
    for (const title of titles) {
      const cover = selectFallbackCover(
        seedArtwork,
        "Cyberpunk / Corporate",
        title,
      );
      expect(COVER_STAND_INS.cyberpunk).toContain(cover!.id);
    }
  });

  test("prefers the genre's own art over a stand-in once it exists", () => {
    const own = {
      ...seedArtwork.find((asset) => asset.id === "atmo-neutral-rain-01")!,
      id: "atmo-cyberpunk-rain-01",
      genres: ["cyberpunk"],
    } as ArtworkAsset;
    expect(
      selectFallbackCover([...seedArtwork, own], "cyberpunk", "x")?.id,
    ).toBe(own.id);
  });

  test("falls back to neutral when the stand-ins are missing", () => {
    const without = seedArtwork.filter(
      (asset) => !COVER_STAND_INS.cyberpunk!.includes(asset.id),
    );
    expect(selectFallbackCover(without, "cyberpunk", "x")?.genres).toContain(
      "neutral",
    );
  });

  test("every stand-in is a wide non-NPC image, and only Western lacks one", () => {
    for (const id of Object.values(COVER_STAND_INS).flat()) {
      const asset = seedArtwork.find((candidate) => candidate.id === id);
      expect(asset && asset.type !== "npc").toBe(true);
      const { width, height } = asset!.variants.display;
      expect(width).toBeGreaterThan(height);
    }
    expect(AWAITING_ART_GENRES.filter((g) => !COVER_STAND_INS[g])).toEqual([
      "western",
    ]);
  });

  test("falls back to neutral when the genre has no atmosphere, and to null when none exist", () => {
    const noFantasy = seedArtwork.filter(
      (asset) =>
        !(asset.type === "atmosphere" && asset.genres.includes("fantasy")),
    );
    expect(selectFallbackCover(noFantasy, "fantasy", "x")?.genres).toContain(
      "neutral",
    );
    expect(
      selectFallbackCover(
        seedArtwork.filter((asset) => asset.type !== "atmosphere"),
        "fantasy",
        "x",
      ),
    ).toBeNull();
  });
});
