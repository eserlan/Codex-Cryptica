import { NEWS_SHEET_REPORTING_RULES } from "./news-sheet-reporting-rules";
import { describe, it, expect } from "vitest";
import {
  contextChain,
  rumourGroundingRule,
  getGenerator,
  getDefaultInstruction,
  isTitleBanned,
  isSupportedGenerator,
  listGenerators,
  resolveEntityType,
  GENERATOR_ENTITY_TYPE,
  SYSTEM_INSTRUCTION,
  councilVotePathsPrompt,
  councilVoteFoundationRepairPrompt,
  councilVotePathsRepairPrompt,
} from "./campaign-generator-registry";
import {
  type GeneratorRunRequest,
  type GeneratorVaultContext,
  SUPPORTED_GENERATOR_IDS,
  UnsupportedGeneratorError,
} from "./campaign-generator-types";
import { EXEMPLARS } from "./campaign-generator-exemplars";
import { factionConfig } from "./public-faction-constants";

function run(
  generatorId: GeneratorRunRequest["generatorId"],
  overrides: Partial<GeneratorRunRequest> = {},
): GeneratorRunRequest {
  return {
    generatorId,
    options: {},
    useAI: false,
    themeId: "workspace",
    ...overrides,
  };
}

describe("registry lookup", () => {
  it("returns a definition for every supported id", () => {
    for (const id of ["npc", "faction", "settlement", "magic-item"] as const) {
      expect(getGenerator(id).id).toBe(id);
    }
  });

  it("lists all generators in order", () => {
    expect(listGenerators().map((g) => g.id)).toEqual([
      "npc",
      "faction",
      "faction-roster",
      "settlement",
      "magic-item",
      "magic-system",
      "minor-magic-item",
      "artifact",
      "event",
      "ship",
      "language",
      "news-sheet",
      "dungeon",
      "adventure",
      "quest",
      "rumour",
      "puzzle",
      "plot-twist",
      "villain",
      "world",
      "council-vote",
      "secret-society",
      "star-system",
      "constellation",
      "alien-race",
      "creature",
      "random-table",
      "encounter",
      "heist",
      "holiday",
      "tome",
      "point-crawl",
      "business",
      "mystery-investigation",
      "one-shot",
    ]);
  });

  it("generates a grounded holiday calendar and preserves structured observances", () => {
    const request = run("holiday", {
      options: {
        scope: "A culture",
        setSize: "A calendar of 6 observances",
        culture: "Orbital dockworkers",
      },
    });
    const generator = getGenerator("holiday");
    expect(GENERATOR_ENTITY_TYPE.holiday).toBe("note");
    expect(generator.buildPrompt(request)).toContain("Orbital dockworkers");
    expect(generator.buildPrompt(request)).toContain("exactly 6 observances");
    const output = generator.generate(request);
    expect(output.observances).toHaveLength(6);
    expect(
      generator.mapOutputToDraft(output, request).observances,
    ).toHaveLength(6);
  });

  it("offers Space Western in the Ship generator's genre selector", () => {
    const genre = getGenerator("ship").options.find(
      (option) => option.id === "genre",
    );
    expect(genre?.choices).toContainEqual({
      value: "Space Western",
      label: "Space Western",
    });
  });

  it("builds and generates a minor magic item as an item draft", () => {
    const generator = getGenerator("minor-magic-item");
    const request = run("minor-magic-item", {
      options: {
        genre: "Classic Fantasy",
        form: "Charm / Talisman",
        usageLimit: "Single Use (Breaks / Consumed on Activation)",
        utility:
          "Sensory & Detection (Finding water, detecting lies, seeing warmth, hearing whispers)",
        activation: "Snapping / Crushing in hand",
      },
    });

    expect(GENERATOR_ENTITY_TYPE["minor-magic-item"]).toBe("item");
    const prompt = generator.buildPrompt(request);
    expect(prompt).toContain("minor, single-use or limited-use magic item");
    expect(prompt).toContain("- Item Form: Charm / Talisman");
    expect(prompt).toContain(
      "- Usage Limit / Charges: Single Use (Breaks / Consumed on Activation)",
    );
    expect(prompt).toContain("Low Impact & Creative Utility");

    const output = generator.generate(request);
    const draft = generator.mapOutputToDraft(output, request);

    expect(output.labels).toEqual(
      expect.arrayContaining(["minor-magic-item", "imported-draft"]),
    );
    expect(output.lore).toContain("### Quick Reference");
    expect(output.lore).toContain("### Magical Effect & Mechanics");
    expect(draft).toMatchObject({
      entityType: "item",
      sourceGeneratorId: "minor-magic-item",
    });
  });

  it("builds and generates an artifact as an item draft", () => {
    const generator = getGenerator("artifact");
    const request = run("artifact", {
      options: {
        genre: "Classic Fantasy",
        form: "Crown / Regalia of Rule",
        originEra: "Primordial / Mythic Age",
        powerTier: "Heroic Wonder (Alters individuals & skirmishes)",
        currentStatus: "Sealed in Royal / High-Security Vault",
        curseCost: "Sacrificial Price (Requires vital tribute/blood)",
      },
    });

    expect(GENERATOR_ENTITY_TYPE.artifact).toBe("item");
    const prompt = generator.buildPrompt(request);
    expect(prompt).toContain("Major Artifact or Ancient Relic");
    expect(prompt).toContain("- Item Form: Crown / Regalia of Rule");
    expect(prompt).toContain("- Origin Era: Primordial / Mythic Age");
    expect(prompt).toContain("### Quick Reference");

    const output = generator.generate(request);
    const draft = generator.mapOutputToDraft(output, request);

    expect(output.labels).toEqual(
      expect.arrayContaining(["artifact", "relic", "imported-draft"]),
    );
    expect(output.lore).toContain("### Quick Reference");
    expect(output.lore).toContain("### Artifact Powers & Manifestations");
    expect(draft).toMatchObject({
      entityType: "item",
      sourceGeneratorId: "artifact",
    });
  });

  it("maps the event generator to the event vault category", () => {
    expect(GENERATOR_ENTITY_TYPE.event).toBe("event");
    expect(getGenerator("event").entityType).toBe("event");
  });

  it("builds an event prompt and generates an event draft", () => {
    const prompt = getGenerator("event").buildPrompt(run("event"));
    expect(prompt).toContain("Generate a campaign event");
    const draft = getGenerator("event").generate(run("event"));
    expect(draft.title.length).toBeGreaterThan(0);
  });

  it("builds and generates a quest hook as an event draft", () => {
    const generator = getGenerator("quest");
    const request = run("quest", {
      options: {
        genre: "Classic Fantasy",
        tone: "Heroic",
        scope: "Local",
      },
    });

    expect(GENERATOR_ENTITY_TYPE.quest).toBe("event");
    expect(generator.buildPrompt(request)).toContain(
      "Generate a detailed RPG quest hook",
    );
    const output = generator.generate(request);
    const draft = generator.mapOutputToDraft(output, request);

    expect(output.labels).toEqual(
      expect.arrayContaining(["rpg-quest", "quest-generator"]),
    );
    expect(draft).toMatchObject({
      entityType: "event",
      sourceGeneratorId: "quest",
    });
  });

  it("normalizes the superhero theme before building a quest prompt", () => {
    const prompt = getGenerator("quest").buildPrompt(
      run("quest", { themeId: "superhero" }),
    );

    expect(prompt).toContain("- Genre: Superhero");
  });

  it("builds and generates a d6 rumour table as a note draft", () => {
    const generator = getGenerator("rumour");
    const request = run("rumour", {
      options: {
        genre: "Classic Fantasy",
        tone: "Gossipy",
        dangerLevel: "Moderate",
        subjectFocus: "Balanced Mix",
        locationContext: "Greywick Landing",
      },
    });

    expect(GENERATOR_ENTITY_TYPE.rumour).toBe("note");
    expect(generator.buildPrompt(request)).toContain(
      "Generate a d6 table of 6 local rumours",
    );
    const output = generator.generate(request);
    const draft = generator.mapOutputToDraft(output, request);

    expect(output.labels).toEqual(
      expect.arrayContaining(["rumour-generator", "local-rumours"]),
    );
    for (let i = 1; i <= 6; i++) {
      expect(output.content).toContain(`### Rumour ${i}`);
      expect(output.lore).toContain(`### GM Notes — Rumour ${i}`);
    }
    // Player-facing content must never leak truth status.
    expect(output.content).not.toMatch(
      /reality|essentially true|misconception/i,
    );
    expect(draft).toMatchObject({
      entityType: "note",
      sourceGeneratorId: "rumour",
    });
  });

  it("builds a non-gated puzzle and maps it to a note draft", () => {
    const generator = getGenerator("puzzle");
    const request = run("puzzle", {
      options: {
        genre: "Lancer",
        purpose: "Destroy relic or organ",
        style: "Magical",
        capabilities: "Earth elemental sorcerer",
        downstreamConsequence: "The boss loses its shield.",
      },
    });

    expect(GENERATOR_ENTITY_TYPE.puzzle).toBe("note");
    expect(generator.buildPrompt(request)).toContain(
      "Never make progress depend",
    );
    expect(generator.buildPrompt(request)).toContain(
      "Earth elemental sorcerer",
    );
    expect(generator.buildPrompt(request)).toContain("Lancer");
    const genreOption = generator.options.find(({ id }) => id === "genre");
    expect(genreOption?.choices?.map(({ value }) => value)).toEqual(
      factionConfig.themes,
    );
    const output = generator.generate(request);
    expect(output.content).toContain("## Alternate Solutions");
    expect(output.content).toContain("## Downstream Consequences");
    // Main document material stays out of the compact GM reference rail.
    expect(output.lore).not.toContain("Alternate Solutions");
    expect(output.lore).not.toContain("Downstream Consequences");
    expect(generator.mapOutputToDraft(output, request)).toMatchObject({
      entityType: "note",
      sourceGeneratorId: "puzzle",
    });
  });

  it("builds and generates a BBEG villain as a character draft", () => {
    const generator = getGenerator("villain");
    const request = run("villain", {
      options: {
        genre: "Classic Fantasy",
        threatScale: "Regional",
        archetype: "Corrupt Ruler",
      },
    });

    expect(GENERATOR_ENTITY_TYPE.villain).toBe("character");
    const prompt = generator.buildPrompt(request);
    expect(prompt).toContain("campaign-scale BBEG / campaign villain");
    expect(prompt).toContain("- Threat Scale: Regional");
    expect(prompt).toContain("- Villain Archetype: Corrupt Ruler");
    expect(prompt).toContain("escalate logically stage-to-stage");

    const output = generator.generate(request);
    const draft = generator.mapOutputToDraft(output, request);

    expect(output.labels).toEqual(
      expect.arrayContaining(["villain", "bbeg-generator"]),
    );
    expect(output.lore).toContain("### The Villain's Plan");
    expect(draft).toMatchObject({
      entityType: "character",
      sourceGeneratorId: "villain",
    });
  });

  it("builds and generates an encounter as a note draft", () => {
    const generator = getGenerator("encounter");
    const request = run("encounter", {
      themeId: "fantasy",
      options: {
        encounterType: "Social",
        environment: "Market Town",
        threat: "Dangerous",
        tone: "Tense",
      },
    });

    expect(GENERATOR_ENTITY_TYPE.encounter).toBe("note");
    const prompt = generator.buildPrompt(request);
    expect(prompt).toContain("- Encounter Type: Social");
    expect(prompt).toContain("- Environment: Market Town");
    expect(prompt).toContain("- Threat: Dangerous");
    expect(prompt).toContain("consistency pass");

    const output = generator.generate(request);
    const draft = generator.mapOutputToDraft(output, request);

    expect(output.labels).toEqual(
      expect.arrayContaining(["encounter", "encounter-generator"]),
    );
    expect(output.lore).toContain("### At a Glance");
    expect(draft).toMatchObject({
      entityType: "note",
      sourceGeneratorId: "encounter",
    });
  });

  it("registers plot twists as note drafts with continuity guidance", () => {
    const generator = getGenerator("plot-twist");
    const prompt = generator.buildPrompt(
      run("plot-twist", {
        options: {
          premise: "The peace treaty is about to fail.",
          constraints: "Do not change the villain.",
        },
      }),
    );

    expect(generator.entityType).toBe("note");
    expect(prompt).toContain("The peace treaty is about to fail.");
    expect(prompt).toContain("Do not change the villain.");
    expect(prompt).toContain("without contradicting known facts");
    expect(prompt).toContain("do not invalidate witnessed events");
    expect(prompt).toContain("matching this schema");
    expect(prompt).toContain("Example (illustrative only");
    expect(prompt).toContain(
      'The complete six-section player-facing document belongs in the "content" field',
    );
    expect(generator.generate(run("plot-twist")).content).toContain(
      "## New Choices",
    );
  });

  it("builds a system-aware prompt and maps worlds to locations", () => {
    const prompt = getGenerator("world").buildPrompt(
      run("world", {
        options: {
          worldTagOne: "Trade Hub",
          worldTagTwo: "Refugees",
        },
      }),
    );
    expect(prompt).toContain("Star-system context");
    expect(prompt).toContain("Trade Hub and Refugees");
    expect(prompt).toContain('"connections"');
    expect(prompt).toContain("Example (illustrative only");
    expect(prompt).toContain('leave "connections" as an empty array');
    expect(GENERATOR_ENTITY_TYPE.world).toBe("location");
    expect(getGenerator("world").generate(run("world")).lore).toContain(
      "## Adventure Hooks",
    );
  });

  it("builds a system-aware star-system prompt and maps systems to locations", () => {
    const prompt = getGenerator("star-system").buildPrompt(
      run("star-system", {
        options: {
          systemType: "Binary System",
          genre: "Cyberpunk",
        },
      }),
    );
    expect(prompt).toContain("Binary System");
    expect(prompt).toContain("Cyberpunk");
    expect(prompt).toContain('"connections"');
    expect(prompt).toContain("Example (illustrative only");
    expect(GENERATOR_ENTITY_TYPE["star-system"]).toBe("location");
    const draft = getGenerator("star-system").generate(run("star-system"));
    expect(draft.lore).toContain("## Adventure Hooks");
    expect(draft.lore).toContain("## System-Wide Conflict or Mystery");
  });

  it("builds a genre-aware constellation prompt and maps constellations to notes", () => {
    const prompt = getGenerator("constellation").buildPrompt(
      run("constellation", {
        options: {
          genre: "Cyberpunk / Corporate",
          visualImpression: "Weapon",
        },
      }),
    );
    expect(prompt).toContain("Cyberpunk / Corporate");
    expect(prompt).toContain("Weapon");
    expect(prompt).toContain('"connections"');
    expect(prompt).toContain("Example (illustrative only");
    expect(GENERATOR_ENTITY_TYPE["constellation"]).toBe("note");
    const draft = getGenerator("constellation").generate(run("constellation"));
    expect(draft.lore).toContain("## Adventure Hook");
    expect(draft.content).toContain("## Origin Myth");
    expect(draft.pattern?.stars.length).toBeGreaterThanOrEqual(4);
    expect(draft.interpretations?.length).toBe(1);
  });

  it("carries constellation pattern/interpretations through mapOutputToDraft", () => {
    const output = getGenerator("constellation").generate(run("constellation"));
    const draft = getGenerator("constellation").mapOutputToDraft(
      output,
      run("constellation"),
    );
    expect(draft.entityType).toBe("note");
    expect(draft.pattern?.lines.length).toBeGreaterThan(0);
    expect(draft.interpretations?.[0]?.culture).toBeTruthy();
  });

  it("switches to night-sky mode and carries nightSky through mapOutputToDraft", () => {
    const request = run("constellation", { options: { mode: "night-sky" } });
    const prompt = getGenerator("constellation").buildPrompt(request);
    expect(prompt).toContain("8 to 15");
    const output = getGenerator("constellation").generate(request);
    expect(output.nightSky?.constellations.length).toBeGreaterThanOrEqual(8);
    expect(output.pattern).toBeUndefined();
    const draft = getGenerator("constellation").mapOutputToDraft(
      output,
      request,
    );
    expect(draft.nightSky?.culture).toBeTruthy();
    expect(draft.nightSky?.constellations.length).toBeGreaterThanOrEqual(8);
  });

  it("builds a context-aware alien-race prompt and maps species to creatures", () => {
    const prompt = getGenerator("alien-race").buildPrompt(
      run("alien-race", {
        options: {
          genre: "Cosmic Horror",
          bodyPlan: "Radially symmetric",
          homeEnvironment: "Ocean world",
        },
      }),
    );
    expect(prompt).toContain("Cosmic Horror");
    expect(prompt).toContain("Radially symmetric");
    expect(prompt).toContain("Ocean world");
    expect(prompt).toContain('"connections"');
    expect(prompt).toContain("Example (illustrative only");
    // The generator's defining rule has to survive into the in-app prompt,
    // not just the public one.
    expect(prompt).toContain(
      "must have consequences elsewhere in the species design",
    );
    // A species is a creature, not an individual character.
    expect(GENERATOR_ENTITY_TYPE["alien-race"]).toBe("creature");
    const draft = getGenerator("alien-race").generate(run("alien-race"));
    expect(draft.content).toContain("## Biology & Lifecycle");
    expect(draft.lore).toContain("## Adventure Hooks");
  });

  it("folds the alien-race document into a single lore field when saving", () => {
    const generator = getGenerator("alien-race");
    const request = run("alien-race");
    const draft = generator.mapOutputToDraft(
      generator.generate(request),
      request,
    );
    expect(draft.entityType).toBe("creature");
    expect(draft.lore).toContain("## Overview");
    expect(draft.lore).toContain("## Weaknesses & Constraints");
  });

  it("builds a context-aware creature prompt and maps to creature entityType", () => {
    const generator = getGenerator("creature");
    const request = run("creature", {
      options: {
        genre: "Classic Fantasy",
        category: "Magical Beast / Chimera",
        threatLevel: "Dangerous / Predator",
        habitat: "Dense Forest / Deep Jungle",
        ecologicalRole: "Ambush Hunter",
      },
    });

    expect(GENERATOR_ENTITY_TYPE["creature"]).toBe("creature");
    const prompt = generator.buildPrompt(request);
    expect(prompt).toContain("Classic Fantasy");
    expect(prompt).toContain("Magical Beast / Chimera");
    expect(prompt).toContain("Ambush Hunter");
    expect(prompt).toContain("consistency pass");

    const output = generator.generate(request);
    const draft = generator.mapOutputToDraft(output, request);
    expect(draft.entityType).toBe("creature");
    expect(draft.labels).toContain("creature");
    expect(draft.content).toContain("### Core Concept & Ecology");
    expect(draft.content).toContain("### Observable Abilities & Defences");
    expect(draft.lore).toContain("### True Origin & Hidden Ecology");
    expect(draft.lore).toContain("### Hidden Abilities & Surprises");
  });

  it("throws a user-safe UnsupportedGeneratorError for unknown ids", () => {
    expect(() => getGenerator("dragon")).toThrow(UnsupportedGeneratorError);
    expect(() => getGenerator("dragon")).toThrow(/not available/);
  });

  it("provides a non-empty default instruction for every generator", () => {
    for (const id of [
      "npc",
      "faction",
      "settlement",
      "magic-item",
      "ship",
    ] as const) {
      expect(getDefaultInstruction(id).trim().length).toBeGreaterThan(0);
      expect(getDefaultInstruction(id)).toBe(
        getGenerator(id).defaultInstruction,
      );
    }
  });

  it("isSupportedGenerator narrows known ids", () => {
    expect(isSupportedGenerator("npc")).toBe(true);
    expect(isSupportedGenerator("dragon")).toBe(false);
  });
});

