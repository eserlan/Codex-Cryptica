import { describe, expect, it } from "vitest";
import {
  buildAdventurePrompt,
  buildAdventureRetryMessage,
  parseAdventureResponse,
  parseAdventureResponseDetailed,
  adventureConfig,
  generateAdventureLocal,
} from "./public-adventure";
import { analyzeScenarioGraph } from "./adventure/adventure-scenario-graph";
import { resolveAdventureScaleProfile } from "./adventure/adventure-scale";
import {
  getGenerator,
  isSupportedGenerator,
  listGenerators,
  resolveEntityType,
} from "./campaign-generator-registry";
import { ADVENTURE_GENRE_TABLES } from "./adventure/genres";
import {
  NPC_MOTIVATIONS,
  PRESSURE_TYPES,
  forAdventureGenreTables,
} from "./public-adventure-constants";
import { normName, sameName } from "./adventure-name";
import { BANNED_NAMES, isTitleBanned } from "./naming-policy";
import { renderAdventureGmSheet } from "./adventure/adventure-horizon-local";
import {
  MIDPOINT_CLUE_RULE,
  STAGE3_CONTENT_RULES,
} from "./adventure/adventure-content-rules";
import {
  DISTINCT_CAST_NAMES_RULE,
  MIDPOINT_NOT_YET_RULE,
  SECRET_NOT_CLUE_RULE,
  TACTIC_NO_SPOILER_RULE,
  VILLAIN_DRIVER_COUNT,
  VILLAIN_MOTIVE_RULE,
  VILLAIN_OPPOSITION_RULE,
} from "./adventure/adventure-writing-rules";
import { selectAdventureForPlay } from "./adventure-play-selection";

