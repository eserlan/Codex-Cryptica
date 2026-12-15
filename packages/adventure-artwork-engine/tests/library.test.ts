import { describe, test, expect } from "vitest";
import type { ArtworkAsset } from "../src/catalogue";
import { seedArtwork } from "../src/catalogue/seed";
import { selectIllustration } from "../src/library";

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