describe("secret-society generator", () => {
  it("maps to factions and provides a vault-grounded society prompt", () => {
    expect(GENERATOR_ENTITY_TYPE["secret-society"]).toBe("faction");
    const prompt = getGenerator("secret-society").buildPrompt(
      run("secret-society", { options: { publicFace: "Church" } }),
    );
    expect(prompt).toContain("public face: Church");
    expect(prompt).toContain("secret truth");
    expect(
      getGenerator("secret-society").generate(run("secret-society")).lore,
    ).toContain("Follow-Up Suggestions");
  });
});

describe("heist generator", () => {
  it("maps to the note vault category", () => {
    expect(GENERATOR_ENTITY_TYPE.heist).toBe("note");
    expect(getGenerator("heist").entityType).toBe("note");
  });

  it("builds a prompt carrying the vault context chain and the full heist framework", () => {
    const prompt = getGenerator("heist").buildPrompt(
      run("heist", {
        instructions: "the crew owes the Ashgrove syndicate a favour",
        options: { heistType: "Sabotage", targetScale: "Legendary" },
      }),
    );
    // Context chain (the in-app surface's reason for existing) …
    expect(prompt).toContain("the crew owes the Ashgrove syndicate a favour");
    // … followed by the shared public framework.
    expect(prompt).toContain("- Heist Type: Sabotage");
    expect(prompt).toContain("- Target Scale: Legendary");
    expect(prompt).toContain("### GM Quick Reference");
    // The objective heading is heist-type driven, so it is asserted separately.
    expect(prompt).toContain("### The System");
    for (const heading of [
      "### The Score",
      "### Casing the Target",
      "### Security Rings",
      "### Alarm Track",
      "### Complications",
      // Sabotage: the point of no return is named for the deed, not a prize.
      "### When the Sabotage Is Committed",
      "### The Getaway",
      "### Flashback Opportunities",
    ]) {
      expect(prompt).toContain(heading);
    }
    expect(prompt).toContain("run a consistency pass");
  });

  it("generates a local fallback with layered security and an escalating alarm track", () => {
    const draft = getGenerator("heist").generate(
      run("heist", { options: { heistType: "Theft", targetScale: "Major" } }),
    );
    expect(draft.content).toContain("### The Score");
    expect(draft.lore).toContain("- **Perimeter**");
    expect(draft.lore).toContain("- **Access**");
    expect(draft.lore).toContain("- **Inner Vault**");
    expect(draft.lore).toContain("**0 — Quiet**");
    expect(draft.lore).toContain("**4 — Lethal Response**");
    expect(draft.lore).toContain("### GM Quick Reference");
    expect(draft.lore).toContain("### When the Prize Is Taken");
    expect(draft.labels).toContain("heist");
    expect(draft.labels).toContain("Theft");
  });

  // The exemplar drifted out of sync with the schema once already (a rewrite
  // dropped Flashback Opportunities), which a reader of the prompt alone
  // cannot catch — pin every section the schema asks for.
  it("ships an exemplar carrying every section its own schema requires", () => {
    const exemplar = JSON.parse(EXEMPLARS.heist);
    for (const heading of [
      "### The Score",
      "### The Prize",
      "### Casing the Target",
    ]) {
      expect(exemplar.content, `exemplar missing ${heading}`).toContain(
        heading,
      );
    }
    for (const heading of [
      "### GM Quick Reference",
      "### The Hidden Factor",
      "### Security Rings",
      "### Alarm Track",
      "### Complications",
      "### When the Prize Is Taken",
      "### The Getaway",
      "### Flashback Opportunities",
    ]) {
      expect(exemplar.lore, `exemplar missing ${heading}`).toContain(heading);
    }
  });
});

