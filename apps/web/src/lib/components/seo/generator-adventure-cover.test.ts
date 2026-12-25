import { describe, expect, it } from "vitest";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import {
  adventureUserText,
  projectAdventureCoverSubjects,
} from "./generator-adventure-cover";
import { captureGenerator } from "./generator-artwork-subjects";

function stagedOutput(overrides: Partial<GeneratorOutput> = {}) {
  return {
    title: "The Drowned Lantern",
    summary: "Smugglers hide a stolen relic beneath the harbour.",
    content:
      "## Overview\nCaptain Orsa Pell runs the quays at Saltmere Docks.\n## Climax\nThe tide turns.",
    lore: "Only Pell knows the truth.",
    labels: ["adventure"],
    status: "draft",
    coverLocation: "Saltmere Docks",
    visualCues: ["fog-bound harbour quays", "moonlit ruined temple", "dusk"],
    adventureScenario: {
      locations: [{ name: "Saltmere Docks" }, { name: "Lantern Temple" }],
      npcs: [{ name: "Orsa Pell" }, { name: "Brother Ash" }],
    },
    ...overrides,
  } as unknown as GeneratorOutput;
}

const forms = (adventure: Record<string, unknown> = {}) =>
  ({ adventure: { genre: "Fantasy", seed: "", ...adventure } }) as never;

describe("adventure cover image signal (#6072)", () => {
  it.each(["adventure-generator", "adventure-idea-generator"] as const)(
    "%s projects exactly one location subject with genre and cover cues",
    (slug) => {
      const batch = captureGenerator(slug, forms(), "fantasy")!(
        stagedOutput(),
      )!;
      expect(batch.genre).toBe("Fantasy");
      expect(batch.subjects).toEqual([
        {
          type: "location",
          // "temple" is a generic place cue so "moonlit-ruined-temple" survives even though "Lantern Temple" is a location name.
          cues: ["fog-bound-harbour-quays", "moonlit-ruined-temple", "dusk"],
          demographicCues: [],
        },
      ]);
    },
  );

  it("sends whole cover phrases, including words the library does not know yet", () => {
    const [subject] = projectAdventureCoverSubjects(
      stagedOutput({
        visualCues: [
          "fog-bound harbour quays",
          "crumbling stone lighthouse",
          "barnacled-hull-graveyard",
        ],
      }),
      [],
    );
    expect(subject?.cues).toEqual([
      "fog-bound-harbour-quays",
      "crumbling-stone-lighthouse",
      "barnacled-hull-graveyard",
    ]);
  });

  // Counterexample table: each row is a name that must never leave the page.
  it.each([
    [
      "title word",
      {
        title: "Vance of Ghosts",
        visualCues: ["vance-harbour", "stone-pier"],
      },
      "vance",
    ],
    [
      "cover location word",
      {
        coverLocation: "Saltmere Quays",
        visualCues: ["quays-pier", "stone-pier"],
      },
      "quays",
    ],
    [
      "location name",
      {
        adventureScenario: {
          locations: [{ name: "Dusk Hollow" }],
          npcs: [],
        },
        visualCues: ["hollow-pier", "stone-pier"],
      },
      "hollow",
    ],
    [
      "NPC name",
      {
        visualCues: ["Ash's harbour", "ash-grey stone"],
        adventureScenario: { locations: [], npcs: [{ name: "Brother Ash" }] },
      },
      "ash",
    ],
    [
      "capitalised prose name",
      {
        visualCues: ["Pell's watchtower", "Pell harbour"],
        content: "Captain Pell watches the harbour.",
      },
      "pell",
    ],
  ] as const)("scrubs a %s from the cues", (_label, overrides, blocked) => {
    const subjects = projectAdventureCoverSubjects(
      stagedOutput(overrides as Partial<GeneratorOutput>),
      [],
    );
    const cues = subjects.flatMap((s) => s.cues);
    expect(cues).not.toContain(blocked);
    expect(cues.some((cue) => cue.includes(blocked))).toBe(false);
  });

  it("drops a whole phrase that contains a name, such as Pell's harbour", () => {
    const [subject] = projectAdventureCoverSubjects(
      stagedOutput({
        visualCues: [
          "Pell's harbour",
          "Saltmere docks",
          "crumbling stone lighthouse",
        ],
      }),
      [],
    );
    expect(subject?.cues).toEqual(["crumbling-stone-lighthouse"]);
    const text = JSON.stringify(subject);
    for (const name of ["pell", "saltmere", "drowned", "lantern", "orsa"]) {
      expect(text.toLowerCase()).not.toContain(name);
    }
  });

  it("keeps clean lowercase seed/context cues while scrubbing capitalised proper names, line-initial names, and PII", () => {
    const batch = captureGenerator(
      "adventure-generator",
      forms({
        seed: "a smuggle heist in the harbour with Bob Vance",
        campaignContext: "Secret dusk court alice@example.com",
      }),
      "fantasy",
    )!(
      stagedOutput({
        visualCues: [
          "fog-bound harbour quays",
          "smuggle cove",
          "heist-dock",
          "crumbling stone lighthouse",
          "dusk",
          "bob-vance",
          "secret",
          "alice",
        ],
      }),
    )!;
    expect(batch.subjects[0]?.cues).toEqual([
      "fog-bound-harbour-quays",
      "smuggle-cove",
      "heist-dock",
      "crumbling-stone-lighthouse",
      "dusk",
    ]);
    const serialized = JSON.stringify(batch.subjects).toLowerCase();
    expect(serialized).not.toMatch(/bob|vance|secret|alice/);
    expect(adventureUserText({ seed: 3, campaignContext: "x" })).toEqual(["x"]);
    expect(adventureUserText(undefined)).toEqual([]);
  });

  it("yields no subject when the output has no usable cues (one-pass and local routes)", () => {
    const capture = captureGenerator(
      "adventure-generator",
      forms(),
      "fantasy",
    )!;
    for (const visualCues of [
      undefined,
      [],
      ["", "   "],
      [42, null, { cue: "harbour" }],
      "harbour",
      ["x".repeat(61) + " harbour"],
      ["Saltmere quays"],
    ]) {
      const batch = capture(
        stagedOutput({
          visualCues: visualCues as never,
          coverLocation: undefined,
        }),
      );
      expect(batch?.subjects).toEqual([]);
    }
  });

  it("reads at most five cover phrases", () => {
    const [subject] = projectAdventureCoverSubjects(
      stagedOutput({
        visualCues: ["mist", "mist", "mist", "mist", "mist", "harbour"],
      }),
      [],
    );
    expect(subject?.cues).toEqual(["fog"]);
  });

  it("yields nothing for an output without a title or content", () => {
    const capture = captureGenerator(
      "adventure-idea-generator",
      forms(),
      "fantasy",
    )!;
    expect(capture(stagedOutput({ title: "  " }))).toBeUndefined();
    expect(capture(stagedOutput({ content: "" }))).toBeUndefined();
  });

  it("captures nothing when the form has no genre", () => {
    expect(
      captureGenerator("adventure-generator", forms({ genre: 7 }), "fantasy"),
    ).toBeUndefined();
  });
});

