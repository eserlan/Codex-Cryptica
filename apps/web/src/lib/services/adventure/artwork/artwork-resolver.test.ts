import { THEMES } from "schema";
import { describe, expect, it } from "vitest";
import {
  describeVisiblePlace,
  describeVisiblePerson,
  artworkGenreForTheme,
} from "./artwork-resolver";
describe("visible artwork subject", () => {
  it("derives bounded catalogue cues from a visible place", () => {
    expect(
      describeVisiblePlace(
        { id: "p1", name: "Forest road", sourceRecordId: "r1" },
        "fantasy",
      ),
    ).toEqual({
      subject: { kind: "entity", id: "r1" },
      type: "location",
      genre: "fantasy",
      primaryCues: ["forest", "road"],
    });
  });
  it("reads explicit place.cues even when the place name has no catalogue cue words", () => {
    expect(
      describeVisiblePlace(
        { id: "p2", name: "Oslo", cues: ["city", "harbour"] },
        "fantasy",
      ),
    ).toEqual({
      subject: { kind: "place", id: "p2" },
      type: "location",
      genre: "fantasy",
      primaryCues: ["harbour"],
      settingCues: ["city"],
    });
  });
  it("does not invent a subject or use unknown theme defaults", () => {
    expect(describeVisiblePlace(undefined, "fantasy")).toBeNull();
    expect(artworkGenreForTheme("workspace")).toBe("neutral");
    expect(artworkGenreForTheme("unknown")).toBe("unknown");
    expect(artworkGenreForTheme(undefined)).toBe("unknown");
    expect(artworkGenreForTheme("pirate_dark")).toBe("pirate");
    expect(artworkGenreForTheme("cyberpunk")).toBe("cyberpunk");
    expect(artworkGenreForTheme("modern")).toBe("contemporary");
    expect(artworkGenreForTheme("cosmic_horror")).toBe("horror");
    expect(artworkGenreForTheme("starwars")).toBe("science-fiction");
    expect(artworkGenreForTheme("scifi_light")).toBe("science-fiction");
  });

  it("gives every world theme a genre, including light and dark variants", () => {
    for (const id of Object.keys(THEMES)) {
      const genre = artworkGenreForTheme(id);
      expect(genre, id).not.toBe("unsupported");
      expect(genre, id).not.toBe("unknown");
    }
    expect(artworkGenreForTheme("steampunk_dark")).toBe("steampunk");
    expect(artworkGenreForTheme("lancer_light")).toBe("mecha");
  });

  it("extracts normalized NPC cues from visible person, aliases, entity metadata, and facts", () => {
    expect(
      describeVisiblePerson(
        {
          id: "npc-1",
          name: "Lyra",
          aliases: ["Elf Traveller"],
          sourceRecordId: "ent-1",
        },
        "fantasy",
        {
          entity: {
            id: "ent-1",
            type: "character",
            kind: "ranger",
            labels: ["woodland", "scout"],
            aliases: ["Grey Wizard"],
          },
          facts: ["Lyra is a dwarf-friend and seasoned guard."],
        },
      ),
    ).toEqual({
      subject: { kind: "entity", id: "ent-1" },
      type: "npc",
      genre: "fantasy",
      primaryCues: ["ranger", "elf", "traveller"],
      settingCues: ["woodland"],
    });
  });

  it("normalizes role synonyms and partitions setting cues from person cues", () => {
    expect(
      describeVisiblePerson(
        { id: "n1", name: "Brother Tomas", aliases: ["Village Priest"] },
        "fantasy",
      ),
    ).toMatchObject({ primaryCues: ["cleric"], settingCues: ["village"] });

    expect(
      describeVisiblePerson(
        { id: "n2", name: "Alden", aliases: ["Reeve of Oakhaven"] },
        "fantasy",
        { facts: ["Alden is the village reeve."] },
      ),
    ).toMatchObject({ primaryCues: ["elder"], settingCues: ["village"] });

    expect(
      describeVisiblePerson(
        { id: "n3", name: "Vane", aliases: ["High Magistrate"] },
        "fantasy",
        { facts: ["Presides as city judge."] },
      ),
    ).toMatchObject({ primaryCues: ["official"], settingCues: ["city"] });

    expect(
      describeVisiblePerson(
        { id: "n4", name: "Pip", aliases: ["Street Child"] },
        "fantasy",
        { facts: ["A ragged beggar in the market."] },
      ),
    ).toMatchObject({ primaryCues: ["urchin"], settingCues: ["market"] });

    expect(
      describeVisiblePerson(
        { id: "n5", name: "Vex", aliases: ["Highwayman"] },
        "fantasy",
        { facts: ["An outlaw on the forest road."] },
      ),
    ).toMatchObject({
      primaryCues: ["bandit"],
      settingCues: ["forest", "road"],
    });

    expect(
      describeVisiblePerson(
        { id: "n6", name: "Mab", aliases: ["Swamp Seer"] },
        "fantasy",
        { facts: ["An oracle and fortune teller."] },
      ),
    ).toMatchObject({ primaryCues: ["witch"], settingCues: ["swamp"] });

    expect(
      describeVisiblePerson(
        { id: "n7", name: "Barnaby", aliases: ["Tavern Keeper"] },
        "fantasy",
        {
          facts: [
            "Barkeep and blacksmith's friend, or minstrel thief herbalist",
          ],
        },
      ),
    ).toMatchObject({
      primaryCues: ["innkeeper"],
    });
  });

  it("returns null for missing person and empty cues for unknown descriptors", () => {
    expect(
      describeVisiblePerson({ id: "n8", name: "Ivenna Surr" }, "fantasy", {
        facts: [
          "A woman waits beside a tide-marked post; she is a human scholar.",
        ],
      }),
    ).toMatchObject({
      primaryCues: [],
      demographicCues: ["female"],
    });

    expect(
      describeVisiblePerson({ id: "n9", name: "Tarran" }, "fantasy", {
        facts: ["Young beach boy salvaging scraps."],
      }),
    ).toMatchObject({
      primaryCues: [],
      demographicCues: ["young", "male"],
    });

    expect(describeVisiblePerson(undefined, "fantasy")).toBeNull();
    expect(
      describeVisiblePerson(
        { id: "npc-2", name: "Xyzzy", aliases: ["Qux"] },
        "fantasy",
      ),
    ).toEqual({
      subject: { kind: "person", id: "npc-2" },
      type: "npc",
      genre: "fantasy",
      primaryCues: [],
    });
  });
});