describe("council-vote generator", () => {
  it("maps to the note vault category", () => {
    expect(GENERATOR_ENTITY_TYPE["council-vote"]).toBe("note");
    expect(getGenerator("council-vote").entityType).toBe("note");
  });

  it("builds a foundation prompt that names the requested council size, defers Possible Paths to step two, and covers the schema requirements", () => {
    const prompt = getGenerator("council-vote").buildPrompt(
      run("council-vote", { options: { councilSize: "7" } }),
    );
    expect(prompt).toContain("exactly 7 named council members");
    expect(prompt).toContain("initial voting stance");
    expect(prompt).toContain(
      'Do NOT write "Possible Paths" or "Follow-Up Hooks" yet',
    );
    expect(prompt).toContain(
      "This is step one of two — a second step will build the possible paths to victory afterward",
    );
    expect(prompt).toContain("fix the party's exact objective");
    expect(prompt).toContain('"connections"');
    expect(prompt).toContain("Example (illustrative only");
  });

  it("requires the archetype to match the councillor's actual dependency and estimate arithmetic to check out", () => {
    const prompt = getGenerator("council-vote").buildPrompt(
      run("council-vote", { options: { councilSize: "7" } }),
    );
    expect(prompt).toContain(
      "do not describe a councillor who follows no one and has no dependency as a loyal follower type",
    );
    expect(prompt).toContain(
      "the vote estimate tally is arithmetically correct for 7 seats",
    );
    expect(prompt).toContain(
      "every dependency names a real councillor from this same roster in only one direction",
    );
  });

  it("requires the foundation's antagonist section to name any faction bribing, coercing, monitoring, or retaliating", () => {
    const prompt = getGenerator("council-vote").buildPrompt(
      run("council-vote", { options: { councilSize: "7" } }),
    );
    expect(prompt).toContain(
      "any faction actively bribing, coercing, monitoring, or retaliating against the party (only say there is no antagonist if none is described anywhere else in this content)",
    );
  });

  it("defaults to a 5-seat council when no size is given", () => {
    const prompt = getGenerator("council-vote").buildPrompt(
      run("council-vote"),
    );
    expect(prompt).toContain("exactly 5 named council members");
  });

  it("repair prompt asks to fix (not regenerate) amendment-shaped persuasion conditions and antagonist contradictions", () => {
    const prompt = councilVoteFoundationRepairPrompt();
    expect(prompt).toContain(
      "proofread and repair the scenario you just wrote above — do not write a new one, only fix what's broken",
    );
    expect(prompt).toContain(
      "no councillor's persuasion condition may itself function as an amendment, exemption, rider, sunset clause, or substitute proposal",
    );
    expect(prompt).toContain(
      'If such a faction exists and the antagonist section says "None" or doesn\'t name it, correct that section to name it',
    );
    expect(prompt).toContain(
      "If nothing needs fixing, return the scenario exactly as it was.",
    );
  });

  it("repair prompt verifies recusal-adjusted thresholds and ballot-type clarity, and bans claiming the objective resolves inherent harms", () => {
    const prompt = councilVoteFoundationRepairPrompt();
    expect(prompt).toContain(
      "verify the resulting threshold is stated and mathematically correct",
    );
    expect(prompt).toContain(
      "Explicitly define whether ballots are secret, public, or convert to a recorded division under a stated procedure — do not leave the ballot type ambiguous",
    );
    expect(prompt).toContain(
      "Ensure every persuasion condition that requires evidence has a corresponding investigation lead describing how to obtain it",
    );
    expect(prompt).toContain(
      "the objective must not claim the harm is resolved",
    );
  });

  it("repair prompt checks names fit the world's genre and asks for a consistent rename if not", () => {
    const prompt = councilVoteFoundationRepairPrompt();
    expect(prompt).toContain(
      "Every councillor's name must fit this world's established genre and setting",
    );
    expect(prompt).toContain(
      "do not use a name whose style clashes with it (e.g. a modern surname in a fantasy world, or a medieval-fantasy name in a sci-fi or cyberpunk world)",
    );
    expect(prompt).toContain(
      "rename that entity, keeping the change consistent everywhere the name appears",
    );
  });

  it("paths prompt states the seven rules covering stances, veto, ballot secrecy, amendments, dependencies, and the costly best solution", () => {
    const prompt = councilVotePathsPrompt();
    expect(prompt).toContain("Treat everything already established there");
    expect(prompt).toContain("Follow these rules when writing the paths:");
    expect(prompt).toContain(
      "1. Treat each councillor's initial stance, motive, and dependency exactly as established above",
    );
    expect(prompt).toContain(
      "Never describe the party spending effort on, or in any way endangering or risking, a councillor whose vote is already secured.",
    );
    expect(prompt).toContain(
      "No path may describe a veto-holder as simply outvoted",
    );
    expect(prompt).toContain(
      "persuasion, bribery, or coercion yields only an expected vote unless",
    );
    expect(prompt).toContain(
      "The costly best solution is the least harmful viable route that fully resolves the central dilemma",
    );
    expect(prompt).toContain(
      "Do not sacrifice an uninvolved party's interests, force unanimity, or endanger an already-secured vote",
    );
    expect(prompt).toContain(
      "Write every section as scene-appropriate prose. Do not restate the wording of these rules verbatim in the output",
    );
  });

  it("paths prompt requires stabilizing an existing majority and distinguishing required votes from insurance votes", () => {
    const prompt = councilVotePathsPrompt();
    expect(prompt).toContain(
      "If the current vote estimate already projects enough votes to clear the threshold, the smallest viable coalition must stabilize the fragile or leaning supporters already in place, or secure one backup vote against defection",
    );
    expect(prompt).toContain(
      'clearly distinguish the votes actually required to clear the threshold from any extra "insurance" vote pursued purely as a hedge against defection',
    );
  });

  it("paths prompt bans inventing/reversing dependencies, amendments even as a separate programme, and unestablished procedural mechanisms", () => {
    const prompt = councilVotePathsPrompt();
    expect(prompt).toContain(
      "never invent a dependency link between councillors that wasn't stated, never reverse the direction of one that was",
    );
    expect(prompt).toContain(
      "even one framed as a separate programme that functionally changes how the proposal applies",
    );
    expect(prompt).toContain(
      "no path may invent or use a recusal, abstention, verification, amendment, threshold, removal, arrest, or absence mechanism that the established voting procedure does not itself explicitly define",
    );
  });

  it("paths prompt requires the costly best solution to use established persuasion and a lasting cost", () => {
    const prompt = councilVotePathsPrompt();
    expect(prompt).toContain(
      "It must persuade each targeted councillor only through the exact condition already established for them (never a substitute condition or unrelated evidence)",
    );
    expect(prompt).toContain(
      "not a manufactured one and not merely time or resources spent investigating",
    );
    expect(prompt).toContain(
      "confirm the costly best solution persuades each targeted councillor only through their exact established condition and that its cost is a lasting consequence",
    );
  });

  it("paths prompt simulates the vote seat by seat and checks paths against the established foundation before returning", () => {
    const prompt = councilVotePathsPrompt();
    expect(prompt).toContain(
      "Before returning, simulate the vote from start to finish and check every path against the rules above",
    );
    expect(prompt).toContain(
      "list the final vote of every councillor per path, seat by seat, including councillors the path did not target",
    );
    expect(prompt).toContain("double-check the arithmetic");
    expect(prompt).toContain(
      "confirm every dependency used is one that was actually established above, in the direction it was defined, with an effect no larger than what it describes",
    );
    expect(prompt).toContain(
      'confirm "Possible Paths" is ordered smallest viable coalition, then broader/riskier alternative, then the costly best solution',
    );
    expect(prompt).toContain(
      'confirm "Antagonist Influence" is not contradicted by anything described in these new sections',
    );
    expect(prompt).toContain(
      "confirm the output contains no prompt instructions, placeholder-name notes, or generation commentary",
    );
  });

  it("paths-repair prompt asks to fix invented dependencies and unestablished mechanisms in the paths, not write new ones", () => {
    const prompt = councilVotePathsRepairPrompt();
    expect(prompt).toContain(
      'proofread and repair the "Possible Paths" and "Follow-Up Hooks" you just wrote above — do not write new paths, only fix what\'s broken',
    );
    expect(prompt).toContain(
      "If any path invented a dependency link that was never stated, or reversed one that was, remove or correct it",
    );
    expect(prompt).toContain(
      'including a hedge like "or abstains" presented as a live possibility',
    );
    expect(prompt).toContain(
      "If nothing needs fixing, return the paths exactly as they were.",
    );
  });

  it("paths-repair prompt recounts the true minimum vote count, deletes insurance/overshoot votes from the smallest coalition, and forbids unnecessary unanimity in the best solution", () => {
    const prompt = councilVotePathsRepairPrompt();
    expect(prompt).toContain(
      "Recount exactly how many additional votes are needed beyond the current baseline to clear the threshold",
    );
    expect(prompt).toContain(
      "The smallest viable coalition must target exactly that many councillors — no more.",
    );
    expect(prompt).toContain(
      "an insurance/backup vote belongs only in the broader alternative, never the smallest coalition",
    );
    expect(prompt).toContain(
      "The costly best solution must pursue the least coercive coalition sufficient to fully resolve the dilemma",
    );
    expect(prompt).toContain(
      "it may not seek unanimity unless unanimity itself produces a concrete benefit unavailable from a simple majority",
    );
    expect(prompt).toContain(
      'It may not target more councillors than the recounted minimum from rule 5 without a stated reason specific to fully resolving the dilemma (not just "extra margin," which belongs in the broader alternative instead)',
    );
    expect(prompt).toContain(
      "the best solution must mitigate that harm through a separate, lawful action described in the path",
    );
  });

  it("paths-repair prompt bans manufacturing the best solution's cost by padding it with an action on an already-secured councillor", () => {
    const prompt = councilVotePathsRepairPrompt();
    expect(prompt).toContain(
      "it specifically may not target a councillor whose vote is already secured just to manufacture the appearance of a cost",
    );
    expect(prompt).toContain(
      "If removing such padding would leave this path identical to another path in targets and outcome, delete the padding rather than keep it as filler, and see rule 8.",
    );
  });

  it("paths-repair prompt requires a path to use a councillor's own persuasion condition rather than defaulting to a looser dependency", () => {
    const prompt = councilVotePathsRepairPrompt();
    expect(prompt).toContain(
      "If a councillor has their own specific persuasion condition stated in the scenario above, a path must use that condition directly to flip their vote rather than defaulting to a looser dependency-based trigger",
    );
    expect(prompt).toContain(
      "a dependency may substitute for a councillor's own condition only if the path explains why their own condition is unavailable or impractical in that path",
    );
  });

  it("paths-repair prompt requires the three paths to be materially different in targets or methodology", () => {
    const prompt = councilVotePathsRepairPrompt();
    expect(prompt).toContain(
      "The three paths must be materially different from each other in their targeted councillors or their methodology.",
    );
    expect(prompt).toContain(
      "If the costly best solution (or any other path) targets the identical councillors through identical actions as another path, with only a cost paragraph appended, rewrite it with a genuinely distinct approach or targets",
    );
  });

  it("paths-repair prompt requires each path's tally summary to equal the literal sum of its own breakdown, including stale totals left over from another path", () => {
    const prompt = councilVotePathsRepairPrompt();
    expect(prompt).toContain(
      "must exactly equal the literal sum of that same path's own seat-by-seat breakdown — recount the breakdown digit by digit",
    );
    expect(prompt).toContain(
      "even if the mismatch is just a stale total left over from a different path",
    );
  });

  it("paths-repair prompt bans counting an unconfirmed councillor toward the threshold", () => {
    const prompt = councilVotePathsRepairPrompt();
    expect(prompt).toContain(
      'no path may count an "Unknown" or otherwise unconfirmed councillor toward the required total, even if a dependency nudges their disposition',
    );
    expect(prompt).toContain(
      "a dependency altering someone's mood is not the same as securing their vote",
    );
  });

  it("generates a local fallback with one council member per requested seat", () => {
    const draft = getGenerator("council-vote").generate(
      run("council-vote", {
        options: {
          councilSize: "3",
          governingBodyType: "Senate",
          votingRule: "Unanimous",
        },
      }),
    );
    expect(draft.title.length).toBeGreaterThan(0);
    expect(draft.lore).toContain("## Council Members");
    expect(draft.lore.match(/^- \*\*/gm)?.length).toBe(3);
    expect(draft.lore).toContain("costly best solution");
    expect(draft.labels).toContain("Senate");
    expect(draft.labels).toContain("Unanimous");
  });

  it("reflects the requested scope and tone in the local fallback, not just AI prompts", () => {
    const draft = getGenerator("council-vote").generate(
      run("council-vote", {
        options: {
          scope: "Distributed Across Settlements/Regions",
          tone: "Farcical",
        },
      }),
    );
    expect(draft.lore).toContain("## Scope");
    expect(draft.lore).toContain("Distributed Across Settlements/Regions");
    expect(draft.summary).toContain("farcical");
    expect(draft.labels).toContain("Farcical");
  });

  it("only ever generates one of the supported council sizes, even for out-of-range input", () => {
    for (const size of ["2", "4", "10", "-1", "0"]) {
      const draft = getGenerator("council-vote").generate(
        run("council-vote", { options: { councilSize: size } }),
      );
      expect(draft.lore.match(/^- \*\*/gm)?.length).toBe(5);
    }
  });

  it("falls back to a valid council size when given garbage input", () => {
    const draft = getGenerator("council-vote").generate(
      run("council-vote", { options: { councilSize: "not-a-number" } }),
    );
    expect(draft.lore.match(/^- \*\*/gm)?.length).toBe(5);
  });
});