describe("grouped adventure place cues (#6215)", () => {
  it("forwards primary (<=2), setting, mood, and time cues (<=4) while ignoring demographics/features", () => {
    const [subject] = projectAdventureCoverSubjects(
      stagedOutput({
        visualCueGroups: {
          primary: ["lighthouse", "stone-pier", "watchtower"],
          demographics: ["female"],
          features: ["cracked-stone"],
          setting: ["cliffside", "sea-cave", "reef", "tidepool", "jetty"],
          mood: ["eerie", "tense", "ominous", "bleak", "grim"],
          time: ["fog", "dusk", "rain", "overcast", "night"],
        },
        visualCues: ["lighthouse", "stone-pier"],
      }),
      [],
    );

    expect(subject).toEqual({
      type: "location",
      cues: ["lighthouse", "stone-pier"],
      demographicCues: [],
      settingCues: ["cliffside", "sea-cave", "reef", "tidepool"],
      moodCues: ["eerie", "tense", "ominous", "bleak"],
      timeCues: ["fog", "dusk", "rain", "overcast"],
    });
  });

  it.each([
    [
      "title word",
      { title: "Lighthouse of Ghosts" },
      {
        primary: ["lighthouse", "stone-pier"],
        setting: ["lighthouse-cliff", "sea-cave"],
        mood: ["eerie"],
        time: ["fog"],
      },
      "lighthouse",
    ],
    [
      "coverLocation word",
      { coverLocation: "Moonlit Quays" },
      {
        primary: ["quays-pier", "stone-pier"],
        setting: ["quays", "sea-cave"],
        mood: ["quays-gloom"],
        time: ["dusk"],
      },
      "quays",
    ],
    [
      "location cast name",
      {
        adventureScenario: {
          locations: [{ name: "Dusk Hollow" }],
          npcs: [],
        },
      },
      {
        primary: ["hollow", "stone-pier"],
        setting: ["sea-cave"],
        mood: ["hollow-gloom"],
        time: ["dusk"],
      },
      "hollow",
    ],
    [
      "NPC cast name",
      {
        adventureScenario: {
          locations: [],
          npcs: [{ name: "Brother Ash" }],
        },
      },
      {
        primary: ["ash-shrine", "stone-pier"],
        setting: ["ash-quarry", "sea-cave"],
        mood: ["ash-grey"],
        time: ["fog"],
      },
      "ash",
    ],
    [
      "capitalised prose name",
      {
        content: "Captain Pell watches the cliff.",
      },
      {
        primary: ["pell-tower", "stone-pier"],
        setting: ["pell-quay", "sea-cave"],
        mood: ["tense"],
        time: ["fog"],
      },
      "pell",
    ],
  ] as const)(
    "scrubs %s across every grouped category",
    (_label, overrides, visualCueGroups, blocked) => {
      const subjects = projectAdventureCoverSubjects(
        stagedOutput({
          ...overrides,
          visualCueGroups,
        } as Partial<GeneratorOutput>),
        [],
      );
      const serialized = JSON.stringify(subjects).toLowerCase();
      expect(serialized).not.toContain(blocked);
      expect(subjects[0]?.cues).toContain("stone-pier");
    },
  );

  it("scrubs capitalised proper names, line-initial names, and PII across grouped categories while keeping clean lowercase descriptors", () => {
    const batch = captureGenerator(
      "adventure-generator",
      forms({
        seed: "a heist at the lighthouse with Bob Vance",
        campaignContext: "fog coast secret alice@example.com",
      }),
      "fantasy",
    )!(
      stagedOutput({
        visualCueGroups: {
          primary: ["lighthouse", "stone-pier", "bob-vance"],
          setting: ["fog-cliff", "secret-cliff", "alice", "sea-cave"],
          mood: ["fog-bound", "secret-gloom", "tense"],
          time: ["fog", "dusk"],
        },
      }),
    )!;

    expect(batch.subjects).toEqual([
      {
        type: "location",
        cues: ["lighthouse", "stone-pier"],
        demographicCues: [],
        settingCues: ["fog-cliff", "secret-cliff", "sea-cave"],
        moodCues: ["fog-bound", "secret-gloom", "tense"],
        timeCues: ["fog", "dusk"],
      },
    ]);
    const serialized = JSON.stringify(batch.subjects).toLowerCase();
    expect(serialized).not.toMatch(/bob|vance|alice/);

    const lineInitialBatch = captureGenerator(
      "adventure-generator",
      forms({
        seed: "a heist with Bob Vance",
        campaignContext: "Secret fog coast",
      }),
      "fantasy",
    )!(
      stagedOutput({
        visualCueGroups: {
          primary: ["lighthouse", "stone-pier", "bob-vance"],
          setting: ["fog-cliff", "secret-cliff", "sea-cave"],
          mood: ["fog-bound", "secret-gloom", "tense"],
          time: ["fog", "dusk"],
        },
      }),
    )!;
    const lineInitialSerialized = JSON.stringify(
      lineInitialBatch.subjects,
    ).toLowerCase();
    expect(lineInitialSerialized).not.toMatch(/bob|vance|secret/);
  });

  it("deduplicates across groups before capping so duplicates/blocked names do not waste slots", () => {
    const [subject] = projectAdventureCoverSubjects(
      stagedOutput({
        visualCueGroups: {
          primary: ["saltmere-pier", "lighthouse", "stone-pier", "watchtower"],
          setting: [
            "lighthouse",
            "orsa-quay",
            "cliffside",
            "sea-cave",
            "reef",
            "tidepool",
          ],
          mood: ["cliffside", "eerie"],
          time: ["eerie", "dusk"],
        },
      }),
      [],
    );

    expect(subject).toEqual({
      type: "location",
      cues: ["lighthouse", "stone-pier"],
      demographicCues: [],
      settingCues: ["cliffside", "sea-cave", "reef", "tidepool"],
      moodCues: ["eerie"],
      timeCues: ["dusk"],
    });
  });

  it("promotes surviving settingCues or unclaimed flat visualCues when primary cues scrub to empty, and returns [] when none survive", () => {
    expect(
      projectAdventureCoverSubjects(
        stagedOutput({
          visualCueGroups: {
            primary: ["Saltmere Docks", "Orsa Pell", "Drowned Lantern"],
            setting: ["cliffside"],
            mood: ["tense"],
            time: ["dusk"],
          },
          visualCues: ["cliffside"],
        }),
        [],
      ),
    ).toEqual([
      {
        type: "location",
        cues: ["cliffside"],
        demographicCues: [],
        moodCues: ["tense"],
        timeCues: ["dusk"],
      },
    ]);

    expect(
      projectAdventureCoverSubjects(
        stagedOutput({
          visualCueGroups: {
            primary: ["Saltmere Docks", "Orsa Pell"],
            setting: ["Drowned Lantern"],
            mood: ["tense"],
            time: ["dusk"],
          },
          visualCues: ["tense", "dusk"],
        }),
        [],
      ),
    ).toEqual([]);
  });
});