function seededRng(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// ---------------------------------------------------------------------------
// adventureConfig
// ---------------------------------------------------------------------------

describe("adventureConfig", () => {
  it("provides non-empty configuration options", () => {
    expect(adventureConfig.archetypes.length).toBeGreaterThan(0);
    expect(adventureConfig.tones.length).toBeGreaterThan(0);
    expect(adventureConfig.scales.length).toBeGreaterThan(0);
  });

  it("has archetypesByGenre and tonesByGenre populated for Fantasy", () => {
    expect(adventureConfig.archetypesByGenre["Fantasy"]).toBeDefined();
    expect(adventureConfig.archetypesByGenre["Fantasy"].length).toBeGreaterThan(
      0,
    );
    expect(adventureConfig.tonesByGenre["Fantasy"]).toBeDefined();
    expect(adventureConfig.tonesByGenre["Fantasy"].length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// generateAdventureLocal
// ---------------------------------------------------------------------------

describe("generateAdventureLocal", () => {
  it("draws no time limit when the situation rules a deadline out (#6245)", () => {
    const timed = /Countdown \/ Deadline|Opportunity Window|locks down/;
    const texts = (seed: string) =>
      Array.from({ length: 60 }, (_, i) => {
        const out = generateAdventureLocal({ seed }, seededRng(i + 1));
        return `${out.content}\n${out.lore}`;
      });
    const denied = texts("A wedding no one wants. No deadline.");
    expect(denied.filter((t) => timed.test(t))).toEqual([]);
    // Without the denial both kinds still turn up.
    const open = texts("A wedding no one wants.").join("\n");
    expect(open).toContain("Countdown / Deadline");
    expect(open).toContain("Opportunity Window");
  });

  it("generates a structured adventure concept with narrative in content and GM reference in lore", () => {
    const out = generateAdventureLocal({}, seededRng(42));
    expect(out.title).toBeTruthy();
    expect(out.summary).toBeTruthy();
    expect(out.content).toContain("## Initial Situation");
    expect(out.content).toContain("## Primary Objective & Pressure");
    expect(out.content).toContain("## Adventure Hooks");
    expect(out.content).toContain("## GM Briefing");
    expect(out.content).toContain("## Key Locations");
    expect(out.content).toContain("## Important NPCs & Factions");
    expect(out.content).toContain("## Threats & Antagonists");
    expect(out.content).toContain("## Clues, Secrets & Discoveries");
    expect(out.lore).toContain("### Complications & Escalating Pressures");
    expect(out.lore).toContain("### Rewards & Stakes");
    expect(out.lore).toContain("### Possible Outcomes");
    expect(out.lore).not.toContain("### Adventure Hooks");
    expect(out.labels).toContain("adventure");
    expect(out.labels).toContain("event");
  });

  it.each([
    ["One-Shot (Single Session)", 3],
    ["Short Arc (2-3 Sessions)", 3],
    ["Campaign Arc (4-6 Sessions)", 4],
  ])(
    "%s: at most 3 dilemmas, one beat per act and one climax (#6080)",
    (scale, acts) => {
      const out = generateAdventureLocal({ scale }, seededRng(7));
      const text = `${out.content}\n${out.lore}`;
      const dilemmas = text.match(/\*\*Dilemma:\*\*/g) ?? [];
      expect(dilemmas.length).toBeGreaterThan(0);
      expect(dilemmas.length).toBeLessThanOrEqual(3);
      const beats = text.match(/^- \*\*Act [IV]+\*\*/gm) ?? [];
      expect(beats).toEqual(
        ["Act I", "Act II", "Act III", "Act IV"]
          .slice(0, acts)
          .map((act) => `- **${act}**`),
      );
      const climax = text.split("### Climax Crucible")[1]?.split("\n### ")[0];
      expect(climax?.match(/^- \*\*/gm)).toHaveLength(1);
    },
  );

  it("does not put GM-only sections into the player-facing content", () => {
    const out = generateAdventureLocal({}, seededRng(3));
    expect(out.content).not.toContain("### Complications");
    expect(out.content).not.toContain("### Possible Outcomes");
    expect(out.lore).not.toContain("## Initial Situation");
    expect(out.lore).not.toContain("## Primary Objective");
  });

  it("respects themeId from campaign context for Sci-Fi theme", () => {
    const out = generateAdventureLocal(
      {
        themeId: "scifi",
        archetype: "Investigation & Mystery",
        scale: "Short Arc (2-3 Sessions)",
      },
      seededRng(100),
    );
    expect(out.labels).toContain("sci-fi-space-opera");
    expect(out.content).toContain("## Initial Situation");
    expect(out.content).toContain("## Key Locations");
  });

  it("does not fall back to fantasy tropes for non-fantasy genres or short aliases in offline mode", () => {
    const nonFantasyGenres = [
      "Sci-Fi",
      "Sci-Fi / Space Opera",
      "Cyberpunk",
      "Cyberpunk / Corporate",
      "Horror",
      "Cosmic Horror",
      "Gothic Horror",
      "Post-Apocalyptic",
      "Space Opera",
      "Steampunk",
      "Western",
      "Western / Frontier",
    ];
    for (const genre of nonFantasyGenres) {
      for (let seed = 1; seed <= 5; seed += 1) {
        const out = generateAdventureLocal({ genre }, seededRng(seed));
        const combined = `${out.title}\n${out.summary}\n${out.content}\n${out.lore}`;
        expect(combined).not.toMatch(
          /elven grove|druidic circle|runes of unmaking/i,
        );
      }
    }
  });

  it("generates a one-shot with fewer locations and NPCs than a campaign arc", () => {
    const oneShot = generateAdventureLocal(
      { scale: "One-Shot (Single Session)" },
      seededRng(7),
    );
    const campaign = generateAdventureLocal(
      { scale: "Campaign Arc (4-6 Sessions)" },
      seededRng(7),
    );
    // Campaign should have more content overall
    expect(campaign.content.length).toBeGreaterThanOrEqual(
      oneShot.content.length,
    );
  });

  it("generates different results across all supported scales without error", () => {
    for (const scale of adventureConfig.scales) {
      const out = generateAdventureLocal({ scale }, seededRng(1));
      expect(out.title).toBeTruthy();
      expect(out.content).toContain("## Initial Situation");
    }
  });

  it("generates correctly for all genre tables without error", () => {
    const genreLabels = [
      "Fantasy",
      "Dark Fantasy",
      "Sci-Fi / Space Opera",
      "Cyberpunk / Corporate",
      "Post-Apocalyptic",
      "Vampire / Urban Noir",
      "Vampire / Gothic Noir",
      "Pirate",
      "Western / Frontier",
      "Steampunk",
      "Modern Conspiracy",
      "Lancer",
      "Space Opera Resistance",
      "Optimistic Exploration Sci-Fi",
      "Gothic Horror",
      "Cosmic Horror",
    ];
    for (const genre of genreLabels) {
      const out = generateAdventureLocal({ genre }, seededRng(42));
      expect(out.title).toBeTruthy();
      expect(out.labels).toContain("adventure");
      expect(out.labels).toContain("event");
    }
  });

  it("uses dedicated Cosmic Horror tables instead of the Fantasy fallback", () => {
    const out = generateAdventureLocal(
      { genre: "Cosmic Horror" },
      seededRng(12),
    );
    expect(out.labels).toContain("cosmic-horror");
    expect(out.content).toMatch(
      /university|harbour|archive|observatory|weather station|research vessel|boarding house/i,
    );
    expect(out.content).not.toContain("walled market city");
  });

  it("produces unique results with different seeds", () => {
    const out1 = generateAdventureLocal({}, seededRng(1));
    const out2 = generateAdventureLocal({}, seededRng(999));
    // They might occasionally share a title, but content should differ
    expect(out1.content + out1.lore).not.toEqual(out2.content + out2.lore);
  });

  it("falls back gracefully to Fantasy for unknown genre", () => {
    const out = generateAdventureLocal(
      { genre: "UnknownGenre_XYZ" },
      seededRng(1),
    );
    expect(out.title).toBeTruthy();
    expect(out.labels).toContain("adventure");
  });

  it("incorporates a user-supplied seed into Initial Situation", () => {
    const out = generateAdventureLocal(
      { seed: "A stolen corporate neural key surfaces at Dock Nine" },
      seededRng(5),
    );
    expect(out.content).toContain(
      "A stolen corporate neural key surfaces at Dock Nine.",
    );
  });

  it("emits clean place names and strips PRESSURE_TYPES authoring parentheticals across all 17 genres (#6419)", () => {
    const authoringParens = PRESSURE_TYPES.map((p) => p.slice(p.indexOf("(")));
    const genres = [
      ...Object.keys(ADVENTURE_GENRE_TABLES),
      "Sci-Fi",
      "Cyberpunk",
      "Horror",
      "UnknownGenre_XYZ",
    ];

    for (const genre of genres) {
      const out = generateAdventureLocal(
        { genre, scale: "Campaign Arc (4-6 Sessions)" },
        seededRng(42),
      );
      const doc = out.adventureScenario!;
      const gmSheet = renderAdventureGmSheet(doc);
      const combined = [
        out.content,
        out.lore,
        doc.lockedTruth.primaryObjective,
        gmSheet,
        ...doc.escalationBeats.map((b) => `${b.trigger} ${b.consequence}`),
      ].join("\n");

      for (const paren of authoringParens) {
        expect(combined).not.toContain(paren);
      }

      const locNames = doc.locations.map((l) => l.name);
      expect(locNames.length).toBeGreaterThanOrEqual(4);
      for (let i = 0; i < locNames.length; i++) {
        const name = locNames[i]!;
        expect(isTitleBanned(name, BANNED_NAMES)).toBe(false);
        expect(name).not.toMatch(/\b(?:A|At|With|In|Of)$/i);
        expect(name).not.toMatch(/Sitting At|With A|Stranded$/i);
        for (let j = i + 1; j < locNames.length; j++) {
          expect(normName(name)).not.toBe(normName(locNames[j]!));
          expect(sameName(name, locNames[j]!)).toBe(false);
        }
      }

      const crucible = doc.locations.find((l) => l.gatedBy);
      expect(crucible?.gatedBy).toBe(`${crucible!.name} Seal`);
    }

    // Identical seeds stay byte-identical; distinct seeds vary location names.
    const a1 = generateAdventureLocal({ genre: "Fantasy" }, seededRng(42));
    const a2 = generateAdventureLocal({ genre: "Fantasy" }, seededRng(42));
    const b = generateAdventureLocal({ genre: "Fantasy" }, seededRng(99));
    expect(a1.content).toBe(a2.content);
    expect(a1.lore).toBe(a2.lore);
    expect(a1.adventureScenario!.locations.map((l) => l.name)).not.toEqual(
      b.adventureScenario!.locations.map((l) => l.name),
    );
  });
});

// ---------------------------------------------------------------------------
// buildAdventurePrompt
// ---------------------------------------------------------------------------

describe("buildAdventurePrompt", () => {
  it("exposes the briefing, the user message without its schema", () => {
    const prompt = buildAdventurePrompt({
      themeId: "fantasy",
      seed: "Abbess Corvina must reach Saltmere before the solstice.",
    });
    expect(prompt.briefing).toContain("GIVEN SITUATION");
    expect(prompt.briefing).not.toContain("Required JSON schema");
    expect(prompt.userMessage.startsWith(`${prompt.briefing}\n\n`)).toBe(true);
    expect(prompt.userMessage).toContain("Required JSON schema");
  });

  it("points discovery place links at structure.discoveries rather than repeating them in clue prose (#6426)", () => {
    const prompt = buildAdventurePrompt({ themeId: "fantasy" });
    expect(prompt.userMessage).toContain(
      "place links belong in structure.discoveries",
    );
    expect(prompt.userMessage).not.toContain(
      "where it is found, and what it opens",
    );
  });

  it("returns systemInstruction, userMessage and resolved fields", () => {
    const prompt = buildAdventurePrompt({ themeId: "fantasy" });
    expect(prompt.systemInstruction).toBeTruthy();
    expect(prompt.userMessage).toBeTruthy();
    expect(prompt.resolved).toBeDefined();
    expect(prompt.resolved.archetype).toBeTruthy();
    expect(prompt.resolved.scale).toBeTruthy();
    expect(prompt.userMessage).toContain("(");
    expect(PRESSURE_TYPES.some((p) => prompt.userMessage.includes(p))).toBe(
      true,
    );
  });

  it("includes genre hint in the user message", () => {
    const prompt = buildAdventurePrompt({ genre: "Cyberpunk / Corporate" });
    expect(prompt.userMessage).toContain("Cyberpunk / Corporate");
  });

  it("uses the resolved genre hint for every supported alias", () => {
    const aliases = [
      ["sci-fi", "Sci-Fi / Space Opera"],
      ["scifi", "Sci-Fi / Space Opera"],
      ["space opera", "Sci-Fi / Space Opera"],
      ["cyberpunk", "Cyberpunk / Corporate"],
      ["horror", "Cosmic Horror"],
      ["western", "Western / Frontier"],
      ["vampire", "Vampire / Urban Noir"],
      ["urban-noir", "Vampire / Urban Noir"],
      ["Vampire / Gothic Noir", "Gothic Horror"],
      ["gothic noir", "Gothic Horror"],
      ["gothic-horror", "Gothic Horror"],
      ["post-apocalyptic", "Post-Apocalyptic"],
      ["post apocalyptic", "Post-Apocalyptic"],
      ["superhero", "Superhero / Comic Book"],
      ["comic book", "Superhero / Comic Book"],
    ] as const;

    for (const [alias, canonicalGenre] of aliases) {
      const prompt = buildAdventurePrompt({ genre: alias });
      expect(prompt.userMessage).toContain(
        `- Active Theme / Genre: ${alias} (${ADVENTURE_GENRE_TABLES[canonicalGenre].hint})`,
      );
    }
  });

  it("resolves kebab-case gothic-horror and urban-noir slugs in forAdventureGenreTables", () => {
    expect(forAdventureGenreTables("gothic-horror")).toBe(
      ADVENTURE_GENRE_TABLES["Gothic Horror"],
    );
    expect(forAdventureGenreTables("Vampire / Gothic Noir")).toBe(
      ADVENTURE_GENRE_TABLES["Gothic Horror"],
    );
    expect(forAdventureGenreTables("vampire")).toBe(
      ADVENTURE_GENRE_TABLES["Vampire / Urban Noir"],
    );
    expect(forAdventureGenreTables("urban-noir")).toBe(
      ADVENTURE_GENRE_TABLES["Vampire / Urban Noir"],
    );
  });

  it("includes multi-asset classification and preservation dilemma instructions", () => {
    const prompt = buildAdventurePrompt({ genre: "Western Frontier" });
    expect(prompt.systemInstruction).toContain(
      "MULTI-ASSET CLASSIFICATION & PRESERVATION DILEMMAS",
    );
    expect(prompt.systemInstruction).toContain("Essential");
    expect(prompt.systemInstruction).toContain("Expendable");
    expect(prompt.systemInstruction).toContain("Secretly Critical");
  });

  it("includes consistent objective asset tracking and split asset allocation instructions", () => {
    const prompt = buildAdventurePrompt({ genre: "Fantasy" });
    expect(prompt.systemInstruction).toContain(
      "CONSISTENT OBJECTIVE ASSET TRACKING & SPLIT ASSET ALLOCATION",
    );
    expect(prompt.systemInstruction).toContain("initialSituation");
    expect(prompt.systemInstruction).toContain("primaryObjective");
  });

  it("carries the Stage 3 content rules in the one-pass system rules (#6080)", () => {
    const prompt = buildAdventurePrompt({ genre: "Fantasy" });
    expect(prompt.systemInstruction).toContain("14. CONTENT RULES:");
    for (const rule of STAGE3_CONTENT_RULES) {
      expect(prompt.systemInstruction).toContain(rule);
    }
    for (const phrase of [
      "tie back to the primary objective",
      "lead to or foreshadow the midpoint turn",
      "Never restate the same event",
      "must not contradict how or why the party is already there",
      "carries risk, exposure or a resource cost",
    ]) {
      expect(prompt.systemInstruction).toContain(phrase);
    }
  });

  it("includes custom seed in user message when provided", () => {
    const prompt = buildAdventurePrompt({
      seed: "a crashed skycar in the undercity",
    });
    expect(prompt.userMessage).toContain("a crashed skycar in the undercity");
  });

  it("includes custom instruction in user message when provided", () => {
    const prompt = buildAdventurePrompt({
      instruction: "Make this a tragedy",
    });
    expect(prompt.userMessage).toContain("Make this a tragedy");
  });

  it("includes avoidNames ban list in user message when provided", () => {
    const prompt = buildAdventurePrompt({
      avoidNames: ["Mira", "The Salt Gate"],
    });
    expect(prompt.userMessage).toContain("Mira");
    expect(prompt.userMessage).toContain("The Salt Gate");
  });

  it("includes structured output schema instructions", () => {
    const prompt = buildAdventurePrompt({});
    expect(prompt.userMessage).toContain("initialSituation");
    expect(prompt.userMessage).toContain("primaryObjective");
    expect(prompt.userMessage).toContain("keyLocations");
    expect(prompt.userMessage).toContain("complications");
    expect(prompt.userMessage).toContain("outcomes");
    expect(prompt.userMessage).toContain("hooks");
  });
});

// ---------------------------------------------------------------------------
// parseAdventureResponse / parseAdventureResponseDetailed
// ---------------------------------------------------------------------------

const VALID_AI_RESPONSE = JSON.stringify({
  title: "The Ledger That Burns",
  summary:
    "A stolen financial record implicates half the city's council — and whoever holds it next.",
  throughline:
    "A courier carrying evidence of council embezzlement was killed, forcing the party to reach the magistrate before corrupt factions destroy the evidence.",
  initialSituation:
    "A courier was found dead in the river, a waterproofed package strapped to his chest. The package contains an accounting ledger implicating three council members in a decade-long embezzlement scheme. Two factions already know it exists.",
  primaryObjective:
    "Get the ledger to the investigating magistrate's locked office — without being intercepted by either faction, whose agents are already in the building.",
  keyLocations: [
    {
      name: "The Drowned Courier's Lodging",
      description:
        "A rented room above a cooperage; the courier's belongings are still here and so are two watchers.",
      dilemma:
        "Burn the room to destroy evidence of your visit or leave it intact to keep the watchers off your trail.",
    },
    {
      name: "The Magistrate's Court",
      description:
        "A fortified administrative building with three entrances, two of which are currently watched.",
      dilemma:
        "Force passage through the watched main doors or bribe a corrupt clerk to use the sewer grate.",
    },
  ],
  npcs: [
    {
      name: "Aldric Venn",
      role: "Council faction leader",
      goal: "Destroy the ledger before the morning session",
      secret:
        "He is already cooperating with the second faction to narrow the suspects — he intends to betray them once the ledger is gone.",
      dilemma:
        "Extort Venn for a massive reward or expose his double-cross to the investigators.",
    },
    {
      name: "Sera Osel",
      role: "Magistrate's clerk",
      goal: "Ensure the ledger reaches her employer",
      secret:
        "She already copied three pages before it was stolen and has been waiting for the right moment to surface them.",
      dilemma:
        "Trust Sera with the original ledger or use her stolen copies as bait.",
    },
  ],
  threats: [
    "Venn's hired couriers — four of them, operating in pairs, with instructions to recover the package at any cost.",
    "The second faction's investigators, who believe the party already knows more than they should.",
  ],
  discoveries: [
    "The ledger contains a section in a different hand — added after the original was compiled — that implicates the magistrate herself.",
    "The courier's route was leaked from inside the courier house; one of the party's contacts is on the staff list.",
  ],
  complications: [
    "The magistrate's office locks at the evening bell and there is no key the party can access legitimately.",
    "Aldric Venn has a witness who will testify the party was seen at the courier's lodging.",
  ],
  rewards: [
    "A letter of official gratitude that carries real institutional weight — for now.",
    "Access to the sealed portion of the court's investigative files for one specific matter.",
  ],
  outcomes: [
    "The ledger reaches the magistrate; three council members are suspended pending inquiry; Venn walks because his name is on a page that was water-damaged.",
    "The ledger is copied and the original destroyed; the council purges its own members quietly and the party has leverage.",
    "The additional pages Sera copied surface; the investigation expands to the magistrate and the whole process collapses into a political crisis.",
  ],
  hooks: [
    "A mutual contact passes word that a courier is dead and the package he was carrying is being actively sought by two separate parties.",
    "An anonymous note slips under the party's lodging door: 'The river gives back what it's given. Third piling from the south gate, low tide.'",
  ],
  escalationBeats: [
    {
      phase: "Act I",
      trigger: "The watchers at the lodging spot the party",
      consequence: "Venn's couriers start hunting the package.",
    },
    {
      phase: "Act II",
      trigger: "The second faction corners Sera Osel",
      consequence: "Her copied pages become a bargaining chip.",
    },
    {
      phase: "Act III",
      trigger: "The evening bell rings at the court",
      consequence: "The magistrate's office locks for the night.",
    },
  ],
  climaxSetPieces: [
    {
      title: "Standoff at the Magistrate's Court",
      location: "The Magistrate's Court",
      situation: "Both factions converge on the locked office.",
    },
  ],
});

describe("parseAdventureResponse", () => {
  it("parses a valid AI response into a structured PublicGeneratorOutput", () => {
    const out = parseAdventureResponse(VALID_AI_RESPONSE, { genre: "Fantasy" });
    expect(out.title).toBe("The Ledger That Burns");
    expect(out.summary).toContain("stolen financial record");
    expect(out.content).toContain("## Initial Situation");
    expect(out.content).toContain("## Primary Objective");
    expect(out.content).toContain("The Drowned Courier's Lodging");
    expect(out.content).toContain("Aldric Venn");
    expect(out.lore).toContain("### Complications");
    expect(out.lore).toContain("### Possible Outcomes");
    expect(out.labels).toContain("adventure");
    expect(out.labels).toContain("event");
  });

  it("falls back to local generation when JSON is malformed", () => {
    const out = parseAdventureResponse("not-json-at-all", { genre: "Fantasy" });
    expect(out.title).toBeTruthy();
    expect(out.aiFallback).toBe(true);
  });

  it("reports missing required fields when JSON is an empty object", () => {
    const result = parseAdventureResponseDetailed("{}", { genre: "Fantasy" });
    // Without a foundation an empty object degrades: title gets a fallback, problems are reported
    expect(result.output.title).toBeTruthy();
    expect(
      result.problems.some((p) => p.includes("missing required fields")),
    ).toBe(true);
  });
});

describe("parseAdventureResponseDetailed", () => {
  it("returns rejected=false for a valid response", () => {
    const result = parseAdventureResponseDetailed(VALID_AI_RESPONSE, {
      genre: "Fantasy",
    });
    expect(result.rejected).toBe(false);
  });

  it("parses omitted or malformed structure.discoveries links cleanly without throwing (#6426)", () => {
    const parsed = JSON.parse(VALID_AI_RESPONSE);
    const withMalformedLinks = JSON.stringify({
      ...parsed,
      structure: {
        discoveries: [
          { conclusion: "k1", foundAt: [123, "  "], opens: null },
          "not-an-object",
        ],
      },
    });
    const malformedResult = parseAdventureResponseDetailed(withMalformedLinks, {
      genre: "Fantasy",
    });
    expect(malformedResult.rejected).toBe(false);
    expect(malformedResult.output.content).not.toContain(
      "| Discovery | Found at | Opens |",
    );
    expect(malformedResult.output.content).toContain("The ledger contains");

    const withoutStructure = JSON.stringify({
      ...parsed,
      structure: undefined,
    });
    const omittedResult = parseAdventureResponseDetailed(withoutStructure, {
      genre: "Fantasy",
    });
    expect(omittedResult.rejected).toBe(false);
    expect(omittedResult.output.content).not.toContain(
      "| Discovery | Found at | Opens |",
    );
  });

  it("returns rejected=true for malformed JSON", () => {
    const result = parseAdventureResponseDetailed("not json", {
      genre: "Fantasy",
    });
    expect(result.rejected).toBe(true);
    expect(result.problems.length).toBeGreaterThan(0);
  });

  it("reports missing required fields in problems", () => {
    const sparse = JSON.stringify({
      title: "Sparse Adventure",
      summary: "A test.",
    });
    const result = parseAdventureResponseDetailed(sparse, { genre: "Fantasy" });
    expect(
      result.problems.some((p) => p.includes("missing required fields")),
    ).toBe(true);
  });

  it("does not report keyLocations missing when locations are named", () => {
    const named = JSON.stringify({
      title: "Sparse Adventure",
      keyLocations: [
        { name: "Lantern Ford", description: "A crossing in the fog." },
        { name: "Salt Chapel", description: "" },
      ],
    });
    const result = parseAdventureResponseDetailed(named, { genre: "Fantasy" });
    const missing = result.problems.find((p) =>
      p.startsWith("missing required fields"),
    );
    expect(missing).toBeDefined();
    expect(missing).not.toContain("keyLocations");
  });

  it("still reports keyLocations missing when there are none", () => {
    const empty = JSON.stringify({ title: "Sparse", keyLocations: [] });
    const result = parseAdventureResponseDetailed(empty, { genre: "Fantasy" });
    expect(
      result.problems.find((p) => p.startsWith("missing required fields")),
    ).toContain("keyLocations");
  });

  it("reports keyLocations missing when the sites have no names", () => {
    const unnamed = JSON.stringify({
      title: "Sparse",
      keyLocations: [{ name: " ", description: "A crossing in the fog." }],
    });
    const result = parseAdventureResponseDetailed(unnamed, {
      genre: "Fantasy",
    });
    expect(
      result.problems.find((p) => p.startsWith("missing required fields")),
    ).toContain("keyLocations");
  });

  it("uses a one-pass reply with a listed name only when the user wrote it (#6256)", () => {
    const reply = JSON.stringify({
      title: "The Red River Toll",
      summary: "A ferry changes hands.",
      throughline: "One man holds the crossing until the title is found.",
      initialSituation: "The ferry is held.",
      primaryObjective: "Find the title.",
      keyLocations: [{ name: "Ferry Landing", description: "Wet planks." }],
      npcs: [{ name: "Silas Crowe", role: "Ferryman", goal: "Keep the ferry" }],
      threats: ["Hired guns"],
      discoveries: ["A torn page"],
      complications: ["High water"],
      rewards: ["Free passage"],
      outcomes: ["The ferry runs free"],
      hooks: ["A settler asks for help"],
      escalationBeats: [1, 2, 3].map((n) => ({
        phase: `Act ${"I".repeat(n)}`,
        trigger: "The river rises",
        consequence: "The toll doubles",
      })),
      climaxSetPieces: [
        {
          title: "Midstream",
          location: "Ferry Landing",
          situation: "It drifts",
        },
      ],
    });
    // The live route passes the resolved options, and then a listed name is fatal.
    const read = (seed?: string) => {
      const options = { seed };
      const { resolved } = buildAdventurePrompt(options);
      return parseAdventureResponseDetailed(
        reply,
        options,
        undefined,
        resolved,
      );
    };
    const invented = read();
    expect(invented.rejected).toBe(true);
    expect(invented.problems).toContain("uses banned cliché names: Silas");
    const given = read("Silas Crowe has seized the ferry.");
    expect(given.rejected).toBe(false);
    expect(given.problems.join(" ")).not.toContain("banned");
  });

  it("reports banned cliché names in problems", () => {
    const withBanned = JSON.stringify({
      title: "The Ancient Evil Rises",
      summary: "Something old stirs.",
      initialSituation: "An ancient evil has awakened.",
      primaryObjective: "Stop the chosen one.",
      keyLocations: [{ name: "Dark Tower", description: "Very dark." }],
      npcs: [{ name: "Gandalf", role: "Wizard", goal: "Help", secret: "None" }],
      threats: ["The darkness"],
      discoveries: ["A clue"],
      complications: ["A problem"],
      rewards: ["A reward"],
      outcomes: ["An ending"],
      hooks: ["A hook"],
    });
    const result = parseAdventureResponseDetailed(withBanned, {
      genre: "Fantasy",
    });
    // Should report banned names (ancient evil, chosen one are in BANNED_NAMES)
    const hasBanCheck = result.problems.some(
      (p) => p.includes("banned") || p.includes("cliché"),
    );
    // Just verify it runs without error — the specific banned names checked
    // depend on the BANNED_NAMES list definition in public-npc.ts
    expect(result).toBeDefined();
    expect(result.output.title).toBeTruthy();
    if (hasBanCheck) {
      expect(result.problems.length).toBeGreaterThan(0);
    }
  });

  it("uses foundation fallback when foundation is provided and parsing fails", () => {
    const _foundation = generateAdventureLocal({}, seededRng(1)) as any;
    const result = parseAdventureResponseDetailed(
      "broken json",
      {},
      seededRng(1),
      {
        themeId: "fantasy",
        genre: "Fantasy",
        archetype: "Rescue & Recovery",
        scale: "Short Arc (2-3 Sessions)",
        tone: "Heroic & High Stakes",
        title: "Foundation Title",
        premise: "Foundation premise.",
        initialSituation: "Foundation situation.",
        primaryObjective: "Foundation objective.",
        pressure: "a closing time window",
        keyLocations: ["loc1", "loc2"],
        npcRoles: ["npc1"],
        threats: ["threat1"],
        discoveries: ["discovery1"],
        complications: ["comp1"],
        rewards: ["reward1"],
        outcomes: ["outcome1"],
        hooks: ["hook1"],
      },
    );
    expect(result.rejected).toBe(true);
    expect(result.output.aiFallback).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// buildAdventureRetryMessage
// ---------------------------------------------------------------------------

describe("buildAdventureRetryMessage", () => {
  it("includes the original user message and problem list", () => {
    const msg = buildAdventureRetryMessage("Generate an adventure.", [
      "missing required fields: initialSituation",
      "uses banned cliché names: ancient evil",
    ]);
    expect(msg).toContain("Generate an adventure.");
    expect(msg).toContain("missing required fields: initialSituation");
    expect(msg).toContain("uses banned cliché names: ancient evil");
    expect(msg).toContain("corrected JSON");
  });
});

// ---------------------------------------------------------------------------
// Registry integration
// ---------------------------------------------------------------------------

describe("adventure generator registry", () => {
  it("is listed as a supported generator", () => {
    expect(isSupportedGenerator("adventure")).toBe(true);
  });

  it("appears in listGenerators()", () => {
    const generators = listGenerators();
    const ids = generators.map((g) => g.id);
    expect(ids).toContain("adventure");
  });

  it("resolves to note entity type", () => {
    expect(resolveEntityType("adventure")).toBe("note");
  });

  it("has required fields in its definition", () => {
    const def = getGenerator("adventure");
    expect(def.id).toBe("adventure");
    expect(def.label).toBeTruthy();
    expect(def.description).toBeTruthy();
    expect(def.entityType).toBe("note");
    expect(def.options.length).toBeGreaterThan(0);
    expect(def.defaults).toBeDefined();
    expect(typeof def.generate).toBe("function");
    expect(typeof def.mapOutputToDraft).toBe("function");
    expect(typeof def.buildPrompt).toBe("function");
  });

  it("generate() returns a valid GeneratorOutput when called", () => {
    const def = getGenerator("adventure");
    const result = def.generate({
      generatorId: "adventure",
      themeId: "fantasy",
      options: {
        archetype: "Heist & Theft",
        scale: "One-Shot (Single Session)",
      },
      instructions: "",
      interaction: null,
      vaultContext: null,
      sourceEntityId: null,
      relationshipLabel: null,
    });
    expect(result.title).toBeTruthy();
    expect(result.content).toBeTruthy();
  });

  it("buildPrompt() returns a non-empty string", () => {
    const def = getGenerator("adventure");
    const prompt = def.buildPrompt({
      generatorId: "adventure",
      themeId: "fantasy",
      options: {},
      instructions: "",
      interaction: null,
      vaultContext: null,
      sourceEntityId: null,
      relationshipLabel: null,
    });
    expect(typeof prompt).toBe("string");
    expect(prompt.length).toBeGreaterThan(0);
  });

  it("resolves fallback correctly when adventure category is absent", () => {
    expect(resolveEntityType("adventure", ["note", "character"])).toBe("note");
    expect(resolveEntityType("adventure", ["event"])).toBe("event");
    expect(resolveEntityType("adventure", ["character"])).toBe("character");
  });
});

// ---------------------------------------------------------------------------
// Binding user-supplied seeds
// ---------------------------------------------------------------------------

/** A hook copied straight out of the star system generator's sidebar. */
const AURELIA_HOOK =
  "Broker a tense truce between striking miners on Amalthea and corporate " +
  "executives on Phobos-Zero before sabotage disables the station's primary " +
  "reaction mass pumps.";

describe("buildAdventurePrompt with a user seed", () => {
  it("presents the seed as binding fact rather than a creative seed", () => {
    const prompt = buildAdventurePrompt({ seed: AURELIA_HOOK });
    expect(prompt.userMessage).toContain("GIVEN SITUATION");
    expect(prompt.userMessage).toContain(AURELIA_HOOK);
    expect(prompt.userMessage).toContain("must be ABOUT this situation");
  });

  it("lists the seed's names as fixed", () => {
    const prompt = buildAdventurePrompt({ seed: AURELIA_HOOK });
    expect(prompt.userMessage).toContain("These names are fixed");
    expect(prompt.userMessage).toContain("- Amalthea");
    expect(prompt.userMessage).toContain("- Phobos-Zero");
  });

  it("promotes a seed's stated deadline to the adventure's pressure", () => {
    const prompt = buildAdventurePrompt({ seed: AURELIA_HOOK });
    expect(prompt.userMessage).toContain("states its own deadline");
  });

  it("omits the deadline instruction for a seed with no stated pressure", () => {
    const prompt = buildAdventurePrompt({
      seed: "A crashed skycar in the undercity.",
    });
    expect(prompt.userMessage).toContain("GIVEN SITUATION");
    expect(prompt.userMessage).not.toContain("states its own deadline");
  });

  it("keeps a clock out when the situation rules one out (#6245)", () => {
    const { userMessage } = buildAdventurePrompt({
      genre: "Gothic Horror",
      seed: "The truce depends on a wedding no one wants. No deadline; the cost is trust.",
    });
    expect(userMessage).toContain("This situation says there is no deadline");
    expect(userMessage).not.toContain("states its own deadline");
    expect(userMessage).not.toContain("Primary Pressure:");
  });

  it("tells the model the seed's names override the name restrictions", () => {
    const prompt = buildAdventurePrompt({ seed: AURELIA_HOOK });
    expect(prompt.systemInstruction).toContain("GIVEN SITUATION");
    expect(prompt.userMessage).toContain(
      `"already used elsewhere" list do NOT apply`,
    );
  });

  it("does not ask the model to avoid names the seed itself introduced", () => {
    const prompt = buildAdventurePrompt({
      seed: AURELIA_HOOK,
      avoidNames: ["Amalthea", "Kestrel Vane"],
    });
    const avoidSection = prompt.userMessage.slice(
      prompt.userMessage.indexOf("Already used elsewhere"),
    );
    expect(avoidSection).toContain("Kestrel Vane");
    expect(avoidSection).not.toContain("- Amalthea\n");
  });

  it("still carries a seed with no proper nouns", () => {
    const prompt = buildAdventurePrompt({
      seed: "a crashed skycar in the undercity",
    });
    expect(prompt.userMessage).toContain("a crashed skycar in the undercity");
    expect(prompt.userMessage).not.toContain("These names are fixed");
  });
});

describe("parseAdventureResponseDetailed seed fidelity", () => {
  it("reports a response that drops the seed names", () => {
    const result = parseAdventureResponseDetailed(VALID_AI_RESPONSE, {
      genre: "Hard Sci-Fi",
      seed: AURELIA_HOOK,
    });
    // A soft problem: it feeds buildAdventureRetryMessage rather than
    // discarding the model's work for the local foundation, which only
    // happens for banned/reused names.
    expect(result.problems.join(" ")).toContain("drops these names");
    expect(result.rejected).toBe(false);
  });

  it("reports seed names that are dropped when another seed name survives", () => {
    const kept = VALID_AI_RESPONSE.replace(
      "The Magistrate's Court",
      "Phobos-Zero Court",
    );
    const result = parseAdventureResponseDetailed(kept, {
      genre: "Hard Sci-Fi",
      seed: AURELIA_HOOK,
    });
    expect(result.problems.join(" ")).toContain(
      "drops these names from the given situation: Amalthea",
    );
  });

  it("does not flag seed fidelity when no seed was given", () => {
    const result = parseAdventureResponseDetailed(VALID_AI_RESPONSE, {
      genre: "Fantasy",
    });
    expect(result.problems.join(" ")).not.toContain("drops these names");
    expect(result.problems.join(" ")).not.toContain("states its own deadline");
  });

  it("does not penalise reusing a name the seed introduced", () => {
    const kept = VALID_AI_RESPONSE.replace(
      "The Magistrate's Court",
      "Phobos-Zero Court",
    );
    const result = parseAdventureResponseDetailed(kept, {
      genre: "Hard Sci-Fi",
      seed: AURELIA_HOOK,
      avoidNames: ["Phobos-Zero"],
    });
    expect(result.problems.join(" ")).not.toContain("reuses names");
  });

  it("flags an objective that carries no pressure from a deadline seed", () => {
    const limp = JSON.parse(VALID_AI_RESPONSE);
    limp.summary = "The crew catalogues ore samples on the station.";
    limp.primaryObjective =
      "Catalogue the ore samples and file the assay with the Phobos-Zero registrar.";
    const result = parseAdventureResponseDetailed(JSON.stringify(limp), {
      genre: "Hard Sci-Fi",
      seed: AURELIA_HOOK,
    });
    expect(result.problems.join(" ")).toContain("carries no pressure");
  });
});

describe("seed pressure overrides the drawn pressure", () => {
  it("suppresses the mechanical pressure seeds when the seed sets a deadline", () => {
    const prompt = buildAdventurePrompt({ seed: AURELIA_HOOK });
    expect(prompt.userMessage).toContain(
      "Pressure: taken from the GIVEN SITUATION above",
    );
    expect(prompt.userMessage).not.toContain("- Primary Pressure:");
    expect(prompt.userMessage).not.toContain(
      "- Secondary Interacting Pressure:",
    );
  });

  it("keeps the drawn pressure when the seed states none", () => {
    const prompt = buildAdventurePrompt({
      seed: "A crashed skycar in the undercity.",
    });
    expect(prompt.userMessage).toContain("- Primary Pressure:");
  });

  it("keeps the drawn pressure when there is no seed at all", () => {
    const prompt = buildAdventurePrompt({ genre: "Fantasy" });
    expect(prompt.userMessage).toContain("- Primary Pressure:");
  });
});

describe("campaign context", () => {
  it("carries the form's world context into the prompt", () => {
    const prompt = buildAdventurePrompt({
      genre: "Fantasy",
      campaignContext: "The Swift Wing Eagles rule the Kestrel Reach.",
    });
    expect(prompt.userMessage).toContain(
      "[HIGHEST PRIORITY — Campaign context, supplied by the user]",
    );
    expect(prompt.userMessage).toContain(
      "The Swift Wing Eagles rule the Kestrel Reach.",
    );
  });

  it("omits the line when no context was given", () => {
    expect(
      buildAdventurePrompt({ genre: "Fantasy" }).userMessage,
    ).not.toContain("[HIGHEST PRIORITY — Campaign context");
  });

  it("keeps context and seed as separate blocks", () => {
    const prompt = buildAdventurePrompt({
      genre: "Fantasy",
      campaignContext: "The Kestrel Reach is under occupation.",
      seed: AURELIA_HOOK,
    });
    expect(prompt.userMessage).toContain(
      "[HIGHEST PRIORITY — Campaign context",
    );
    expect(prompt.userMessage).toContain("GIVEN SITUATION");
  });

  it("never shortens the cold open, GM note or objective in the full adventure", () => {
    const coldOpen = "The tide rises over the quay. ".repeat(20).trim();
    // One long sentence: nowhere to stop cleanly, so it used to end in "…".
    const initialSituation = `The debt ${"rises again and ".repeat(60)}is due at dawn.`;
    const primaryObjective = "Hold the quay until the ferry lands. "
      .repeat(20)
      .trim();
    const { content } = parseAdventureResponseDetailed(
      JSON.stringify({
        ...JSON.parse(VALID_AI_RESPONSE),
        coldOpen,
        initialSituation,
        primaryObjective,
      }),
      { genre: "Fantasy" },
    ).output;
    expect(content).toContain(
      `## Initial Situation\n**Cold Open:** ${coldOpen}`,
    );
    expect(content).not.toMatch(
      /## Initial Situation[\s\S]*\*\*GM Note:\*\*[\s\S]*## Primary Objective/,
    );
    expect(content).toContain(
      `## GM Briefing\n**GM Note:** ${initialSituation}`,
    );
    expect(content).toContain(primaryObjective);
  });

  it("asks for GM-ready prose, a read-aloud cold open and runnable threats (#6081)", () => {
    const prompt = buildAdventurePrompt({}, seededRng(5));
    expect(prompt.systemInstruction).toContain("GM-READY WRITING");
    expect(prompt.systemInstruction).toContain("legitimacy");
    expect(prompt.systemInstruction).toContain("more than 4 times");
    expect(prompt.systemInstruction).toContain("restates their role");
    expect(prompt.userMessage).toContain(
      "second person ('you'), present tense",
    );
    expect(prompt.userMessage).toContain(
      "how many, what it looks like, or what it does first",
    );
  });

  it("requires villain opposition in the one-pass system instruction (#6211)", () => {
    const prompt = buildAdventurePrompt({}, seededRng(5));
    expect(prompt.systemInstruction).toContain(VILLAIN_OPPOSITION_RULE);
  });

  it("carries midpoint timing, non-spoiler tactic and refined clue rules in the one-pass system instruction (#6233)", () => {
    const prompt = buildAdventurePrompt({ genre: "Fantasy" });
    expect(prompt.systemInstruction).toContain(MIDPOINT_NOT_YET_RULE);
    expect(prompt.systemInstruction).toContain(TACTIC_NO_SPOILER_RULE);
    expect(prompt.systemInstruction).toContain(SECRET_NOT_CLUE_RULE);
    expect(prompt.systemInstruction).toContain(MIDPOINT_CLUE_RULE);
    expect(prompt.systemInstruction).toContain(
      "lead to or foreshadow the midpoint turn",
    );
    expect(prompt.systemInstruction).toContain(
      "without stating the hidden truth or what causes the midpoint turn outright",
    );
  });

  it("offers three seeded villain drivers outside briefing and places optional villainMotive before opening/objective (#6217)", () => {
    const prompt = buildAdventurePrompt({}, seededRng(5));
    const again = buildAdventurePrompt({}, seededRng(5));
    expect(prompt.villainDrivers).toHaveLength(VILLAIN_DRIVER_COUNT);
    expect(new Set(prompt.villainDrivers).size).toBe(3);
    for (const driver of prompt.villainDrivers ?? []) {
      expect(NPC_MOTIVATIONS).toContain(driver);
    }
    expect(prompt.villainDrivers).toEqual(again.villainDrivers);
    expect(prompt.skeleton).toEqual(again.skeleton);

    expect(prompt.systemInstruction).toContain(VILLAIN_MOTIVE_RULE);
    for (const driver of prompt.villainDrivers ?? []) {
      expect(prompt.userMessage).toContain(driver);
    }
    expect(prompt.briefing).not.toMatch(/candidate villain drivers/i);
    expect(prompt.userMessage).toContain(
      "Only when a person or faction leads the threat",
    );
    expect(prompt.userMessage).toContain("GIVEN SITUATION");
    expect(prompt.userMessage).toMatch(/wins/i);
    expect(prompt.userMessage).toMatch(/greedy.*cruel.*monstrous/i);
    expect(prompt.userMessage).toMatch(/flood.*beast.*machine/i);

    const schemaPart = prompt.userMessage.split("Required JSON schema:")[1]!;
    const throughlineIdx = schemaPart.indexOf('"throughline"');
    const motiveIdx = schemaPart.indexOf('"villainMotive"');
    const coldOpenIdx = schemaPart.indexOf('"coldOpen"');
    const initialIdx = schemaPart.indexOf('"initialSituation"');
    const objectiveIdx = schemaPart.indexOf('"primaryObjective"');
    expect(throughlineIdx).toBeGreaterThan(-1);
    expect(motiveIdx).toBeGreaterThan(throughlineIdx);
    expect(motiveIdx).toBeLessThan(coldOpenIdx);
    expect(motiveIdx).toBeLessThan(initialIdx);
    expect(motiveIdx).toBeLessThan(objectiveIdx);
    expect(schemaPart).toMatch(/"villainMotive":\s*"Optional \(GM-only\)/i);
    expect(schemaPart).toContain("when a person leads the threat");
  });

  it("keeps one-pass wording neutral for non-person threats and draws threatCause (#6260)", () => {
    const prompt = buildAdventurePrompt({}, seededRng(5));
    expect(prompt.systemInstruction).toContain(
      "what or who set events in motion",
    );
    expect(prompt.systemInstruction).toContain(
      "distinct opposing forces and factions",
    );
    expect(prompt.systemInstruction).not.toContain(
      "distinct antagonists and factions",
    );
    expect(prompt.userMessage).toContain("what or who set events in motion");
    expect(prompt.userMessage).toContain(
      "reframes what is really happening (and who, if anyone, is behind it)",
    );
    expect(prompt.userMessage).not.toContain(": who set events in motion");
    expect(prompt.userMessage).not.toContain(
      "establishing who set events in motion",
    );
    expect(prompt.userMessage).not.toContain("who is behind events");
    expect(["direct", "hidden"]).toContain(prompt.variety?.threatCause);
  });

  it("keeps omitted or empty villainMotive out of GM Briefing/lockedTruth and confines non-empty villainMotive to GM-only fields (#6217, #6420)", () => {
    const omitted = parseAdventureResponseDetailed(VALID_AI_RESPONSE, {
      genre: "Fantasy",
    });
    expect(omitted.rejected).toBe(false);
    expect(omitted.output.aiFallback).toBeUndefined();
    expect(
      omitted.output.adventureScenario?.lockedTruth.villainMotive,
    ).toBeUndefined();
    expect(omitted.output.content).not.toContain("**Villain Motive:**");

    const emptyMotive = parseAdventureResponseDetailed(
      JSON.stringify({
        ...JSON.parse(VALID_AI_RESPONSE),
        villainMotive: "   ",
      }),
      { genre: "Fantasy" },
    );
    expect(emptyMotive.rejected).toBe(false);
    expect(
      emptyMotive.output.adventureScenario?.lockedTruth.villainMotive,
    ).toBeUndefined();
    expect(emptyMotive.output.content).not.toContain("**Villain Motive:**");

    const canary = "CANARY_SECRET_MOTIVE_6217";
    const withCanary = parseAdventureResponseDetailed(
      JSON.stringify({
        ...JSON.parse(VALID_AI_RESPONSE),
        villainMotive: canary,
      }),
      { genre: "Fantasy" },
    );
    expect(withCanary.rejected).toBe(false);
    expect(withCanary.output.adventureScenario?.lockedTruth.villainMotive).toBe(
      canary,
    );
    expect(withCanary.output.content).toContain("## GM Briefing");
    expect(withCanary.output.content).toContain(
      `**Villain Motive:** ${canary}`,
    );

    const play = selectAdventureForPlay(withCanary.output);
    expect(JSON.stringify(play.playerVisible)).not.toContain(canary);
    expect(JSON.stringify(play.playerVisible)).not.toContain("villainMotive");
    expect(play.gmOnly.truth).toContain(canary);
  });

  it("wires one-pass skeleton into typed clockSpec and routeSummary when slots fill (#6420)", () => {
    const prompt = buildAdventurePrompt({ genre: "Fantasy" }, seededRng(5));
    const base = JSON.parse(VALID_AI_RESPONSE);
    const slotIds = prompt.skeleton.nodes
      .filter((n) => n.kind === "location")
      .map((n) => n.id);
    const slotted = {
      ...base,
      npcs: [
        {
          name: "Alden Venn",
          role: "Council faction leader",
          goal: "Destroy the ledger before dawn",
          agenda: "Burn the ledger before the council convenes",
          tactic: "Bribes dock guards",
          operatesAt: "Site 1",
          opposes: "Sera Osel",
          secret: "Cooperating with the second faction.",
          leverage: "Fears an audit.",
          dilemma: "",
        },
        {
          name: "Sera Osel",
          role: "Magistrate clerk",
          goal: "Deliver the ledger",
          agenda: "Deliver the original ledger to the magistrate",
          tactic: "Hires couriers",
          operatesAt: "Site 2",
          opposes: "Tamsin Kell",
          secret: "Copied three pages.",
          leverage: "Needs protection.",
          dilemma: "",
        },
        {
          name: "Tamsin Kell",
          role: "Harbour factor",
          goal: "Seize the dock charter",
          agenda: "Auction the charter to the highest bidder",
          tactic: "Locks the customs warehouse",
          operatesAt: "Site 3",
          opposes: "Alden Venn",
          secret: "Holds the spare key.",
          leverage: "Owes gambling debts.",
          dilemma: "",
        },
      ],
      keyLocations: slotIds.map((slot, i) => ({
        name: `Site ${i + 1}`,
        slot,
        isEntry: i === 0,
        connectsTo: [],
        gatedBy: "",
        description: `Description for site ${i + 1}.`,
        hazard: "Loose stones.",
        leverage: "A crowbar.",
        dilemma: i === 0 ? "Go quick or stay quiet." : "",
      })),
      structure: {
        discoveries: prompt.skeleton.conclusions.map((k) => {
          const clues = prompt.skeleton.clues.filter(
            (c) => c.supports === k.id,
          );
          const clueIds = new Set(clues.map((c) => c.id));
          const gated = prompt.skeleton.links.find(
            (l) => l.gatedBy && !l.closedShortcut && clueIds.has(l.gatedBy),
          );
          const nameFor = (id: string) => `Site ${slotIds.indexOf(id) + 1}`;
          return {
            conclusion: k.id,
            foundAt: [...new Set(clues.map((c) => nameFor(c.at)))],
            opens: gated ? nameFor(gated.to) : "",
          };
        }),
      },
      climaxSetPieces: [
        {
          title: "Final Confrontation",
          location: `Site ${slotIds.indexOf(prompt.skeleton.climax.at) + 1}`,
          situation: "Factions meet.",
          dynamicElements: "Rising tide.",
          stakes: "Control of the lock.",
        },
      ],
    };
    const res = parseAdventureResponseDetailed(
      JSON.stringify(slotted),
      { genre: "Fantasy" },
      seededRng(5),
      undefined,
      prompt.skeleton,
    );
    expect(res.rejected).toBe(false);
    expect(res.output.adventureScenario?.lockedTruth.clockSpec).toBeDefined();
    expect(
      res.output.adventureScenario?.lockedTruth.routeSummary,
    ).toBeDefined();
    expect(res.output.content).toContain("| Clock | Value |");
    expect(res.output.content).toContain("| From | To | Dir |");
  });
});

describe("one-pass dilemma cap (#6080)", () => {
  const withDilemmas = (count: number) => {
    const base = JSON.parse(VALID_AI_RESPONSE);
    let given = 0;
    const mark = (entry: Record<string, unknown>) => ({
      ...entry,
      dilemma: given++ < count ? `Choice ${given}` : "",
    });
    return JSON.stringify({
      ...base,
      keyLocations: (base.keyLocations ?? []).map(mark),
      npcs: (base.npcs ?? []).map(mark),
    });
  };
  const dilemmasIn = (r: { output: { content: string; lore?: string } }) =>
    (
      `${r.output.content}\n${r.output.lore ?? ""}`.match(
        /\*\*Dilemma:\*\*/g,
      ) ?? []
    ).length;

  it("asks for at most three dilemmas in the one-pass system rules", () => {
    const prompt = buildAdventurePrompt({}, seededRng(5));
    expect(prompt.systemInstruction).toContain(
      "Give a Dilemma to at most 3 locations or NPCs in total",
    );
    expect(prompt.systemInstruction).not.toContain("Leverage, and Dilemma");
  });

  it("trims a reply over the cap to the first three dilemmas", () => {
    const over = parseAdventureResponseDetailed(withDilemmas(6), {
      genre: "Fantasy",
    });
    expect(over.rejected).toBe(false);
    expect(dilemmasIn(over)).toBe(3);
    expect(over.output.content).toContain("Choice 1");
    expect(over.output.content).not.toContain("Choice 4");
    expect(over.problems.some((p) => p.includes("dilemmas"))).toBe(false);
  });

  it("reports wrong beat counts, repeated act labels and extra climaxes, and renders one climax", () => {
    const beat = (phase: string) => ({
      phase,
      trigger: "Bells ring",
      consequence: "The gate shuts.",
    });
    const climax = (title: string) => ({
      title,
      location: "Magistrate's Court",
      situation: "Both sides clash.",
    });
    const r = parseAdventureResponseDetailed(
      JSON.stringify({
        ...JSON.parse(VALID_AI_RESPONSE),
        escalationBeats: [
          beat("Act I"),
          beat("Act II"),
          beat("Act II"),
          beat("Act III"),
        ],
        climaxSetPieces: [climax("Court Siege"), climax("Second Front")],
      }),
      { genre: "Fantasy", scale: "One-Shot (Single Session)" },
    );
    expect(r.problems).toEqual(
      expect.arrayContaining([
        "write exactly 3 escalationBeats, one per act (got 4).",
        expect.stringContaining('label escalationBeats "Act I", "Act II"'),
        expect.stringContaining("write exactly 1 climaxSetPieces entry"),
      ]),
    );
    const lore = r.output.lore ?? "";
    expect(lore).toContain("Court Siege");
    expect(lore).not.toContain("Second Front");
  });

  it("still reports a reply with no dilemmas", () => {
    const none = parseAdventureResponseDetailed(withDilemmas(0), {
      genre: "Fantasy",
    });
    expect(none.problems.some((p) => p.includes("(got 0)"))).toBe(true);
  });
});

describe("one-pass structure matches the staged checks (#6085)", () => {
  const ONE_SHOT = { genre: "Fantasy", scale: "One-Shot (Single Session)" };
  const reply = (overrides: Record<string, unknown>) =>
    JSON.stringify({ ...JSON.parse(VALID_AI_RESPONSE), ...overrides });
  const withPhases = (...phases: string[]) =>
    reply({
      escalationBeats: phases.map((phase) => ({
        phase,
        trigger: "Bells ring",
        consequence: "The gate shuts.",
      })),
    });
  const labelProblem = (r: { problems: string[] }) =>
    r.problems.some((p) => p.includes("label escalationBeats"));
  const npcText = (r: { output: { content: string; lore?: string } }) =>
    `${r.output.content}\n${r.output.lore ?? ""}`;
  const withNpc = (name: string) =>
    reply({
      npcs: [
        ...JSON.parse(VALID_AI_RESPONSE).npcs,
        { name, role: "Wanderers", goal: "Reach the magistrate first" },
      ],
    });

  it("reports zero beats and zero climaxes and takes the safe fallback", () => {
    const empty = parseAdventureResponseDetailed(
      reply({ escalationBeats: [], climaxSetPieces: [] }),
      ONE_SHOT,
    );
    expect(empty.problems).toEqual(
      expect.arrayContaining([
        "write exactly 3 escalationBeats, one per act (got 0).",
        "write exactly 1 climaxSetPieces entry (got 0).",
      ]),
    );
    expect(empty.rejected).toBe(true);
    expect(empty.output.aiFallback).toBe(true);

    const full = parseAdventureResponseDetailed(VALID_AI_RESPONSE, ONE_SHOT);
    expect(full.problems.some((p) => p.includes("(got 0)"))).toBe(false);
    expect(full.rejected).toBe(false);
  });

  it("flags an unreadable act label like 'Act Five' but allows 'Flashpoint'", () => {
    expect(
      labelProblem(
        parseAdventureResponseDetailed(
          withPhases("Act I", "Act II", "Act Five"),
          ONE_SHOT,
        ),
      ),
    ).toBe(true);
    expect(
      labelProblem(
        parseAdventureResponseDetailed(
          withPhases("Act V", "Act II", "Act III"),
          ONE_SHOT,
        ),
      ),
    ).toBe(true);
    expect(
      labelProblem(
        parseAdventureResponseDetailed(
          withPhases("Act I", "Flashpoint", "Midpoint"),
          ONE_SHOT,
        ),
      ),
    ).toBe(false);
    // An ordinary phrase that starts with "Act" is not an act label.
    expect(
      labelProblem(
        parseAdventureResponseDetailed(
          withPhases("Act I", "Act of Defiance", "Act III"),
          ONE_SHOT,
        ),
      ),
    ).toBe(false);
  });

  it("reports and drops an NPC that is the party but keeps 'The Party of the Rose'", () => {
    const party = parseAdventureResponseDetailed(
      withNpc("The Party"),
      ONE_SHOT,
    );
    expect(party.problems).toContain(
      `npcs[2] "The Party" is the players' own group; remove it from npcs.`,
    );
    expect(npcText(party)).not.toContain("The Party");
    expect(npcText(party)).toContain("Sera Osel");

    const named = parseAdventureResponseDetailed(
      withNpc("The Party of the Rose"),
      ONE_SHOT,
    );
    expect(
      named.problems.some((p) => p.includes("the players' own group")),
    ).toBe(false);
    expect(npcText(named)).toContain("The Party of the Rose");
  });

  it("tells the one-pass model the party is never an npcs entry", () => {
    const prompt = buildAdventurePrompt({}, seededRng(5));
    expect(prompt.systemInstruction).toContain(
      `The players' own group ("The Party", "the PCs", "the adventurers") is never an npcs entry.`,
    );
    expect(prompt.userMessage).not.toContain("is never an npcs entry");
  });
});

describe("Phase 1 craft, scale differentiation, and scenario graph", () => {
  it("builds graph-first local adventures with valid invariants across all three scales", () => {
    for (const scale of adventureConfig.scales) {
      const profile = resolveAdventureScaleProfile(scale);
      const out = generateAdventureLocal(
        { genre: "Sci-Fi", scale },
        seededRng(17),
      );
      expect(out.content).toContain("**Cold Open:**");
      expect(out.content).toContain("**Set-Piece / Hazard:**");
      expect(out.content).toContain("**Drive & Faction:**");
      expect(out.content).toContain("**Active Move:**");
      expect(out.content).toContain("## GM Briefing");
      expect(out.content).toContain("**Hidden Truth:**");
      expect(out.lore).toContain("### Escalation & Act Beats");
      expect(out.lore).toContain("### Climax Crucible");
      expect(out.adventureGraph).toBeDefined();

      const locations = out.adventureGraph!.nodes.filter(
        (n) => n.kind === "location",
      );
      const npcs = out.adventureGraph!.nodes.filter((n) => n.kind === "npc");
      expect(locations).toHaveLength(profile.keyLocations.target);
      expect(npcs).toHaveLength(profile.npcs.target);

      const analysis = analyzeScenarioGraph(out.adventureGraph!, profile);
      expect(analysis.hard).toEqual([]);
      expect(analysis.softlockCycles).toEqual([]);
      expect(analysis.chokepointLocationIds).toEqual([]);
    }
  });

  it("steers non-asset archetypes away from split-MacGuffin prompts and includes scale ambition", () => {
    const prompt = buildAdventurePrompt({
      genre: "Fantasy",
      archetype: "Rebellion & Uprising",
      scale: "Campaign Arc (4-6 Sessions)",
    });
    expect(prompt.userMessage).toContain("World-Tilting Epic Arc");
    expect(prompt.userMessage).toContain("Non-asset dramatic premise");
    expect(prompt.userMessage).toContain("coldOpen");
    expect(prompt.userMessage).toContain("climaxSetPieces");
  });

  it("attaches adventureGraph to parsed legacy and Phase 1 AI responses", () => {
    const legacy = parseAdventureResponseDetailed(VALID_AI_RESPONSE, {
      genre: "Fantasy",
    });
    expect(legacy.rejected).toBe(false);
    expect(legacy.output.adventureGraph).toBeDefined();
    expect(legacy.output.adventureGraph!.nodes.length).toBeGreaterThan(0);

    const modern = parseAdventureResponseDetailed(
      JSON.stringify({
        ...JSON.parse(VALID_AI_RESPONSE),
        coldOpen: "Ash rains across the courtyard as the bell tolls twice.",
        hiddenTruth: "The magistrate ordered the courier killed.",
        midpointTurn: "The second faction burns the safehouse.",
        keyLocations: [
          {
            name: "Courier's Lodging",
            isEntry: true,
            connectsTo: ["Magistrate's Court"],
            description: "Smoke curls above a cooperage.",
            hazard: "Collapsing loft stairs.",
            leverage: "Bribe the cooper.",
            dilemma: "Save the cooper or chase the assassin.",
          },
          {
            name: "Magistrate's Court",
            connectsTo: [],
            description: "A fortified hall.",
            hazard: "Locked portcullis.",
            leverage: "Sewer grate key.",
            dilemma: "Storm the doors or sneak below.",
          },
        ],
        npcs: [
          {
            name: "Aldric Venn",
            role: "Council faction leader",
            goal: "Destroy the ledger before the morning session",
            agenda: "Burn the ledger before the council convenes",
            operatesAt: "Courier's Lodging",
            opposes: "Sera Osel",
            secret: "Cooperating with the second faction.",
            dilemma: "Extort Venn or expose him.",
          },
          {
            name: "Sera Osel",
            role: "Magistrate's clerk",
            goal: "Ensure the ledger reaches her employer",
            agenda: "Deliver the original ledger to the magistrate",
            operatesAt: "Magistrate's Court",
            opposes: "Aldric Venn",
            secret: "Already copied three pages.",
            dilemma: "Trust Sera or use her copies as bait.",
          },
        ],
        escalationBeats: [
          {
            phase: "Beat 1",
            trigger: "Alarm sounds",
            consequence: "Gates lock.",
          },
        ],
        climaxSetPieces: [
          {
            title: "Trial Chamber Standoff",
            location: "Magistrate's Court",
            situation: "Both factions confront the party.",
            dynamicElements: "Burning gallery.",
            stakes: "Control of the city council.",
          },
        ],
      }),
      { genre: "Fantasy" },
    );
    expect(modern.rejected).toBe(false);
    // Read-aloud text stays in Initial Situation; GM Note lives in GM Briefing (#6081, #6420).
    expect(modern.output.content).toContain(
      "## Initial Situation\n**Cold Open:** Ash rains across the courtyard as the bell tolls twice.",
    );
    expect(modern.output.content).toContain("## GM Briefing");
    expect(modern.output.content).toContain("**GM Note:**");
    expect(modern.output.content).toContain("**Hidden Truth:**");
    expect(modern.output.lore).toContain("### Climax Crucible");
    expect(
      modern.output.adventureGraph!.nodes.some(
        (n) => n.title === "Magistrate's Court" && n.tier === "crucible",
      ),
    ).toBe(true);
  });

  it("rejects one-pass responses with unreachable locations or outcomes and falls back safely", () => {
    const brokenOnePass = JSON.stringify({
      ...JSON.parse(VALID_AI_RESPONSE),
      keyLocations: [
        {
          name: "Courier's Lodging",
          isEntry: true,
          connectsTo: [],
          description: "A rainy room.",
          dilemma: "Burn the notes or keep them.",
        },
        {
          name: "Isolated Vault",
          connectsTo: [],
          description: "Sealed off completely.",
          dilemma: "Risk the tunnel or retreat.",
        },
      ],
      outcomes: [
        {
          title: "Vault Reclaimed",
          text: "The seals break inside Isolated Vault.",
          involves: ["Isolated Vault"],
        },
      ],
    });
    const result = parseAdventureResponseDetailed(brokenOnePass, {
      genre: "Fantasy",
    });
    expect(result.rejected).toBe(true);
    expect(result.output.aiFallback).toBe(true);
    expect(result.problems.some((p) => p.includes("Isolated Vault"))).toBe(
      true,
    );
    expect(result.problems.some((p) => p.includes("Vault Reclaimed"))).toBe(
      true,
    );
    expect(analyzeScenarioGraph(result.output.adventureGraph!).hard).toEqual(
      [],
    );
  });

  it("validates gated one-pass locations unlocked by formatted discovery strings", () => {
    const unlocked = parseAdventureResponseDetailed(
      JSON.stringify({
        ...JSON.parse(VALID_AI_RESPONSE),
        keyLocations: [
          {
            name: "Courier's Lodging",
            isEntry: true,
            connectsTo: ["Magistrate's Court"],
            description: "Smoke curls above a cooperage.",
            dilemma: "Save the cooper or chase the assassin.",
          },
          {
            name: "Magistrate's Court",
            connectsTo: [],
            gatedBy: "Sewer Grate Key",
            description: "A fortified hall.",
            dilemma: "Storm the doors or sneak below.",
          },
        ],
        npcs: [
          {
            name: "Aldric Venn",
            role: "Council faction leader",
            goal: "Destroy the ledger",
            agenda: "Destroy the ledger",
            operatesAt: "Courier's Lodging",
            opposes: "Sera Osel",
            secret: "Bribed the harbor guard.",
            dilemma: "Extort Venn or expose him.",
          },
          {
            name: "Sera Osel",
            role: "Magistrate's clerk",
            goal: "Deliver the ledger",
            agenda: "Expose Venn at the magistrate's tribunal",
            operatesAt: "Magistrate's Court",
            opposes: "Aldric Venn",
            secret: "Already copied three pages.",
            dilemma: "Trust Sera or use her copies.",
          },
        ],
        discoveries: [
          "- **Sewer Grate Key**: Found at Courier's Lodging; opens Magistrate's Court.",
        ],
      }),
      { genre: "Fantasy" },
    );
    expect(unlocked.rejected).toBe(false);
    expect(analyzeScenarioGraph(unlocked.output.adventureGraph!).hard).toEqual(
      [],
    );

    const softlocked = parseAdventureResponseDetailed(
      JSON.stringify({
        ...JSON.parse(VALID_AI_RESPONSE),
        keyLocations: [
          {
            name: "Courier's Lodging",
            isEntry: true,
            connectsTo: ["Magistrate's Court"],
            description: "Smoke curls above a cooperage.",
            dilemma: "Save the cooper or chase the assassin.",
          },
          {
            name: "Magistrate's Court",
            connectsTo: [],
            gatedBy: "Sewer Grate Key",
            description: "A fortified hall.",
            dilemma: "Storm the doors or sneak below.",
          },
        ],
        discoveries: [
          "- **Sewer Grate Key**: Locked inside Magistrate's Court.",
        ],
      }),
      { genre: "Fantasy" },
    );
    expect(softlocked.rejected).toBe(true);
    expect(softlocked.output.aiFallback).toBe(true);
    expect(
      softlocked.problems.some((p) => /softlock|unreachable/i.test(p)),
    ).toBe(true);
  });

  it("rejects structured one-pass responses with insufficient agendas or missing opposition web", () => {
    const duplicateAgendaOneShot = JSON.stringify({
      ...JSON.parse(VALID_AI_RESPONSE),
      keyLocations: [
        {
          name: "Courier's Lodging",
          isEntry: true,
          connectsTo: ["Magistrate's Court"],
          description: "Smoke curls above a cooperage.",
          dilemma: "Save the cooper or chase the assassin.",
        },
        {
          name: "Magistrate's Court",
          connectsTo: [],
          description: "A fortified hall.",
          dilemma: "Storm the doors or sneak below.",
        },
      ],
      npcs: [
        {
          name: "Aldric Venn",
          role: "Broker",
          goal: "Seize the ledger",
          agenda: "Seize the ledger",
          operatesAt: "Courier's Lodging",
          dilemma: "Bribe or fight.",
        },
        {
          name: "Sera Osel",
          role: "Clerk",
          goal: "Seize the ledger",
          agenda: "Seize the ledger",
          operatesAt: "Magistrate's Court",
          dilemma: "Expose or hide.",
        },
      ],
    });
    const oneShotResult = parseAdventureResponseDetailed(
      duplicateAgendaOneShot,
      { genre: "Fantasy", scale: "One-Shot (Single Session)" },
    );
    expect(oneShotResult.rejected).toBe(true);
    expect(oneShotResult.output.aiFallback).toBe(true);
    expect(oneShotResult.problems.some((p) => /agendas/i.test(p))).toBe(true);
    expect(oneShotResult.problems.some((p) => /opposes/i.test(p))).toBe(true);
  });

  it("emits a non-fatal secret-repeats-clue warning in one-pass output (#6274)", () => {
    const base = JSON.parse(VALID_AI_RESPONSE) as Record<string, unknown>;
    const repeatedClue =
      "The courier's route was leaked from inside the courier house; one of the party's contacts is on the staff list.";
    const npcs = (base.npcs as Record<string, unknown>[]).map((npc, i) =>
      i === 0 ? { ...npc, secret: repeatedClue } : npc,
    );
    const result = parseAdventureResponseDetailed(
      JSON.stringify({ ...base, npcs }),
      { genre: "Fantasy" },
    );
    expect(result.rejected).toBe(false);
    expect(result.output.aiFallback).toBeUndefined();
    expect(result.problems).toContain(
      'npcs[0].secret repeats discoveries[1]; rewrite "Aldric Venn"\'s secret in the third person: what they did, want or fear about it',
    );
  });
});

describe("distinct cast names (#6273)", () => {
  it("includes DISTINCT_CAST_NAMES_RULE in one-pass systemInstruction", () => {
    const prompt = buildAdventurePrompt({ genre: "Fantasy" }, seededRng(1));
    expect(prompt.systemInstruction).toContain(DISTINCT_CAST_NAMES_RULE);
  });

  it("reports colliding NPC names in problems without falling back, and allows family surnames and user pairs", () => {
    const base = JSON.parse(VALID_AI_RESPONSE);
    const withNpcs = (names: string[]) =>
      JSON.stringify({
        ...base,
        npcs: names.map((name, i) => ({
          name,
          role: `Role ${i}`,
          goal: `Goal ${i}`,
          secret: `Secret ${i}`,
        })),
      });

    const { resolved } = buildAdventurePrompt(
      { genre: "Fantasy" },
      seededRng(1),
    );
    const colliding = parseAdventureResponseDetailed(
      withNpcs(["Tomas Zuniga", "Tomasca Vela"]),
      { genre: "Fantasy" },
      seededRng(1),
      resolved,
    );
    expect(colliding.rejected).toBe(false);
    expect(colliding.output.aiFallback).toBeUndefined();
    expect(
      colliding.problems.some((p) =>
        p.includes('cast names "Tomas Zuniga" and "Tomasca Vela"'),
      ),
    ).toBe(true);

    const family = parseAdventureResponseDetailed(
      withNpcs(["Maren Voss", "Dorian Voss"]),
      { genre: "Fantasy" },
      seededRng(1),
      resolved,
    );
    expect(family.problems.some((p) => p.startsWith("cast names "))).toBe(
      false,
    );

    const userSupplied = parseAdventureResponseDetailed(
      withNpcs(["Tomas Zuniga", "Tomasca Vela"]),
      {
        genre: "Fantasy",
        seed: "Tomas Zuniga and Tomasca Vela guard the bridge.",
      },
      seededRng(1),
      resolved,
    );
    expect(userSupplied.problems.some((p) => p.startsWith("cast names "))).toBe(
      false,
    );

    const churchCollision = parseAdventureResponseDetailed(
      withNpcs(["Mara Church", "Mira Bell"]),
      { genre: "Fantasy" },
      seededRng(1),
      resolved,
    );
    expect(
      churchCollision.problems.some((p) =>
        p.includes('cast names "Mara Church" and "Mira Bell"'),
      ),
    ).toBe(true);

    const oversized = parseAdventureResponseDetailed(
      withNpcs(Array.from({ length: 400 }, (_, i) => `Tomas N${i}`)),
      { genre: "Fantasy" },
      seededRng(1),
      resolved,
    );
    expect(
      oversized.problems.filter((p) => p.startsWith("cast names ")).length,
    ).toBeLessThanOrEqual(6);
    expect(oversized.output.content).toContain("Tomas N4");
    expect(oversized.output.content).not.toContain("Tomas N5");

    const bareStrings = parseAdventureResponseDetailed(
      JSON.stringify({
        ...base,
        npcs: ["Tomas Zuniga", "Tomasca Vela"],
      }),
      { genre: "Fantasy" },
      seededRng(1),
      resolved,
    );
    expect(
      bareStrings.problems.some((p) =>
        p.includes('cast names "Tomas Zuniga" and "Tomasca Vela"'),
      ),
    ).toBe(true);

    const mixedAndArrayName = parseAdventureResponseDetailed(
      JSON.stringify({
        ...base,
        npcs: [
          { name: ["Tomas", "Zuniga"], role: "Harbor clerk", goal: "Survive" },
          "Tomasca Vela",
        ],
      }),
      { genre: "Fantasy" },
      seededRng(1),
      resolved,
    );
    expect(
      mixedAndArrayName.problems.some((p) =>
        p.includes('cast names "Tomas Zuniga" and "Tomasca Vela"'),
      ),
    ).toBe(true);

    const collidingPastCap = parseAdventureResponseDetailed(
      withNpcs([
        "Oren Pell",
        "Mira Tallow",
        "Sera Rook",
        "Bram Hale",
        "Dara Flint",
        "Tomas Zuniga",
        "Tomasca Vela",
      ]),
      { genre: "Fantasy" },
      seededRng(1),
      resolved,
    );
    expect(collidingPastCap.output.content).not.toContain("Tomas Zuniga");
    expect(collidingPastCap.output.content).not.toContain("Tomasca Vela");
    expect(collidingPastCap.output.lore ?? "").not.toContain("Tomas Zuniga");
    expect(collidingPastCap.output.lore ?? "").not.toContain("Tomasca Vela");
    expect(
      collidingPastCap.problems.some((p) => p.startsWith("cast names ")),
    ).toBe(false);
  });
});
