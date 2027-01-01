import { describe, expect, it } from "vitest";
import {
  buildNewsSheetPrompt,
  generateNewsSheetLocal,
  parseNewsSheetResponse,
  newsSheetConfig,
} from "./public-news-sheet";
import { NEWS_SHEET_REPORTING_RULES } from "./news-sheet-reporting-rules";
import { NAME_BAN_PROMPT } from "./public-npc";

function seededRng(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("newsSheetConfig", () => {
  it("provides publication types for every genre", () => {
    for (const genre of newsSheetConfig.genres) {
      expect(
        newsSheetConfig.publicationTypesByGenre[genre]?.length,
      ).toBeGreaterThan(0);
    }
  });

  it("offers a Cosmic Horror field-report format", () => {
    expect(newsSheetConfig.publicationTypesByGenre["Cosmic Horror"]).toContain(
      "Restricted field report",
    );
  });
});

describe("generateNewsSheetLocal", () => {
  it("returns the note handout structure with player and GM halves", () => {
    const out = generateNewsSheetLocal({}, seededRng(5));
    expect(out.type).toBe("note");
    expect(out.content).toContain("### Notices & Classifieds");
    expect(out.content).toContain("### Word on the Street");
    expect(out.content).toContain("### A Message from Our Sponsors");
    expect(out.lore).toContain("### Editorial Slant");
    expect(out.lore).toContain("### Adventure Hooks");
    expect(out.lore).toContain("### Entity Seeds");
    expect(out.labels).toContain("news-sheet-generator");
    expect(out.labels).toContain("rpg-handout");
  });

  it("keeps GM-only material out of the player handout", () => {
    const out = generateNewsSheetLocal({}, seededRng(11));
    expect(out.content).not.toContain("Adventure Hooks");
    expect(out.content).not.toContain("The Truth Behind the Stories");
  });

  it("honours explicit options, place name, and headline event", () => {
    const out = generateNewsSheetLocal(
      {
        genre: "Cyberpunk",
        publicationType: "Street screamsheet",
        tone: "Paranoid & conspiratorial",
        bias: "Underground / pirate press",
        censorLevel: "Uncensored",
        hookDensity: "Dense (4+ hooks)",
        placeName: "The Gutter Signal",
        headlineEvent: "a blackout that hit only the corporate towers",
        campaignContext: "Night City's combat zone",
      },
      seededRng(2),
    );
    expect(out.title).toContain("The Gutter Signal");
    expect(out.content).toContain("# The Gutter Signal");
    expect(out.content).toContain(
      "a blackout that hit only the corporate towers",
    );
    // Campaign notes can hold secrets, so they stay with the GM material.
    expect(out.lore).toContain("Night City's combat zone");
    expect(out.content).not.toContain("Night City's combat zone");
    expect(out.lore).toContain("Underground / pirate press");
    expect(out.lore).toContain("Street screamsheet");
  });

  it("scales hook count with hook density", () => {
    const light = generateNewsSheetLocal(
      { hookDensity: "Light (1 hook)" },
      seededRng(3),
    );
    const dense = generateNewsSheetLocal(
      { hookDensity: "Dense (4+ hooks)" },
      seededRng(3),
    );
    const countHooks = (lore: string) =>
      lore
        .split("### Adventure Hooks")[1]
        .split("### Entity Seeds")[0]
        .split("\n")
        .filter((line) => line.startsWith("- ")).length;
    expect(countHooks(light.lore)).toBe(1);
    expect(countHooks(dense.lore)).toBe(4);
  });

  it("is deterministic for a fixed seed", () => {
    expect(generateNewsSheetLocal({}, seededRng(9))).toEqual(
      generateNewsSheetLocal({}, seededRng(9)),
    );
  });

  it("avoids claiming stories were killed when censorLevel is Uncensored", () => {
    const uncensored = generateNewsSheetLocal(
      { censorLevel: "Uncensored" },
      seededRng(7),
    );
    const censored = generateNewsSheetLocal(
      { censorLevel: newsSheetConfig.censorLevels[1] },
      seededRng(7),
    );
    expect(uncensored.lore).not.toContain("killed entirely");
    expect(censored.lore).toContain("killed entirely");
  });
});

describe("generateNewsSheetLocal reporting (#6711)", () => {
  const [sober, sensational, , propaganda] = newsSheetConfig.tones;
  const [uncensored, light, redacted, rewritten] = newsSheetConfig.censorLevels;
  const section = (text: string, from: string, to?: string) => {
    const tail = text.split(from)[1] ?? "";
    return to ? tail.split(to)[0] : tail;
  };
  const leadStory = (content: string) => section(content, "\n## ", "\n### ");

  it("never uses the old generic lead or leaves a gap in the text", () => {
    for (const genre of newsSheetConfig.genres) {
      for (let seed = 1; seed <= 12; seed++) {
        const out = generateNewsSheetLocal({ genre }, seededRng(seed * 7919));
        const text = `${out.summary}\n${out.content}\n${out.lore}`;
        expect(text).not.toContain("DIDN'T WANT");
        expect(text).not.toMatch(/undefined|null|NaN|\[object/);
        expect(text).not.toMatch(/\bthe the\b| {2}|\.\./i);
      }
    }
  });

  it("attributes the lead and names its witness when free to do so", () => {
    const out = generateNewsSheetLocal(
      { genre: "Fantasy", tone: sober, censorLevel: uncensored },
      seededRng(3),
    );
    expect(leadStory(out.content)).toMatch(
      /," said \p{Lu}\S+ \p{Lu}\S+, an? /u,
    );
    expect(out.lore).not.toContain("not named in print");
  });

  it("uses each genre's own institutions", () => {
    const fantasy = generateNewsSheetLocal({ genre: "Fantasy" }, seededRng(3));
    const cyberpunk = generateNewsSheetLocal(
      { genre: "Cyberpunk" },
      seededRng(3),
    );
    expect(fantasy.content).toContain("town council");
    expect(cyberpunk.content).toContain("district administration");
    expect(cyberpunk.content).not.toContain("town council");
  });

  it("threads the headline event through story, classified, rumour and hook", () => {
    const out = generateNewsSheetLocal(
      { genre: "Western", headlineEvent: "The survey crew never came back." },
      seededRng(4),
    );
    expect(out.content).toContain("## SURVEY CREW NEVER CAME BACK\n");
    expect(leadStory(out.content)).toContain(
      "the survey crew never came back.",
    );
    const contact = out.content.match(/Ask for (\S+ \S+) at/)?.[1];
    expect(contact).toBeTruthy();
    expect(section(out.lore, "### The Truth", "### Adventure")).toContain(
      contact,
    );
    expect(section(out.lore, "### Adventure Hooks", "### Entity")).toContain(
      contact,
    );
  });

  it("shortens a long headline event but reports it in full", () => {
    const headlineEvent = `${"the river rose and ".repeat(8)}the mill fell`;
    const out = generateNewsSheetLocal(
      { headlineEvent, tone: sober },
      seededRng(4),
    );
    const headline = section(out.content, "\n## ", "\n");
    expect(headline.split(" ").length).toBeLessThanOrEqual(14);
    expect(headline).not.toMatch(/ and$/i);
    expect(out.content).toContain(headlineEvent);
  });

  it.each([
    ["The murder of Dr. Moreau. Nobody saw it.", "Murder of Dr. Moreau"],
    ["J. Marsh was elected mayor", "J. Marsh Was Elected Mayor"],
    ["Yesterday, the mayor died.", "Yesterday, the Mayor Died"],
    ["The dam burst; the mill is gone", "Dam Burst"],
    ["The old dam burst, and the mill is gone", "Old Dam Burst"],
    ["  A comet\n fell  ", "Comet Fell"],
    ["Plague!", "Plague"],
    ["?!", "?!"],
  ])("sets the event %j as the headline %j", (headlineEvent, expected) => {
    const out = generateNewsSheetLocal(
      { headlineEvent, tone: sober },
      seededRng(4),
    );
    expect(section(out.content, "\n## ", "\n")).toBe(expected);
  });

  it("does not run a stock story on the same subject as the event", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const out = generateNewsSheetLocal(
        { headlineEvent: "a fire at the palace" },
        seededRng(seed * 7919),
      );
      expect(out.content).not.toContain("carelessness was the likely cause");
    }
  });

  const stockStories = (content: string) =>
    (content.match(/^### /gm)?.length ?? 0) - 4;
  const hookCount = (lore: string) =>
    section(lore, "### Adventure Hooks", "### Entity Seeds")
      .split("\n")
      .filter((line) => line.startsWith("- ")).length;

  it.each([
    "Shoplifting soars in the market",
    "A pickpocketing ring works the docks",
    "Looting after the storm",
    "Thieves empty the temple vault",
    "Thievery at the guildhall",
    "A murder during the looting",
  ])("never runs the stock theft story beside %j (#6780)", (headlineEvent) => {
    for (let seed = 1; seed <= 20; seed++) {
      const out = generateNewsSheetLocal(
        { headlineEvent, hookDensity: "Dense (4+ hooks)" },
        seededRng(seed * 7919),
      );
      expect(out.content).not.toMatch(/records room|locked case/i);
      expect(stockStories(out.content)).toBe(2);
      expect(hookCount(out.lore)).toBe(4);
    }
  });

  it.each([
    "Someone has been at the offertory box again",
    "A celebration for the returning explorers",
    "Industrial broadcast interrupts the operation",
  ])(
    "runs no stock story when the subject of %j is unclear (#6780)",
    (headlineEvent) => {
      const out = generateNewsSheetLocal(
        { headlineEvent, hookDensity: "Dense (4+ hooks)" },
        seededRng(3),
      );
      expect(stockStories(out.content)).toBe(0);
      expect(hookCount(out.lore)).toBe(4);
      expect(`${out.content}\n${out.lore}`).not.toMatch(/\n{3}/);
    },
  );

  it.each(["The mayor was murdered", "Plague in the old town", "War declared"])(
    "keeps a full sheet for %j, which no stock story covers",
    (headlineEvent) => {
      const out = generateNewsSheetLocal({ headlineEvent }, seededRng(3));
      expect(stockStories(out.content)).toBe(2);
    },
  );

  it("lets ownership decide whose account comes first", () => {
    const options = { genre: "Fantasy", tone: sober };
    const independent = leadStory(
      generateNewsSheetLocal(options, seededRng(3)).content,
    );
    const owned = leadStory(
      generateNewsSheetLocal(
        { ...options, bias: "State or ruler-owned mouthpiece" },
        seededRng(3),
      ).content,
    );
    const quoteFirst = (story: string) =>
      story.indexOf(',"') < story.indexOf("The town council said");
    expect(quoteFirst(independent)).toBe(true);
    expect(quoteFirst(owned)).toBe(false);
  });

  it.each([
    [light, /who asked not to be named/],
    [redacted, /█████.*removed by order/s],
    [rewritten, /^(?!.*," said).*$/s],
  ])(
    "hides the source under '%s' and tells the GM",
    (censorLevel, expected) => {
      const out = generateNewsSheetLocal(
        { censorLevel, tone: sober },
        seededRng(5),
      );
      expect(leadStory(out.content)).toMatch(expected);
      const source = out.lore.match(/not named in print, is (\S+ \S+),/)?.[1];
      expect(source).toBeTruthy();
      expect(out.content).not.toContain(source);
    },
  );

  it("changes the headline with the tone, not the event", () => {
    const headline = (tone: string) =>
      section(
        generateNewsSheetLocal({ genre: "Fantasy", tone }, seededRng(3))
          .content,
        "\n## ",
        "\n",
      );
    expect(headline(sober)).toContain("North Bridge");
    expect(headline(sensational)).toContain("NORTH BRIDGE");
    expect(headline(propaganda)).toMatch(/^Town Council .*North Bridge/);
  });

  it.each([
    ["a fire, a theft, an arrest and a shortage on the bridge", 1],
    ["a fire, a theft, an arrest, a shortage and a missing clerk", 1],
    [
      "a fire, a theft, an arrest, a shortage and a missing clerk on the road",
      0,
    ],
  ])(
    "keeps a dense issue at four hooks without repeating the subjects of %j",
    (headlineEvent, stockStories) => {
      const out = generateNewsSheetLocal(
        { headlineEvent, hookDensity: "Dense (4+ hooks)" },
        seededRng(3),
      );
      const hooks = section(out.lore, "### Adventure Hooks", "### Entity Seeds")
        .split("\n")
        .filter((line) => line.startsWith("- "));
      expect(hooks).toHaveLength(4);
      // Follow-up, stock stories, then the three closing sections.
      expect(out.content.match(/^### /gm)).toHaveLength(4 + stockStories);
    },
  );

  it("keeps every GM truth and hook out of the handout", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const out = generateNewsSheetLocal(
        { hookDensity: "Dense (4+ hooks)" },
        seededRng(seed * 7919),
      );
      const secrets = section(out.lore, "### The Truth", "### Entity Seeds")
        .split("\n")
        .filter((line) => line.startsWith("- "))
        .map((line) => line.replace(/^- (\*\*.*?\*\*: )?/, ""));
      expect(secrets).toHaveLength(8);
      for (const secret of secrets) expect(out.content).not.toContain(secret);
    }
  });
});

describe("buildNewsSheetPrompt", () => {
  it("gives the model the shared reporting rules", () => {
    const { systemInstruction } = buildNewsSheetPrompt({}, "", seededRng(4));
    expect(systemInstruction).toContain(NEWS_SHEET_REPORTING_RULES);
    expect(systemInstruction).not.toContain("3-5 sentences");
  });

  it("includes resolved options, name ban, and session context", () => {
    const { systemInstruction, userMessage, resolved } = buildNewsSheetPrompt(
      {
        genre: "Western",
        tone: "Sober & factual",
        headlineEvent: "the railroad survey crew never came back",
      },
      "SESSION-CONTEXT-MARKER",
      seededRng(4),
    );
    expect(systemInstruction).toContain(NAME_BAN_PROMPT);
    expect(systemInstruction).toContain("SESSION-CONTEXT-MARKER");
    expect(systemInstruction).toContain("PLAYER-SAFE");
    expect(userMessage).toContain("Genre / Setting: Western");
    expect(userMessage).toContain("Editorial Tone: Sober & factual");
    expect(userMessage).toContain("the railroad survey crew never came back");
    expect(resolved.genre).toBe("Western");
    expect(newsSheetConfig.publicationTypesByGenre["Western"]).toContain(
      resolved.publicationType,
    );
  });

  it("omits optional lines when not provided", () => {
    const { userMessage } = buildNewsSheetPrompt({}, "", seededRng(6));
    expect(userMessage).not.toContain("Campaign Context:");
    expect(userMessage).not.toContain("Current Crisis");
    expect(userMessage).not.toContain("Settlement / Region");
  });
});

describe("parseNewsSheetResponse", () => {
  it("parses a fenced JSON response", () => {
    const out = parseNewsSheetResponse(
      '```json\n{"title":"The Gutter Signal","summary":"s","content":"# c","lore":"### Editorial Slant","labels":["cyberpunk","rpg-handout"]}\n```',
    );
    expect(out.type).toBe("note");
    expect(out.title).toBe("The Gutter Signal");
    expect(out.content).toBe("# c");
    expect(out.labels).toEqual(["cyberpunk", "rpg-handout"]);
    expect(out.status).toBe("active");
  });

  it("falls back to default title and labels", () => {
    const out = parseNewsSheetResponse('{"summary":"s"}');
    expect(out.title).toBe("The Unnamed Bulletin");
    expect(out.labels).toContain("news-sheet-generator");
  });
});

// Regression test (#3108): "Superhero / Comic Book" has no dedicated entry
// in newsSheetConfig.publicationTypesByGenre, so the generator must fall
// back to the Fantasy pool instead of crashing on an undefined lookup.
describe("Superhero theme regression (#3108)", () => {
  it("falls back to the Fantasy publication-type pool", () => {
    expect(
      newsSheetConfig.publicationTypesByGenre["Superhero / Comic Book"],
    ).toBeUndefined();

    const out = generateNewsSheetLocal(
      { genre: "Superhero / Comic Book" },
      seededRng(9),
    );
    expect(out.type).toBe("note");
    expect(out.content).toBeTruthy();
  });

  it("offers distinct Vampire urban-noir publication types alongside Horror", () => {
    expect(newsSheetConfig.genres).toContain("Vampire");
    expect(newsSheetConfig.publicationTypesByGenre.Vampire).toContain(
      "Encrypted Elysium courier",
    );
    expect(newsSheetConfig.publicationTypesByGenre.Horror).not.toContain(
      "Encrypted Elysium courier",
    );
  });
});