describe("draft mapping", () => {
  it("maps title, content, lore, and labels", () => {
    const gen = getGenerator("npc");
    const draft = gen.mapOutputToDraft(
      {
        title: "Kaeldar",
        summary: "A human guard.",
        lore: "Kaeldar is a human guard.",
        labels: ["Human", "Guard"],
      },
      run("npc"),
    );
    expect(draft.title).toBe("Kaeldar");
    expect(draft.summary).toBe("A human guard.");
    expect(draft.lore).toContain("Kaeldar");
    expect(draft.labels).toEqual(["Human", "Guard"]);
    expect(draft.sourceGeneratorId).toBe("npc");
  });

  it("preserves labels as labels (never tags)", () => {
    const gen = getGenerator("faction");
    const draft = gen.mapOutputToDraft(
      { title: "X", summary: "s", lore: "l", labels: ["Guild"] },
      run("faction"),
    );
    expect(draft).not.toHaveProperty("tags");
    expect(draft.labels).toContain("Guild");
  });

  it("marks templateApplied when an outline is present and applyTemplate is true", () => {
    const gen = getGenerator("npc");
    const draft = gen.mapOutputToDraft(
      { title: "X", summary: "s", lore: "l", labels: [] },
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: true,
          templateOutline: "## Overview\n## Secrets",
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(draft.templateApplied).toBe(true);
    expect(draft.templateOutline).toContain("## Overview");
  });

  it("preserves unmatched generated details instead of discarding them", () => {
    const gen = getGenerator("npc");
    const draft = gen.mapOutputToDraft(
      {
        title: "X",
        summary: "s",
        lore: "l",
        labels: [],
        unmappedDetails: "extra",
      },
      run("npc"),
    );
    expect(draft.unmappedDetails).toBe("extra");
  });

  it("extracts and deduplicates contextProvenance from vaultContext", () => {
    const gen = getGenerator("npc");
    const draft = gen.mapOutputToDraft(
      { title: "X", summary: "s", lore: "l", labels: [] },
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          sourceEntity: {
            id: "source-1",
            title: "Silver Keep",
            type: "location",
            contentExcerpt: "",
          },
          neighbors: [
            {
              id: "neighbor-1",
              title: "Lord Varis",
              type: "character",
              contentExcerpt: "",
            },
            {
              id: "source-1",
              title: "Silver Keep",
              type: "location",
              contentExcerpt: "",
            },
          ],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(draft.contextProvenance).toEqual([
      { id: "source-1", title: "Silver Keep" },
      { id: "neighbor-1", title: "Lord Varis" },
    ]);
  });

  it("propagates visibility on contextProvenance entries when present", () => {
    const gen = getGenerator("one-shot");
    const draft = gen.mapOutputToDraft(
      { title: "X", summary: "s", lore: "l", labels: [] },
      run("one-shot", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          sourceEntity: {
            id: "source-1",
            title: "Silver Keep",
            type: "location",
            contentExcerpt: "",
            visibility: "visible",
          },
          neighbors: [
            {
              id: "neighbor-1",
              title: "Secret Cult Leader",
              type: "character",
              contentExcerpt: "",
              visibility: "hidden",
            },
          ],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(draft.contextProvenance).toEqual([
      { id: "source-1", title: "Silver Keep", visibility: "visible" },
      { id: "neighbor-1", title: "Secret Cult Leader", visibility: "hidden" },
    ]);
  });

  it("propagates selectedLanguage visibility into primaryLanguageVisibility on the draft", () => {
    const gen = getGenerator("one-shot");
    const draft = gen.mapOutputToDraft(
      { title: "X", summary: "s", lore: "l", labels: [] },
      run("one-shot", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: ["languages"],
          selectedLanguage: {
            id: "lang-hidden",
            title: "Cipher Tongue",
            type: "note",
            contentExcerpt: "Secret cant.",
            visibility: "hidden",
            legacy: true,
          },
        },
      }),
    );
    expect(draft.primaryLanguageTitle).toBe("Cipher Tongue");
    expect(draft.primaryLanguageVisibility).toBe("hidden");
  });

  it("leaves contextProvenance undefined when vaultContext has no sourceEntity or neighbors", () => {
    const gen = getGenerator("npc");
    const draft = gen.mapOutputToDraft(
      { title: "X", summary: "s", lore: "l", labels: [] },
      run("npc"),
    );
    expect(draft.contextProvenance).toBeUndefined();
  });
});

describe("buildPrompt template injection", () => {
  const ctxWithTemplate = (applyTemplate: boolean) => ({
    categoryLabels: [],
    applyTemplate,
    templateOutline:
      "## Overview\nA short explanation of this section.\n\n## Secrets\nHidden details for the GM.",
    neighbors: [],
    worldSample: [],
    existingTitles: [],
    labelSuggestions: [],
    includedContext: [],
  });

  it("includes the template outline in the prompt when applyTemplate is true", () => {
    for (const id of ["npc", "faction", "settlement", "magic-item"] as const) {
      const prompt = getGenerator(id).buildPrompt(
        run(id, { vaultContext: ctxWithTemplate(true) }),
      );
      expect(prompt).toContain(
        'Structure the "lore" field using the template guidance below',
      );
      expect(prompt).toContain("<template_guidance>\n## Overview");
      expect(prompt).toContain("A short explanation of this section.");
      expect(prompt).toContain(
        "Do not reproduce explanatory text, placeholders, questions, examples, or XML tags from <template_guidance> in the generated lore.",
      );
    }
  });

  it("omits the template block when applyTemplate is false", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", { vaultContext: ctxWithTemplate(false) }),
    );
    expect(prompt).not.toContain("## Overview");
  });

  it("omits the template block when no outline is supplied", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: true,
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(prompt).not.toContain("follow this template");
  });

  it("defers the generic lore checklist to the template when one is present", () => {
    const withTpl = getGenerator("npc").buildPrompt(
      run("npc", { vaultContext: ctxWithTemplate(true) }),
    );
    // generic checklist suppressed, template-fill guidance used instead
    expect(withTpl).not.toContain('The "lore" field should include:');
    expect(withTpl).toContain("Fill every section of the template above");

    const withoutTpl = getGenerator("npc").buildPrompt(
      run("npc", { vaultContext: ctxWithTemplate(false) }),
    );
    expect(withoutTpl).toContain('The "lore" field should include:');
  });

  it("omits the stock exemplar's conflicting lore headings once a template is applied", () => {
    const withTpl = getGenerator("npc").buildPrompt(
      run("npc", { vaultContext: ctxWithTemplate(true) }),
    );
    // The stock NPC exemplar's own headings ("## Who She Is", "## Secret",
    // "## Hook") must not appear once a template supplies a different set —
    // showing both would give the model two competing heading sets.
    expect(withTpl).not.toContain("## Who She Is");
    expect(withTpl).not.toContain("Hesper Quayle");

    const withoutTpl = getGenerator("npc").buildPrompt(
      run("npc", { vaultContext: ctxWithTemplate(false) }),
    );
    expect(withoutTpl).toContain("Hesper Quayle");
  });
});

