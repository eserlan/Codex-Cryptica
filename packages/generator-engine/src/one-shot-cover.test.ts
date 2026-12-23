import { describe, expect, it } from "vitest";
import { oneShotCoverFields, pickOneShotCoverLocation } from "./one-shot-cover";
import type { OneShotAdventure, OneShotScene } from "./one-shot-types";

const scene = (
  kind: OneShotScene["kind"],
  location: string,
): Pick<OneShotScene, "kind" | "location"> => ({ kind, location });

describe("pickOneShotCoverLocation", () => {
  const scenes = [
    scene("opening", "Lantern Quay"),
    scene("middle", "Ferry Causeway"),
    scene("climax", "Weir Mill"),
  ];

  it.each<
    [
      string,
      Pick<OneShotScene, "kind" | "location">[],
      unknown,
      string | undefined,
    ]
  >([
    ["exact requested scene location", scenes, "Lantern Quay", "Lantern Quay"],
    [
      "case-, punctuation-, and leading-'the'-insensitive match",
      scenes,
      "the weir mill!",
      "Weir Mill",
    ],
    [
      "exact match ahead of an earlier containing location",
      [scene("opening", "Old Weir Mill"), scene("middle", "Weir Mill")],
      "Weir Mill",
      "Weir Mill",
    ],
    [
      "climax location when requested name is missing",
      scenes,
      undefined,
      "Weir Mill",
    ],
    [
      "climax location when requested name does not match any scene",
      scenes,
      "Sunken Bell Tower",
      "Weir Mill",
    ],
    [
      "climax location when requested name is non-string or blank",
      scenes,
      "   ",
      "Weir Mill",
    ],
    [
      "opening location when there is no climax scene",
      [scene("middle", "Ferry Causeway"), scene("opening", "Lantern Quay")],
      undefined,
      "Lantern Quay",
    ],
    [
      "opening location when climax location is blank",
      [scene("opening", "Lantern Quay"), scene("climax", "  ")],
      undefined,
      "Lantern Quay",
    ],
    [
      "first non-empty location when neither climax nor opening exists",
      [
        scene("middle", ""),
        scene("middle", "Ferry Causeway"),
        scene("middle", "Old Quay"),
      ],
      undefined,
      "Ferry Causeway",
    ],
    ["undefined when scenes are empty", [], "Weir Mill", undefined],
    [
      "undefined when all scene locations are blank",
      [scene("opening", ""), scene("climax", "   ")],
      "Weir Mill",
      undefined,
    ],
  ])("returns %s", (_label, inputScenes, requestedName, expected) => {
    expect(pickOneShotCoverLocation(inputScenes, requestedName)).toBe(expected);
  });
});

describe("oneShotCoverFields", () => {
  const adventure: Pick<OneShotAdventure, "title" | "scenes" | "npcs"> = {
    title: "The Drowned Choir",
    scenes: [
      { ...scene("opening", "Lantern Quay") } as OneShotScene,
      { ...scene("middle", "Ferry Causeway") } as OneShotScene,
      { ...scene("climax", "Weir Mill") } as OneShotScene,
    ],
    npcs: [
      { name: "Oren Pell" },
      { name: "Maren Vance" },
      { name: "O'Brien" },
    ] as OneShotAdventure["npcs"],
  };

  it("extracts grouped cover cues, caps primary <= 2 and others <= 4, ignores demographics/features, and deduplicates", () => {
    expect(
      oneShotCoverFields(
        {
          coverLocation: "Lantern Quay",
          coverVisualCues: {
            primary: ["harbour", "stone-bridge", "lighthouse"],
            demographics: ["female"],
            features: ["scarred"],
            setting: [
              "fog",
              "wooden-dock",
              "stone-quay",
              "culvert",
              "canal",
              "millpond",
            ],
            mood: ["tense", "harbour", "eerie"],
            time: ["fog", "dusk", "rain"],
          },
        },
        adventure,
      ),
    ).toEqual({
      coverLocation: "Lantern Quay",
      visualCueGroups: {
        primary: ["harbour", "stone-bridge"],
        setting: ["fog", "wooden-dock", "stone-quay", "culvert"],
        mood: ["tense", "eerie"],
        time: ["dusk", "rain"],
      },
      visualCues: [
        "harbour",
        "stone-bridge",
        "fog",
        "wooden-dock",
        "stone-quay",
        "culvert",
        "tense",
        "eerie",
        "dusk",
        "rain",
      ],
    });
  });

  it("supports legacy flat coverVisualCues arrays without emitting visualCueGroups", () => {
    expect(
      oneShotCoverFields(
        {
          coverVisualCues: [
            "  churning millrace ",
            "churning millrace",
            "moss-dark timbers",
          ],
        },
        adventure,
      ),
    ).toEqual({
      coverLocation: "Weir Mill",
      visualCues: ["churning millrace", "moss-dark timbers"],
    });
  });

  it("blocks all scene locations, NPC names, and the adventure title", () => {
    expect(
      oneShotCoverFields(
        {
          coverLocation: "Weir Mill",
          coverVisualCues: {
            primary: [
              "weir-mill",
              "lantern-quay",
              "ferry-causeway",
              "watermill",
            ],
            setting: [
              "oren-pell",
              "maren-vance",
              "obrien",
              "o-brien",
              "drowned-choir",
              "riverbank",
            ],
          },
        },
        adventure,
      ),
    ).toEqual({
      coverLocation: "Weir Mill",
      visualCueGroups: {
        primary: ["watermill"],
        setting: ["riverbank"],
      },
      visualCues: ["watermill", "riverbank"],
    });
  });

  it("omits visualCues and visualCueGroups when cues are missing, non-strings, invalid, or all blocked", () => {
    for (const coverVisualCues of [
      undefined,
      null,
      "harbour, fog",
      [null, 42, "", "   "],
      {
        primary: ["weir-mill", "invalid:cue", "more than two words here"],
        demographics: ["adult"],
      },
    ]) {
      expect(oneShotCoverFields({ coverVisualCues }, adventure)).toEqual({
        coverLocation: "Weir Mill",
      });
    }
  });

  it("returns an empty object when no scene has a location", () => {
    expect(
      oneShotCoverFields(
        {
          coverLocation: "Weir Mill",
          coverVisualCues: { primary: ["watermill"] },
        },
        { title: "The Drowned Choir", scenes: [], npcs: [] },
      ),
    ).toEqual({});
  });
});