describe("one-shot cover image signal (Option A)", () => {
  const oneShotForms = (oneShot: Record<string, unknown> = {}) =>
    ({ oneShot: { genre: "Fantasy", ...oneShot } }) as never;

  const oneShotOutput = (overrides: Partial<GeneratorOutput> = {}) =>
    ({
      title: "The Lantern Watch",
      summary: "Smugglers hide beneath the pier.",
      content: "## Overview\nBrother Ash waits at Dusk Hollow.",
      lore: "Only Ash knows.",
      labels: ["one-shot"],
      status: "draft",
      coverLocation: "Moonlit Quays",
      visualCueGroups: {
        primary: ["moonlit-pier", "dusk-arch", "stone-lighthouse", "sea-arch"],
        setting: ["hollow-cliff", "ash-quay", "sea-cave"],
        mood: ["tense", "grim"],
        time: ["fog", "midnight"],
      },
      visualCues: ["stone-lighthouse", "sea-arch"],
      oneShot: {
        scenes: [{ location: "Moonlit Quays" }, { location: "Dusk Hollow" }],
        npcs: [{ name: "Brother Ash", role: "acolyte" }],
      },
      ...overrides,
    }) as unknown as GeneratorOutput;

  it("scrubs oneShot.scenes[].location, oneShot.npcs[].name, title words, capitalised names, and PII while keeping clean lowercase cues", () => {
    const batch = captureGenerator(
      "one-shot-adventure-generator",
      oneShotForms({
        tone: "grim",
        premise: "smuggle cargo for Bob Vance",
        boundaries: "no midnight ritual",
        campaignContext: "Secret watchtower alice@example.com",
        partyLevel: "tier-2",
      }),
      "Fantasy",
    )!(
      oneShotOutput({
        visualCueGroups: {
          primary: [
            "quays-pier",
            "hollow-arch",
            "stone-lighthouse",
            "cargo-dock",
          ],
          setting: [
            "hollow-cliff",
            "ash-quay",
            "watchtower",
            "sea-cave",
            "bob-vance",
          ],
          mood: ["grim", "eerie", "secret"],
          time: ["midnight", "fog", "tier"],
        },
      }),
    )!;

    expect(batch.subjects[0]).toEqual({
      type: "location",
      cues: ["stone-lighthouse", "cargo-dock"],
      demographicCues: [],
      settingCues: ["watchtower", "sea-cave"],
      moodCues: ["grim", "eerie"],
      timeCues: ["midnight", "fog"],
    });
    expect(batch.subjects[1]).toMatchObject({
      type: "npc",
      cues: ["acolyte"],
      demographicCues: [],
    });
    const serialized = JSON.stringify(batch.subjects[0]).toLowerCase();
    for (const leaked of [
      "quays",
      "hollow",
      "ash",
      "lantern",
      'watch"',
      "bob",
      "vance",
      "secret",
      "alice",
      "tier",
    ]) {
      expect(serialized).not.toContain(leaked);
    }
  });

  it("promotes settingCues on one-shot cover when primary scrubs to empty, and omits location only when no physical cue survives", () => {
    const recovered = oneShotOutput({
      visualCueGroups: {
        primary: ["Moonlit Quays", "Dusk Hollow", "Brother Ash", "Lantern"],
        setting: ["sea-cave"],
        mood: ["eerie"],
        time: ["fog"],
      },
      visualCues: ["sea-cave"],
    });
    expect(projectAdventureCoverSubjects(recovered, [])).toEqual([
      {
        type: "location",
        cues: ["sea-cave"],
        demographicCues: [],
        moodCues: ["eerie"],
        timeCues: ["fog"],
      },
    ]);

    const emptyCover = oneShotOutput({
      visualCueGroups: {
        primary: ["Moonlit Quays", "Dusk Hollow", "Brother Ash", "Lantern"],
        setting: ["Dusk Hollow"],
        mood: ["eerie"],
        time: ["fog"],
      },
      visualCues: ["eerie", "fog"],
    });
    expect(projectAdventureCoverSubjects(emptyCover, [])).toEqual([]);

    const batch = captureGenerator(
      "one-shot-adventure-generator",
      oneShotForms(),
      "Fantasy",
    )!(emptyCover)!;
    expect(batch.subjects).toMatchObject([
      {
        type: "npc",
        cues: ["acolyte"],
        demographicCues: [],
      },
    ]);
  });

  it("recovers Gooseberry Moon cover cues and flat crater fallback while scrubbing cast names and O'Brien", () => {
    const gooseberryOutput = {
      title: "The Dragon Beneath the Gooseberry Moon",
      summary:
        "Orroth's Tower looms above Gooseberry Market and Gooseberry Green.",
      content:
        "## Overview\nPella Wren meets Hushwing near Merrigold Dye-Works and Captain O'Brien.",
      lore: "Only Mira Vale knows.",
      labels: ["adventure"],
      status: "draft",
      coverLocation: "Orroth's Tower",
      visualCueGroups: {
        primary: ["Orroth's Tower", "floating-tower", "ruined-tower"],
        setting: ["Gooseberry Market", "market-square", "village-green"],
        mood: ["ominous"],
        time: ["night"],
      },
      visualCues: ["floating-tower", "crater"],
      adventureScenario: {
        locations: [
          { name: "Orroth's Tower" },
          { name: "Gooseberry Market" },
          { name: "Gooseberry Green" },
          { name: "Merrigold Dye-Works" },
        ],
        npcs: [
          { name: "Hushwing" },
          { name: "Pella Wren" },
          { name: "Mira Vale" },
          { name: "Captain O'Brien" },
        ],
      },
    } as unknown as GeneratorOutput;

    const batch = captureGenerator("adventure-generator", forms(), "Fantasy")!(
      gooseberryOutput,
    )!;
    expect(batch.subjects).toEqual([
      {
        type: "location",
        cues: ["floating-tower", "ruined-tower"],
        demographicCues: [],
        settingCues: ["market-square", "village-green"],
        moodCues: ["ominous"],
        timeCues: ["night"],
      },
    ]);

    const fallbackCover = projectAdventureCoverSubjects(
      {
        ...gooseberryOutput,
        visualCueGroups: {
          primary: ["Orroth's Tower", "pella-wren", "obrien-mill"],
          setting: ["Gooseberry Market", "merrigold-dye-works"],
          mood: ["ominous"],
          time: ["night"],
        },
        visualCues: ["crater", "ominous", "orroth-tower", "mira-vale"],
      } as unknown as GeneratorOutput,
      [],
    );
    expect(fallbackCover).toEqual([
      {
        type: "location",
        cues: ["crater"],
        demographicCues: [],
        moodCues: ["ominous"],
        timeCues: ["night"],
      },
    ]);

    const serialized = JSON.stringify({ batch, fallbackCover }).toLowerCase();
    for (const leaked of [
      "orroth",
      "gooseberry",
      "merrigold",
      "hushwing",
      "pella",
      "wren",
      "mira",
      "vale",
      "obrien",
      "brien",
    ]) {
      expect(serialized).not.toContain(leaked);
    }
  });

  it("preserves crystal-bridge and floating-tower with mixed-case prose while keeping cast and prose-only names blocked", () => {
    const output = stagedOutput({
      title: "The Dragon Beneath the Gooseberry Moon",
      summary:
        "A floating tower rises above a crystal bridge near Orroth's Tower.",
      content:
        "## Overview\nFloating Tower and Crystal Bridge shine in the mist while Alaric and Pella Wren watch from afar.",
      lore: "Only Hushwing knows.",
      coverLocation: "Orroth's Tower",
      visualCueGroups: {
        primary: [
          "floating tower",
          "crystal bridge",
          "Orroth's Tower",
          "alaric-arch",
        ],
        setting: ["Pella Wren", "market-square"],
        mood: ["ominous"],
        time: ["night"],
      },
      visualCues: ["floating-tower", "crystal-bridge"],
      adventureScenario: {
        locations: [{ name: "Orroth's Tower" }],
        npcs: [{ name: "Pella Wren" }, { name: "Hushwing" }],
      },
    });

    const subjects = projectAdventureCoverSubjects(output, ["mist"]);
    expect(subjects).toEqual([
      {
        type: "location",
        cues: ["floating-tower", "crystal-bridge"],
        demographicCues: [],
        settingCues: ["market-square"],
        moodCues: ["ominous"],
        timeCues: ["night"],
      },
    ]);
    const serialized = JSON.stringify(subjects).toLowerCase();
    for (const blocked of ["orroth", "pella", "wren", "hushwing", "alaric"]) {
      expect(serialized).not.toContain(blocked);
    }
  });
});