describe("buildPrompt quality + schema", () => {
  it("includes a connections field in the output schema", () => {
    const prompt = getGenerator("npc").buildPrompt(run("npc"));
    expect(prompt).toContain('"connections"');
    expect(prompt).toContain("EXACT title");
  });

  it("includes a few-shot exemplar for every generator", () => {
    for (const id of [
      "npc",
      "faction",
      "settlement",
      "magic-item",
      "event",
    ] as const) {
      const prompt = getGenerator(id).buildPrompt(run(id));
      expect(prompt).toContain("Example (illustrative only");
    }
  });

  it("defines a parseable JSON exemplar for every supported generator id", () => {
    for (const id of SUPPORTED_GENERATOR_IDS) {
      expect(EXEMPLARS[id]).toBeDefined();
      expect(() => JSON.parse(EXEMPLARS[id])).not.toThrow();
    }
  });

  it("carries the system instruction quality rubric", () => {
    expect(SYSTEM_INSTRUCTION).toMatch(/show through action/i);
    expect(SYSTEM_INSTRUCTION).toMatch(/avoid clich/i);
  });

  it("asks the model to ground in the world when context is present", () => {
    const grounded = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [
            {
              id: "w1",
              title: "Aranyvér",
              type: "faction",
              contentExcerpt: "x",
            },
          ],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(grounded).toContain("weave in at least one entity");

    const empty = getGenerator("npc").buildPrompt(run("npc"));
    expect(empty).toContain('leave "connections" as an empty array');
  });

  it("surfaces Preferences (explicit dropdown selections) right after the instructions, ahead of the generic world context", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        instructions: "helper utility unit",
        options: { race: "Robot", role: "Utility unit" },
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [
            {
              id: "w1",
              title: "Aranyvér",
              type: "faction",
              contentExcerpt: "x",
            },
          ],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    const preferencesIndex = prompt.indexOf("Preferences:");
    const worldGroundingIndex = prompt.indexOf(
      "Existing entities in this world",
    );
    expect(preferencesIndex).toBeGreaterThan(-1);
    expect(worldGroundingIndex).toBeGreaterThan(-1);
    expect(preferencesIndex).toBeLessThan(worldGroundingIndex);
  });
});

