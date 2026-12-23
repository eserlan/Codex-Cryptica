import { describe, expect, it } from "vitest";
import {
  adventureCoverFields,
  coverCueGroups,
  coverCues,
  pickCoverLocation,
} from "./adventure-cover";

type Json = Record<string, unknown>;

const place = (name: string, extra: Json = {}): Json => ({ name, ...extra });
const climax = (...locations: string[]): Json => ({
  climaxSetPieces: locations.map((location) => ({ title: "Crux", location })),
});

describe("pickCoverLocation", () => {
  const cast = {
    keyLocations: [
      place("Ferry Causeway"),
      place("Lantern Toll-House", { isEntry: true }),
      place("Weir Mill"),
    ],
  };

  it.each<[string, Json, Json, string | undefined]>([
    [
      "the first matching climax location",
      cast,
      climax("Weir Mill"),
      "Weir Mill",
    ],
    [
      "the exact location ahead of an earlier one that contains its name",
      { keyLocations: [place("Old Weir Mill"), place("Weir Mill")] },
      climax("Weir Mill"),
      "Weir Mill",
    ],
    [
      "a climax location written slightly differently",
      cast,
      climax("the weir mill"),
      "Weir Mill",
    ],
    [
      "the first climax that matches when an earlier one does not",
      cast,
      climax("Sunken Bell Tower", "Ferry Causeway"),
      "Ferry Causeway",
    ],
    [
      "the entry location when the climax names a missing location",
      cast,
      climax("Sunken Bell Tower"),
      "Lantern Toll-House",
    ],
    [
      "the entry location when there is no climax",
      cast,
      {},
      "Lantern Toll-House",
    ],
    [
      "the first location when none is the entry",
      { keyLocations: [place("Ferry Causeway"), place("Weir Mill")] },
      climax(""),
      "Ferry Causeway",
    ],
    [
      "only a strict boolean isEntry",
      {
        keyLocations: [
          place("Ferry Causeway"),
          place("Weir Mill", { isEntry: "true" }),
        ],
      },
      {},
      "Ferry Causeway",
    ],
    [
      "nothing for unnamed locations",
      { keyLocations: [place(""), { isEntry: true }] },
      {},
      undefined,
    ],
    ["nothing when there are no locations", {}, climax("Weir Mill"), undefined],
  ])("returns %s", (_label, c, consequences, expected) => {
    expect(pickCoverLocation(c, consequences)?.name).toBe(expected);
  });
});

describe("coverCues", () => {
  const blocked = ["Weir Mill", "Oren Pell", "The Ferry Folk"];
  const cues = (visualCues: unknown, names = blocked) =>
    coverCues({ name: "Weir Mill", visualCues }, names);

  it.each<[string, unknown, string[]]>([
    [
      "trims and keeps clean cues",
      ["  churning millrace ", "moss-dark \t timbers"],
      ["churning millrace", "moss-dark timbers"],
    ],
    [
      "drops duplicates, ignoring case",
      ["Lamplit fog", "lamplit fog", "LAMPLIT FOG "],
      ["Lamplit fog"],
    ],
    [
      "keeps at most 5 cues",
      ["a1", "b2", "c3", "d4", "e5", "f6", "g7"],
      ["a1", "b2", "c3", "d4", "e5"],
    ],
    [
      "drops cues over 60 characters and keeps one of exactly 60",
      ["x".repeat(61), "y".repeat(60)],
      ["y".repeat(60)],
    ],
    [
      "drops cues containing an established name",
      [
        "weir mill waterwheel",
        "Oren Pell's watchtower",
        "ferry folk lanterns",
        "rotting sluice gates",
      ],
      ["rotting sluice gates"],
    ],
    [
      "keeps cues that only share a word with a name",
      ["abandoned mill", "ferry ropes"],
      ["abandoned mill", "ferry ropes"],
    ],
    [
      "drops non-strings and empty strings",
      [null, 42, { cue: "fog" }, ["rain"], "", "   ", "sleet"],
      ["sleet"],
    ],
    ["returns nothing for an empty list", [], []],
    ["returns nothing when cues are not a list", "fog, rain", []],
  ])("%s", (_label, input, expected) => {
    expect(cues(input)).toEqual(expected);
  });

  it("returns nothing without a location", () => {
    expect(coverCues(undefined, blocked)).toEqual([]);
  });
});

