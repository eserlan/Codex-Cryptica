import { describe, expect, it } from "bun:test";
import {
  harvestSnapshot,
  toPublicLegacyDemand,
} from "./harvest-adventure-cues";

describe("harvestSnapshot", () => {
  it("extracts privacy-safe location and NPC cue tuples without names", () => {
    const items = harvestSnapshot({
      state: {
        places: [
          {
            id: "p1",
            name: "Twelve-Reed Court",
            cues: ["salt garden", "coast", "exterior", "ominous", "day"],
          },
        ],
        visibleState: {
          activeCharacters: [
            {
              id: "c1",
              text: "Ivenna Surr, a woman and meticulous keeper of tide ledgers.",
              cues: ["human", "scholar", "ledger-keeper", "tide ledgers"],
            },
          ],
        },
      },
    });

    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      type: "location",
      genre: "fantasy",
      knownCues: ["coast", "day", "exterior", "ominous"],
      unmappedCues: ["salt garden"],
    });
    expect(items[1]).toMatchObject({
      type: "atmosphere",
      genre: "fantasy",
      knownCues: ["day", "ominous"],
    });
    expect(items[2]).toMatchObject({
      type: "npc",
      genre: "fantasy",
      knownCues: ["human", "scholar"],
      unmappedCues: ["ledger-keeper"],
      demographicCues: ["female"],
    });
    expect(JSON.stringify(items)).not.toContain("Ivenna");
    expect(JSON.stringify(items)).not.toContain("Twelve-Reed");
  });

  it("classifies monster/creature entries separately from NPCs", () => {
    const items = harvestSnapshot({
      state: {
        places: [],
        visibleState: {
          activeCharacters: [
            {
              id: "m1",
              text: "Salt Stalker",
              cues: ["monster", "salt-stalker"],
            },
          ],
        },
      },
    });
    expect(items).toEqual([
      {
        type: "monster",
        genre: "fantasy",
        knownCues: ["creature"],
        unmappedCues: [],
        demographicCues: [],
        matchedAssetId: null,
      },
    ]);
  });

  it("extracts scene cues from the active visible situation and place", () => {
    const items = harvestSnapshot({
      state: {
        currentPlaceId: "p1",
        places: [
          { id: "p1", name: "Flooded Crypt", cues: ["ruins", "ominous"] },
        ],
        visibleState: {
          situation: {
            id: "s1",
            text: "The party explores the crypt at night.",
            cues: ["ominous", "night"],
          },
          activeCharacters: [],
        },
      },
    });

    expect(items.find((item) => item.type === "scene")).toMatchObject({
      type: "scene",
      knownCues: expect.arrayContaining(["ruins", "ominous", "night"]),
      matchedAssetId: "scene-fantasy-delve-01",
    });
    expect(JSON.stringify(items)).not.toContain("Flooded Crypt");
    expect(JSON.stringify(items)).not.toContain("party explores");
  });

  it("filters place and character names repeated in structured cues", () => {
    const items = harvestSnapshot({
      state: {
        places: [
          { id: "p1", name: "Kettleford", cues: ["Kettleford", "salt garden"] },
        ],
        visibleState: {
          activeCharacters: [
            {
              id: "c1",
              text: "Mira Vale, a keeper of the old road.",
              cues: ["Mira Vale", "old road"],
            },
          ],
        },
      },
    });

    expect(items[0]?.unmappedCues).toEqual(["salt garden"]);
    // A name and a referenced road are not evidence of a missing portrait.
    expect(items.find((item) => item.type === "npc")).toBeUndefined();
    expect(JSON.stringify(items)).not.toContain("kettleford");
    expect(JSON.stringify(items)).not.toContain("mira vale");
  });

  it("skips empty places and characters cleanly", () => {
    expect(
      harvestSnapshot({
        state: {
          places: [{ id: "p2", name: "Xyzzy", cues: [] }],
          visibleState: { activeCharacters: [] },
        },
      }),
    ).toEqual([]);
  });
});

it("keeps unreviewed historical cue text local and does not promote backfills to live versioned demand", () => {
  const item = {
    type: "npc" as const,
    genre: "fantasy" as const,
    knownCues: ["smith", "private-name"],
    unmappedCues: ["private surname"],
    demographicCues: ["adult"],
    matchedAssetId: null,
  };
  expect(toPublicLegacyDemand(item)).toEqual({
    ...item,
    knownCues: ["smith"],
    unmappedCues: [],
  });
  expect(
    toPublicLegacyDemand({
      ...item,
      knownCues: ["private-name"],
      demographicCues: [],
    }),
  ).toBeNull();
  expect(
    toPublicLegacyDemand({ ...item, matchedAssetId: "private-record" }),
  ).toBeNull();
});

it("replays typed weather, role and ancestry with shared matcher rules", () => {
  const items = harvestSnapshot({
    state: {
      places: [{ id: "p", name: "Misty forests", cues: ["dawn"] }],
      visibleState: {
        activeCharacters: [
          { id: "n", text: "Orc-wizard", cues: ["orc", "wizard"] },
        ],
      },
    },
  });
  expect(items.find((item) => item.type === "location")).toMatchObject({
    matchedAssetId: "loc-fantasy-forest-02",
    knownCues: ["dawn", "fog", "forest"],
  });
  expect(items.find((item) => item.type === "atmosphere")).toMatchObject({
    matchedAssetId: "atmo-neutral-fog-01",
  });
  expect(items.find((item) => item.type === "npc")).toMatchObject({
    matchedAssetId: null,
    knownCues: ["orc", "wizard"],
  });
});

it("uses current visible context instead of obsolete legacy weather", () => {
  const items = harvestSnapshot({
    state: {
      currentPlaceId: "p",
      places: [
        { id: "p", name: "Greenwood", cues: ["forest", "fog", "night"] },
      ],
      visibleState: {
        location: { id: "l", text: "Greenwood", cues: ["day", "hopeful"] },
      },
    },
  });
  expect(items.find((item) => item.type === "atmosphere")?.knownCues).toEqual([
    "day",
    "hopeful",
  ]);
  expect(items.find((item) => item.type === "location")?.knownCues).toEqual([
    "day",
    "forest",
    "hopeful",
  ]);
});

it("replays distinct visible creature identities and drops remote, absent and hidden facts", () => {
  const items = harvestSnapshot({
    state: {
      currentPlaceId: "p",
      places: [
        { id: "p", name: "Here" },
        { id: "q", name: "Away" },
      ],
      visibleState: {
        activeCharacters: [
          { id: "1", sourceRecordId: "r", text: "A wolf", cues: ["wolf"] },
          {
            id: "2",
            sourceRecordId: "r",
            text: "A wolf watches",
            cues: ["beast"],
          },
          { id: "3", text: "No dragon is here", cues: ["dragon"] },
          { id: "4", placeId: "q", text: "A spider", cues: ["spider"] },
        ],
      },
    },
  });
  const creatures = items.filter((item) => item.type === "monster");
  expect(creatures).toHaveLength(1);
  expect(creatures[0]?.knownCues).toEqual(["beast", "wolf"]);
  expect(toPublicLegacyDemand(creatures[0]!)).toMatchObject({
    type: "monster",
    knownCues: ["beast", "wolf"],
    unmappedCues: [],
  });
});