describe("buildPrompt cultural naming", () => {
  it("instructs the model to match the world's naming conventions", () => {
    const prompt = getGenerator("npc").buildPrompt(run("npc"));
    expect(prompt).toContain("naming conventions");
    expect(prompt).toContain("do not default to generic");
  });

  it("points to the example entities when world context is present", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [
            {
              id: "w1",
              title: "Aranyvér",
              type: "character",
              contentExcerpt: "x",
            },
          ],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(prompt).toContain(
      "Infer the naming style from the example entities",
    );
  });

  it("tells the model which name patterns the vault already overuses", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: ["Kaelthorn", "Kaelwyn", "Kaelorin"],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(prompt).toContain('"kae-"');
    expect(prompt).toContain("clearly different sound");
  });

  it("omits the overused-pattern note for a varied vault", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: ["Mira", "Tolbert", "Zhao Lin"],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(prompt).not.toContain("clearly different sound");
  });

  it("shows the world's own names as style examples", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
          nameExamples: ["Aranyvér", "Eszter", "Darvold"],
        },
      }),
    );
    expect(prompt).toContain("Aranyvér, Eszter, Darvold");
    expect(prompt).toContain("do not reuse or lightly alter");
  });

  it("omits the examples when there are none", () => {
    const prompt = getGenerator("npc").buildPrompt(run("npc"));
    expect(prompt).not.toContain("Existing names from this world");
  });

  it("drops examples and pattern guidance when a Primary Language is selected", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          labelSuggestions: [],
          includedContext: [],
          nameExamples: ["Aranyvér"],
          existingTitles: ["Kaelthorn", "Kaelwyn", "Kaelorin"],
          selectedLanguage: {
            id: "l1",
            title: "Old Tongue",
            type: "language",
            contentExcerpt: "x",
            legacy: false,
          },
        },
      }),
    );
    expect(prompt).not.toContain("Aranyvér");
    expect(prompt).not.toContain("clearly different sound");
  });

  it("drops the style examples on refinement turns", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        interaction: { input: "make it darker" },
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
          nameExamples: ["Aranyvér"],
        },
      }),
    );
    expect(prompt).not.toContain("Aranyvér");
  });

  it("includes the culture's recorded naming conventions", () => {
    const base = {
      categoryLabels: [],
      applyTemplate: false,
      neighbors: [],
      worldSample: [],
      existingTitles: [],
      labelSuggestions: [],
      includedContext: [],
      cultureNaming: {
        culture: "Stormber",
        guidance: ["Drawing inspiration from the Magyar people."],
      },
    };
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", { vaultContext: base as never }),
    );
    expect(prompt).toContain("Stormber");
    expect(prompt).toContain("Drawing inspiration from the Magyar people.");
    const refine = getGenerator("npc").buildPrompt(
      run("npc", {
        interaction: { input: "darker" },
        vaultContext: base as never,
      }),
    );
    expect(refine).not.toContain("Magyar");
  });

  it("offers the pre-pass name, but not on refinement turns", () => {
    const fresh = getGenerator("npc").buildPrompt(
      run("npc", { nameSuggestion: "Yusra Odell" }),
    );
    expect(fresh).toContain('Use "Yusra Odell" as this entity\'s name');
    const refine = getGenerator("npc").buildPrompt(
      run("npc", {
        nameSuggestion: "Yusra Odell",
        interaction: { input: "darker" },
      }),
    );
    expect(refine).not.toContain("Yusra Odell");
  });

  it("uses only an explicitly selected legacy language", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
          selectedLanguage: {
            id: "l1",
            title: "Elvish",
            type: "note",
            contentExcerpt: "Glossary: stars = elen",
            legacy: true,
          },
        },
      }),
    );
    expect(prompt).toContain("Primary Language — Elvish:");
    expect(prompt).toContain("Legacy readable notes");
    expect(prompt).toContain("Elvish");
    expect(prompt).toContain("explicitly selected Primary Language");
  });

  it("renders populated structured language guidance without placeholders", () => {
    const prompt = getGenerator("settlement").buildPrompt(
      run("settlement", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: ["languages"],
          selectedLanguage: {
            id: "l1",
            title: "Lemari",
            type: "note",
            contentExcerpt: "",
            legacy: false,
            languageProfileVersion: 1,
            languageProfile: {
              inputs: {
                genre: "Fantasy",
                tone: "Lyrical",
                role: "Common Speech",
                structure: "Suffix-heavy",
              },
              phonology: {
                consonants: ["l", "m"],
                vowels: ["a", "e"],
                phonotactics: ["CV"],
              },
              naming: {
                placeNamePatterns: ["River root + -a"],
                examples: [
                  { name: "Lema", meaning: "river town", use: "place" },
                ],
              },
              lexicon: [
                { word: "lem", pronunciation: "LEHM", meaning: "river" },
              ],
              grammar: {
                examples: [
                  {
                    text: "Lem na",
                    pronunciation: "LEHM nah",
                    translation: "By the river",
                  },
                ],
              },
              register: { role: "Common Speech" },
              tableUseTips: ["Use open vowels."],
            },
          },
        },
      }),
    );

    expect(prompt).toContain("Place-name patterns: River root + -a");
    expect(prompt).toContain("lem = river");
    expect(prompt).not.toContain("Not specified");
    expect(prompt).toContain("must visibly follow the supplied rules");
  });

  it("injects no authoritative language guidance when none is selected", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );

    expect(prompt).not.toContain("Primary Language");
  });
});

describe("buildPrompt campaign date", () => {
  const baseCtx = (): GeneratorVaultContext => ({
    categoryLabels: [],
    applyTemplate: false,
    neighbors: [],
    worldSample: [],
    existingTitles: [],
    labelSuggestions: [],
    includedContext: [],
  });

  it("includes the current campaign date when provided", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: { ...baseCtx(), themeName: "X", currentDate: "1247 AE" },
      }),
    );
    expect(prompt).toContain("Current campaign date: 1247 AE");
  });

  it("omits the date line when no campaign date is set", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", { vaultContext: baseCtx() }),
    );
    expect(prompt).not.toContain("Current campaign date");
  });
});

describe("plot twist source context", () => {
  it("uses the contextual source entity as the premise when no premise is supplied", () => {
    const prompt = getGenerator("plot-twist").buildPrompt(
      run("plot-twist", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          sourceEntity: {
            id: "quest-1",
            title: "The Silent Bell",
            type: "event",
            contentExcerpt:
              "The bell rings only when someone is about to vanish.",
            loreExcerpt: "A forgotten watchtower keeps the village awake.",
          },
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: ["source"],
        },
      }),
    );

    expect(prompt).toContain(
      "Current situation / premise: The Silent Bell: The bell rings only when someone is about to vanish.",
    );
  });
});