describe("coverCueGroups", () => {
  const blocked = ["Weir Mill", "Oren Pell", "The Ferry Folk"];
  const groups = (visualCues: unknown, names = blocked) =>
    coverCueGroups({ name: "Weir Mill", visualCues }, names);

  it("sorts primary/setting/mood/time and ignores demographics/features", () => {
    expect(
      groups({
        primary: ["mill", "waterwheel"],
        demographics: ["female"],
        features: ["mossy"],
        setting: ["riverbank", "wooden-bridge"],
        mood: ["tense", "eerie"],
        time: ["fog", "dusk"],
      }),
    ).toEqual({
      primary: ["mill", "waterwheel"],
      setting: ["riverbank", "wooden-bridge"],
      mood: ["tense", "eerie"],
      time: ["fog", "dusk"],
    });
  });

  it("drops 3+ word one-off phrases, >24 char strings, digits, apostrophes, and invalid tokens", () => {
    expect(
      groups({
        primary: [
          "black fire staining low clouds",
          "Oren's mill",
          "sector-7",
          "a".repeat(25),
          "stone tower",
        ],
        setting: ["too many words here", "cliffside"],
        mood: ["123", "ominous"],
        time: ["at the stroke of midnight", "night"],
      }),
    ).toEqual({
      primary: ["stone-tower"],
      setting: ["cliffside"],
      mood: ["ominous"],
      time: ["night"],
    });
  });

  it("filters blocked names (including hyphenated cues matching spaced names) before capping", () => {
    expect(
      groups({
        primary: [
          "weir-mill",
          "oren-pell",
          "stone-bridge",
          "watchtower",
          "keep",
        ],
        setting: [
          "ferry-folk",
          "riverbank",
          "culvert",
          "sluice-gate",
          "canal",
          "dock",
        ],
      }),
    ).toEqual({
      primary: ["stone-bridge", "watchtower"],
      setting: ["riverbank", "culvert", "sluice-gate", "canal"],
    });
  });

  it("blocks apostrophe-bearing names across punctuation variants", () => {
    expect(
      coverCueGroups(
        {
          name: "Weir Mill",
          visualCues: {
            primary: ["obrien", "o-brien", "obrien-mill", "watermill"],
          },
        },
        ["O'Brien"],
      ),
    ).toEqual({
      primary: ["watermill"],
    });
    expect(
      coverCues(
        {
          name: "Weir Mill",
          visualCues: [
            "obrien",
            "o-brien",
            "Obrien's watchtower",
            "rotting sluice",
          ],
        },
        ["O'Brien"],
      ),
    ).toEqual(["rotting sluice"]);
  });

  it("deduplicates across groups in priority order (primary -> setting -> mood -> time)", () => {
    expect(
      groups({
        primary: ["lighthouse", "fog"],
        setting: ["fog", "cliffside", "sea"],
        mood: ["fog", "cliffside", "ominous"],
        time: ["fog", "ominous", "dusk"],
      }),
    ).toEqual({
      primary: ["lighthouse", "fog"],
      setting: ["cliffside", "sea"],
      mood: ["ominous"],
      time: ["dusk"],
    });
  });

  it("omits empty categories and returns undefined when nothing survives or input is flat", () => {
    expect(
      groups({
        primary: ["weir-mill"],
        setting: ["oren-pell"],
        features: ["scarred"],
      }),
    ).toBeUndefined();
    expect(groups(["mill", "fog"])).toBeUndefined();
    expect(coverCueGroups(undefined, blocked)).toBeUndefined();
  });
});

describe("adventureCoverFields", () => {
  const cast = {
    keyLocations: [
      place("Lantern Toll-House", {
        isEntry: true,
        visualCues: ["lamplit toll gate"],
      }),
      place("Weir Mill", {
        visualCues: ["churning millrace", "Lantern Toll-House beyond"],
      }),
    ],
    npcs: [{ name: "Oren Pell" }],
  };

  it("names the cover location and carries its cleaned cues", () => {
    expect(adventureCoverFields(cast, climax("Weir Mill"))).toEqual({
      coverLocation: "Weir Mill",
      visualCues: ["churning millrace"],
    });
  });

  it("blocks extra established names, such as assets", () => {
    expect(
      adventureCoverFields(cast, climax("Weir Mill"), ["churning millrace"]),
    ).toEqual({ coverLocation: "Weir Mill" });
  });

  it("omits visualCues when none survive", () => {
    expect(
      adventureCoverFields(
        {
          keyLocations: [place("Weir Mill", { visualCues: ["Oren Pell"] })],
          npcs: cast.npcs,
        },
        {},
      ),
    ).toEqual({ coverLocation: "Weir Mill" });
  });

  it("returns nothing without locations", () => {
    expect(adventureCoverFields({}, climax("Weir Mill"))).toEqual({});
  });

  it("emits visualCueGroups and flattened visualCues for grouped location cues", () => {
    const groupedCast = {
      keyLocations: [
        place("Weir Mill", {
          visualCues: {
            primary: ["weir-mill", "watermill", "stone-bridge", "keep"],
            demographics: ["adult"],
            features: ["mossy"],
            setting: [
              "oren-pell",
              "riverbank",
              "sluice-gate",
              "wooden-dock",
              "canal",
              "millpond",
            ],
            mood: ["tense", "weir-mill"],
            time: ["fog", "dusk", "tense"],
          },
        }),
      ],
      npcs: [{ name: "Oren Pell" }],
    };

    expect(adventureCoverFields(groupedCast, climax("Weir Mill"))).toEqual({
      coverLocation: "Weir Mill",
      visualCueGroups: {
        primary: ["watermill", "stone-bridge"],
        setting: ["riverbank", "sluice-gate", "wooden-dock", "canal"],
        mood: ["tense"],
        time: ["fog", "dusk"],
      },
      visualCues: [
        "watermill",
        "stone-bridge",
        "riverbank",
        "sluice-gate",
        "wooden-dock",
        "canal",
        "tense",
        "fog",
        "dusk",
      ],
    });
  });

  it("omits both visualCueGroups and visualCues when grouped cues are all blocked or empty", () => {
    expect(
      adventureCoverFields(
        {
          keyLocations: [
            place("Weir Mill", {
              visualCues: {
                primary: ["weir-mill"],
                setting: ["oren-pell"],
                features: ["mossy"],
              },
            }),
          ],
          npcs: [{ name: "Oren Pell" }],
        },
        climax("Weir Mill"),
      ),
    ).toEqual({ coverLocation: "Weir Mill" });
  });
});