describe("typed environment projection", () => {
  it("normalizes morphologies and assigns context to the correct dimensions", () => {
    expect(
      describeVisiblePlace(
        {
          id: "p",
          name: "Misty forests",
          cues: ["dawn", "wilderness", "quiet", "exterior"],
        },
        "fantasy",
      ),
    ).toMatchObject({
      primaryCues: ["forest"],
      settingCues: ["wilderness", "exterior"],
      moodCues: ["quiet"],
      timeCues: ["dawn", "fog"],
    });
    expect(
      describeVisiblePlace(
        { id: "p", name: "Town hall", cues: ["town", "interior"] },
        "fantasy",
      ),
    ).toMatchObject({
      primaryCues: ["town-hall"],
      settingCues: ["town", "interior"],
    });
    expect(
      describeVisiblePerson(
        { id: "n", name: "Dwarven blacksmith" },
        "fantasy",
        { facts: ["Female", "quiet", "night", "tavern"] },
      ),
    ).toMatchObject({
      primaryCues: ["dwarf", "smith"],
      demographicCues: ["female"],
      moodCues: ["quiet"],
      timeCues: ["night"],
      settingCues: ["tavern"],
    });
  });
});

it("splits recognised compounds without treating affiliations as ancestry", () => {
  expect(
    describeVisiblePerson(
      {
        id: "n",
        name: "Orc-wizard",
        aliases: ["dwarf-friend", "half-elf-friend"],
      },
      "fantasy",
    ),
  ).toMatchObject({
    primaryCues: ["orc", "wizard"],
  });
  expect(
    describeVisiblePerson({ id: "n", name: "Half-elf wizard" }, "fantasy"),
  ).toMatchObject({
    primaryCues: ["half-elf", "wizard"],
  });
});

it("does not crowd out visible ancestry and role with contextual vocabulary", () => {
  const settings = [
    "forest",
    "woodland",
    "mountain",
    "hills",
    "plains",
    "desert",
    "swamp",
    "river",
    "coast",
    "ocean",
    "island",
    "tundra",
    "snow",
    "cave",
    "ruins",
    "village",
    "town",
    "city",
    "harbour",
    "road",
    "castle",
    "temple",
    "tavern",
    "market",
    "farm",
    "interior",
  ];
  const result = describeVisiblePerson({ id: "n", name: "Arel" }, "fantasy", {
    facts: [...settings, "orc wizard"],
  });
  expect(result?.primaryCues).toEqual(["orc", "wizard"]);
  expect(result?.settingCues).toHaveLength(24);
});

it("prefers structured subject facets over referenced or negated prose", () => {
  expect(
    describeVisiblePerson({ id: "n", name: "Tarin" }, "fantasy", {
      structuredCues: ["elven", "ranger", "woman", "silver hair"],
      entity: { labels: ["guard", "dwarf"] },
      facts: ["Tarin is a male orc who killed a wizard."],
    }),
  ).toMatchObject({
    primaryCues: ["elf", "ranger"],
    demographicCues: ["female"],
  });
  expect(
    describeVisiblePerson({ id: "n", name: "Tarin" }, "fantasy", {
      facts: ["Tarin, a blacksmith who killed a wizard."],
    }),
  ).toMatchObject({ primaryCues: ["smith"] });
  expect(
    describeVisiblePerson({ id: "n", name: "Tarin" }, "fantasy", {
      facts: ["Tarin, a guard, not an orc."],
    }),
  ).toMatchObject({ primaryCues: ["guard"] });
});

it("uses current weather in preference to legacy place cues and supports explicit clearing", () => {
  const place = {
    id: "p",
    name: "Misty forest",
    cues: ["forest", "night", "ominous"],
  };
  expect(describeVisiblePlace(place, "fantasy", ["day", "busy"])).toMatchObject(
    {
      primaryCues: ["forest"],
      moodCues: ["busy"],
      timeCues: ["day"],
    },
  );
  expect(describeVisiblePlace(place, "fantasy", [])).toEqual({
    subject: { kind: "place", id: "p" },
    type: "location",
    genre: "fantasy",
    primaryCues: ["forest"],
  });
});

it("recognises fully reviewed compound labels but does not infer identity from an unknown structured phrase", () => {
  expect(
    describeVisiblePerson({ id: "n", name: "Tarin" }, "fantasy", {
      entity: { labels: ["Elven Rangers", "wizard's apprentice"] },
    }),
  ).toMatchObject({ primaryCues: ["elf", "ranger"] });
});