describe("buildPrompt source entity", () => {
  it("includes both the content and lore of the source entity for every generator", () => {
    for (const id of ["npc", "faction", "settlement", "magic-item"] as const) {
      const prompt = getGenerator(id).buildPrompt(
        run(id, {
          vaultContext: {
            categoryLabels: [],
            applyTemplate: false,
            neighbors: [],
            worldSample: [],
            existingTitles: [],
            labelSuggestions: [],
            includedContext: [],
            sourceEntity: {
              id: "s1",
              title: "Lord Aric",
              type: "character",
              contentExcerpt: "A grim border lord.",
              loreExcerpt:
                "Secretly bankrupt and beholden to a smuggling ring.",
            },
          },
        }),
      );
      expect(prompt).toContain("A grim border lord.");
      expect(prompt).toContain(
        "Lore: Secretly bankrupt and beholden to a smuggling ring.",
      );
    }
  });

  it("requires a mandatory connection and lore mention of the source entity, and resolves unnamed relational terms to it", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        instructions: "helper utility unit that is slaved to its master",
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: [],
          labelSuggestions: [],
          includedContext: [],
          sourceEntity: {
            id: "s1",
            title: "Unit Seven (Archivist)",
            type: "character",
            contentExcerpt: "A deteriorating synthetic consciousness.",
          },
        },
      }),
    );
    expect(prompt).toContain(
      'mention "Unit Seven (Archivist)" by its exact name at least once in "lore"',
    );
    expect(prompt).toContain('"targetTitle": "Unit Seven (Archivist)"');
    expect(prompt).toContain("clearly distinct from");
    expect(prompt).toContain(
      'that relationship is with the Source Entity below, "Unit Seven (Archivist)"',
    );
  });

  it("clarifies the banned-name list only restricts the new entity's title, not references to existing entities", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", {
        vaultContext: {
          categoryLabels: [],
          applyTemplate: false,
          neighbors: [],
          worldSample: [],
          existingTitles: ["Unit Seven (Archivist)"],
          labelSuggestions: [],
          includedContext: [],
        },
      }),
    );
    expect(prompt).toContain('applies only to the "title"');
    expect(prompt).toContain("may still be referenced normally elsewhere");
  });

  it("adapts biological lore categories for a synthetic/robot character", () => {
    const withRobot = getGenerator("npc").buildPrompt(
      run("npc", { options: { race: "Robot" } }),
    );
    expect(withRobot).toContain("synthetic/mechanical being");
    expect(withRobot).toContain("chassis or frame model");

    const withHuman = getGenerator("npc").buildPrompt(
      run("npc", { options: { race: "Human" } }),
    );
    expect(withHuman).not.toContain("synthetic/mechanical being");
  });
});

describe("buildPrompt world grounding", () => {
  const ctxWithWorld = (worldSample: GeneratorVaultContext["worldSample"]) => ({
    categoryLabels: [],
    applyTemplate: false,
    neighbors: [],
    worldSample,
    existingTitles: [],
    labelSuggestions: [],
    includedContext: [],
  });

  it("injects existing world entities as positive grounding", () => {
    for (const id of ["npc", "faction", "settlement", "magic-item"] as const) {
      const prompt = getGenerator(id).buildPrompt(
        run(id, {
          vaultContext: ctxWithWorld([
            {
              id: "e1",
              title: "Ironhold Keep",
              type: "location",
              contentExcerpt: "A mountain fortress.",
            },
          ]),
        }),
      );
      expect(prompt).toContain("Existing entities in this world");
      expect(prompt).toContain("Ironhold Keep");
      expect(prompt).toContain("A mountain fortress.");
    }
  });

  it("omits the world block when no sample is present", () => {
    const prompt = getGenerator("npc").buildPrompt(
      run("npc", { vaultContext: ctxWithWorld([]) }),
    );
    expect(prompt).not.toContain("Existing entities in this world");
  });
});

describe("isTitleBanned", () => {
  const banned = ["Vane", "Archmage Elara Voss", "Dávid Farkas"];

  it("catches hyphenated/compound derivatives of a banned token", () => {
    expect(isTitleBanned("Vane-Smithe", banned)).toBe(true);
    expect(isTitleBanned("Lord Vane", banned)).toBe(true);
    expect(isTitleBanned("Vane", banned)).toBe(true);
  });

  it("does not flag substrings inside a larger word", () => {
    expect(isTitleBanned("Vanessa", banned)).toBe(false);
    expect(isTitleBanned("Vanguard", banned)).toBe(false);
  });

  it("matches multi-word and accented banned names", () => {
    expect(isTitleBanned("Archmage Elara Voss", banned)).toBe(true);
    expect(isTitleBanned("Dávid Farkas the Bold", banned)).toBe(true);
  });

  it("is case-insensitive and returns false for clean names", () => {
    expect(isTitleBanned("VANE-smithe", banned)).toBe(true);
    expect(isTitleBanned("Aric Thornfield", banned)).toBe(false);
  });
});

describe("generator id -> vault category mapping (FR-041)", () => {
  it("maps each generator to its distinct vault category", () => {
    expect(GENERATOR_ENTITY_TYPE).toEqual({
      "mystery-investigation": "note",
      business: "faction",
      npc: "character",
      faction: "faction",
      "faction-roster": "note",
      settlement: "location",
      "magic-item": "item",
      "magic-system": "note",
      "minor-magic-item": "item",
      artifact: "item",
      event: "event",
      ship: "location",
      language: "note",
      "news-sheet": "note",
      dungeon: "location",
      adventure: "note",
      quest: "event",
      rumour: "note",
      puzzle: "note",
      "plot-twist": "note",
      villain: "character",
      world: "location",
      "council-vote": "note",
      "secret-society": "faction",
      "star-system": "location",
      constellation: "note",
      "alien-race": "creature",
      creature: "creature",
      "random-table": "table",
      encounter: "note",
      heist: "note",
      holiday: "note",
      tome: "item",
      "point-crawl": "note",
      "one-shot": "note",
    });
  });

  it("draft entityType uses the mapped vault category, not the generator id", () => {
    expect(
      getGenerator("npc").mapOutputToDraft(
        { title: "X", summary: "", lore: "", labels: [] },
        run("npc"),
      ).entityType,
    ).toBe("character");
    expect(
      getGenerator("settlement").mapOutputToDraft(
        { title: "X", summary: "", lore: "", labels: [] },
        run("settlement"),
      ).entityType,
    ).toBe("location");
    expect(
      getGenerator("magic-item").mapOutputToDraft(
        { title: "X", summary: "", lore: "", labels: [] },
        run("magic-item"),
      ).entityType,
    ).toBe("item");
  });

  it("falls back to note when the mapped category is absent", () => {
    expect(resolveEntityType("npc", ["note", "place"])).toBe("note");
  });

  it("falls back to the first available category when note is absent", () => {
    expect(resolveEntityType("npc", ["place", "thing"])).toBe("place");
  });

  it("uses the mapped category when present in the campaign", () => {
    expect(resolveEntityType("settlement", ["character", "location"])).toBe(
      "location",
    );
  });
});

describe("tome generator", () => {
  it("builds and generates a tome draft with item entityType", () => {
    const generator = getGenerator("tome");
    const request = run("tome", {
      options: {
        tomeType: "Occult Treatise / Cosmology",
        format: "Leather-bound Quarto",
        rarity: "Unique Original Manuscript",
      },
    });

    expect(GENERATOR_ENTITY_TYPE.tome).toBe("item");
    const prompt = generator.buildPrompt(request);
    expect(prompt).toContain("Occult Treatise / Cosmology");
    expect(prompt).toContain("Leather-bound Quarto");

    const output = generator.generate(request);
    expect(output.title).toBeTruthy();
    expect(output.content).toContain("### Physical Description & Format");
    expect(output.content).toContain("### Provenance & Transmission");
    expect(output.content).toContain("### Contents & Revelations");
    expect(output.content).toContain("### Risks & Costs of Study");
    expect(output.content).toContain("### Adventure Hooks");
    expect(output.lore).toContain("### At the Table Reference");

    const draft = generator.mapOutputToDraft(output, request);
    expect(draft.entityType).toBe("item");
    expect(draft.labels).toContain("tome");
  });
});

describe("point-crawl generator", () => {
  it("builds and generates a point-crawl draft with note entityType and structured pointCrawl", () => {
    const generator = getGenerator("point-crawl");
    const request = run("point-crawl", {
      options: {
        scale: "Dungeon",
        pointCount: "9",
        density: "Highly interconnected",
        dangerLevel: "High / Deadly",
        secretFrequency: "Frequent (3+ secret routes)",
      },
    });

    expect(GENERATOR_ENTITY_TYPE["point-crawl"]).toBe("note");
    const prompt = generator.buildPrompt(request);
    expect(prompt).toContain("Dungeon");
    expect(prompt).toContain("9");
    expect(prompt).toContain("Highly interconnected");

    const output = generator.generate(request);
    expect(output.title).toBeTruthy();
    expect(output.pointCrawl?.nodes).toHaveLength(9);
    expect(output.content).toContain("## Keyed Locations");
    expect(output.lore).toContain("## GM Navigation & Key-Lock Reference");

    const draft = generator.mapOutputToDraft(output, request);
    expect(draft.entityType).toBe("note");
    expect(draft.pointCrawl?.nodes).toHaveLength(9);
    expect(draft.labels).toContain("point-crawl");
  });
});

describe("story generator concept block", () => {
  it("adds a concept to every scenario generator's prompt", () => {
    for (const id of [
      "adventure",
      "heist",
      "tome",
      "quest",
      "plot-twist",
      "event",
      "encounter",
      "secret-society",
      "faction",
      "puzzle",
      "rumour",
      "news-sheet",
    ] as const) {
      const prompt = getGenerator(id).buildPrompt(
        run(id, { options: { genre: "Pirate", tone: "Tense" } }),
      );
      expect(prompt, id).toContain("Concept constraints for this case");
    }
  });

  it("uses the adventure theme when rolling concepts without explicit genre or vault context", () => {
    let rngCalls = 0;
    const prompt = contextChain(run("adventure", { themeId: "pirate" }), () => {
      rngCalls += 1;
      return 0.85;
    });

    expect(rngCalls).toBeGreaterThan(0);
    expect(prompt).toContain(
      "- Distinctive element: a water-powered mill that the whole valley depends on and quarrels over",
    );
  });

  it("leaves generators that make a thing or a person without a concept", () => {
    for (const id of [
      "npc",
      "magic-item",
      "creature",
      "ship",
      "dungeon",
    ] as const) {
      const prompt = getGenerator(id).buildPrompt(run(id));
      expect(prompt, id).not.toContain("Concept constraints for this case");
    }
  });

  it("asks multi-item generators to spread the concept, and only those", () => {
    for (const id of ["rumour", "news-sheet"] as const) {
      expect(getGenerator(id).buildPrompt(run(id)), id).toContain(
        "Spread these choices across them",
      );
    }
    expect(getGenerator("quest").buildPrompt(run("quest"))).not.toContain(
      "Spread these choices across them",
    );
  });

  it("gives campaign news sheets the shared reporting rules (#6711)", () => {
    expect(getGenerator("news-sheet").buildPrompt(run("news-sheet"))).toContain(
      NEWS_SHEET_REPORTING_RULES,
    );
    expect(getGenerator("rumour").buildPrompt(run("rumour"))).not.toContain(
      NEWS_SHEET_REPORTING_RULES,
    );
  });

  it("returns the same concept for repeated calls on one request", () => {
    const request = run("heist", { options: { genre: "Cosmic Horror" } });
    // Pin the random source so a fresh roll would pick different entries.
    let value = 0;
    let rngCalls = 0;
    const rng = () => {
      rngCalls += 1;
      return value;
    };
    const first = contextChain(request, rng);
    const callsAfterFirst = rngCalls;
    expect(callsAfterFirst).toBeGreaterThan(0);
    expect(first).toContain(
      "- Situation: someone the party trusts is not who they claim to be",
    );

    value = 0.99;
    expect(contextChain(request, rng)).toBe(first);
    expect(rngCalls).toBe(callsAfterFirst);
  });

  it("adds no concept to a refinement of an existing entity", () => {
    const prompt = getGenerator("adventure").buildPrompt(
      run("adventure", { interaction: { input: "make it darker" } }),
    );
    expect(prompt).not.toContain("Concept constraints for this case");
  });
});

describe("rumourGroundingRule", () => {
  const record = (id: string, title: string, type: string) => ({
    id,
    title,
    type,
    contentExcerpt: "",
  });
  const ctx = (overrides: Record<string, unknown> = {}) =>
    ({
      categoryLabels: [],
      neighbors: [],
      worldSample: [],
      existingTitles: [],
      labelSuggestions: [],
      includedContext: [],
      ...overrides,
    }) as never;

  it("lists source, neighbour and world entities once each by exact name", () => {
    const rule = rumourGroundingRule({
      vaultContext: ctx({
        sourceEntity: record("a", "Saltmere Harbour", "location"),
        neighbors: [record("b", "The Tidewardens", "faction")],
        worldSample: [
          record("b", "The Tidewardens", "faction"),
          record("c", "Marrow Vane", "character"),
        ],
      }),
    } as never);
    expect(rule).toContain("- Saltmere Harbour (location)");
    expect(rule).toContain("- Marrow Vane (character)");
    expect(rule.match(/The Tidewardens/g)).toHaveLength(1);
    expect(rule).toContain("At least 3 of the six rumours");
    expect(rule).toContain("no single entity may be the Lead of more than two");
  });

  it("caps the required lead count at four and scales it down for short lists", () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      record(`id${i}`, `Entity ${i}`, "location"),
    );
    expect(
      rumourGroundingRule({
        vaultContext: ctx({
          sourceEntity: many[0],
          worldSample: many.slice(1),
        }),
      } as never),
    ).toContain("At least 4 of the six rumours");
    expect(
      rumourGroundingRule({
        vaultContext: ctx({ sourceEntity: many[0] }),
      } as never),
    ).toContain("At least 1 of the six rumours");
  });

  it("adds nothing when there is no vault context or no entities", () => {
    expect(rumourGroundingRule({} as never)).toBe("");
    expect(rumourGroundingRule({ vaultContext: ctx() } as never)).toBe("");
  });

  it("reaches the rumour prompt even when the soft world block is suppressed", () => {
    const prompt = getGenerator("rumour").buildPrompt({
      generatorId: "rumour",
      themeId: "fantasy",
      instructions: "",
      options: {},
      useAI: true,
      interaction: { input: "x", store: true },
      vaultContext: ctx({
        sourceEntity: record("a", "Saltmere Harbour", "location"),
      }),
    } as never);
    expect(prompt).toContain("[WORLD GROUNDING");
    expect(prompt).toContain("- Saltmere Harbour (location)");
  });
});

describe("in-app NPC background and human-only race omission", () => {
  it("exposes background with Random / Any on the npc generator definition", () => {
    const npc = getGenerator("npc");
    expect(npc.defaults.background).toBe("");
    for (const optionId of ["race", "background", "role"] as const) {
      const option = npc.options.find((o) => o.id === optionId);
      expect(option?.choices?.[0]).toEqual({
        value: "",
        label: "Random / Any",
      });
    }
  });

  it("omits race from npcPrompt and generate on human-only themeIds even if stale race is passed", () => {
    const npc = getGenerator("npc");
    for (const themeId of [
      "modern",
      "modern_dark",
      "western",
      "pirate",
      "cosmic_horror",
    ]) {
      const request = run("npc", {
        themeId,
        options: {
          race: "Android",
          background: "Whistleblower",
          role: "Investigator",
        },
      });
      const prompt = npc.buildPrompt(request);
      expect(prompt).not.toContain("- race:");
      expect(prompt).not.toContain("synthetic/mechanical being");
      expect(prompt).toContain("- background: Whistleblower");

      const local = npc.generate(request);
      expect(local.summary.toLowerCase()).not.toContain("android");
      expect(local.summary.toLowerCase()).not.toContain("human");
      expect(local.summary.toLowerCase()).toContain("whistleblower");
      expect(local.lore.toLowerCase()).not.toContain("android");
      expect(local.lore).toContain("Whistleblower");
      expect(local.labels).toEqual(["Investigator", "Whistleblower"]);
    }
  });

  it("includes race, role, and background on multi-species themeIds", () => {
    const npc = getGenerator("npc");
    const request = run("npc", {
      themeId: "scifi",
      options: {
        race: "Android",
        background: "Colony-Born",
        role: "Free Trader",
      },
    });
    const prompt = npc.buildPrompt(request);
    expect(prompt).toContain("- race: Android");
    expect(prompt).toContain("- background: Colony-Born");
    expect(prompt).toContain("synthetic/mechanical being");

    const local = npc.generate(request);
    expect(local.summary.toLowerCase()).toContain("android");
    expect(local.summary.toLowerCase()).toContain("colony-born");
    expect(local.labels).toEqual(["Android", "Free Trader", "Colony-Born"]);
  });
});

describe("one-shot registry definition", () => {
  it("registers one-shot mapped to note with OneShotFormFields options", () => {
    expect(isSupportedGenerator("one-shot")).toBe(true);
    expect(GENERATOR_ENTITY_TYPE["one-shot"]).toBe("note");
    const def = getGenerator("one-shot");
    expect(def.id).toBe("one-shot");
    expect(def.entityType).toBe("note");
    expect(def.options.map((o) => o.id)).toEqual([
      "genre",
      "durationHours",
      "partySize",
      "emphasis",
      "structure",
      "system",
      "partyLevel",
      "tone",
      "premise",
      "boundaries",
    ]);
    const partyLevel = def.options.find((o) => o.id === "partyLevel");
    expect(partyLevel?.visibleWhen).toEqual({
      optionId: "system",
      notValues: ["System-neutral"],
    });
    expect(def.defaults).toMatchObject({
      genre: "",
      durationHours: "3",
      partySize: "4",
      emphasis: "Investigation / mystery",
      structure: "Three-act",
      system: "System-neutral",
    });
  });

  it("generates a local one-shot and preserves structured oneShot and oneShotMeta in draft mapping", () => {
    const def = getGenerator("one-shot");
    const request = run("one-shot", {
      themeId: "scifi",
      options: {
        durationHours: "2",
        partySize: "5",
        emphasis: "Action",
        structure: "Three-act",
        system: "System-neutral",
      },
    });
    const output = def.generate(request);
    expect(output.oneShot).toBeDefined();
    expect(output.oneShot?.genre).toBe("Sci-Fi / Space Opera");
    expect(output.oneShot?.durationMinutes).toBe(120);
    expect(output.oneShot?.partySize).toBe(5);
    expect(output.oneShotMeta?.aiFallback).toBe(false);
    expect(
      def.generate(run("one-shot", { useAI: true })).oneShotMeta?.aiFallback,
    ).toBe(true);

    const draft = def.mapOutputToDraft(output, request);
    expect(draft.entityType).toBe("note");
    expect(draft.oneShot).toEqual(output.oneShot);
    expect(draft.oneShotMeta).toEqual(output.oneShotMeta);
    expect(def.buildPrompt(request)).toContain("Sci-Fi / Space Opera");
  });
});
