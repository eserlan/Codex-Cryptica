import { describe, it, expect, vi } from "vitest";
import {
  randomIdeaCategories,
  pickNextCategory,
  pickRandomIdeaTheme,
  themeToHubGenre,
  type RandomIdeaCategory,
} from "./random-idea";
import type { DefaultGeneratorEngine } from "./generator-engine";
import { factionConfig } from "generator-engine";
import {
  HUMAN_ONLY_NPC_THEMES,
  npcConfig,
  npcThemeConfig,
} from "generator-engine";
import { socialHubConfig } from "generator-engine";
import { nationConfig } from "generator-engine";

describe("randomIdeaCategories", () => {
  it("contains exactly the standalone generator pool", () => {
    expect(randomIdeaCategories.map((c) => c.key).sort()).toEqual([
      "artifact",
      "business",
      "comic-book-event",
      "council-vote",
      "creature",
      "deity",
      "encounter",
      "faction",
      "heist",
      "holiday",
      "magic-system",
      "minor-magic-item",
      "mystery-investigation",
      "nation",
      "npc",
      "origin",
      "pantheon",
      "point-crawl",
      "quest",
      "secret-society",
      "social-hub",
      "tome",
      "villain",
    ]);
  });

  it("never includes name generators or context-dependent generators", () => {
    const keys = randomIdeaCategories.map((c) => c.key as string);
    expect(keys).not.toContain("names");
    expect(keys).not.toContain("fantasy-names");
    expect(keys).not.toContain("session-context");
  });

  it("dispatches each category to the matching engine method with the given theme", async () => {
    const engine = {
      generateFaction: vi.fn().mockResolvedValue("faction-result"),
      generateNation: vi.fn().mockResolvedValue("nation-result"),
      generateNPC: vi.fn().mockResolvedValue("npc-result"),
      generateQuestHook: vi.fn().mockResolvedValue("quest-result"),
      generateVillain: vi.fn().mockResolvedValue("villain-result"),
      generateComicBookEvent: vi
        .fn()
        .mockResolvedValue("comic-book-event-result"),
      generateMinorMagicItem: vi
        .fn()
        .mockResolvedValue("minor-magic-item-result"),
      generateArtifact: vi.fn().mockResolvedValue("artifact-result"),
      generateCouncilVote: vi.fn().mockResolvedValue("council-vote-result"),
      generateHeist: vi.fn().mockResolvedValue("heist-result"),
      generateSecretSociety: vi.fn().mockResolvedValue("secret-society-result"),
      generateSocialHub: vi.fn().mockResolvedValue("social-hub-result"),
      generatePantheon: vi.fn().mockResolvedValue("pantheon-result"),
      generateCreature: vi.fn().mockResolvedValue("creature-result"),
      generateEncounter: vi.fn().mockResolvedValue("encounter-result"),
      generateOrigin: vi.fn().mockResolvedValue("origin-result"),
      generateHoliday: vi.fn().mockResolvedValue("holiday-result"),
      generateTome: vi.fn().mockResolvedValue("tome-result"),
      generatePointCrawl: vi.fn().mockResolvedValue("point-crawl-result"),
      generateBusiness: vi.fn().mockResolvedValue("business-result"),
      generateMysteryInvestigation: vi.fn().mockResolvedValue("mystery-result"),
      generateMagicSystem: vi.fn().mockResolvedValue("magic-system-result"),
    } as unknown as DefaultGeneratorEngine;
    const theme = "Cyberpunk / Corporate";

    for (const category of randomIdeaCategories) {
      await category.generate(engine, true, theme);
    }

    expect(engine.generateFaction).toHaveBeenCalledWith({
      useAI: true,
      theme,
    });
    expect(engine.generateMysteryInvestigation).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateMagicSystem).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateNation).toHaveBeenCalledWith({
      useAI: true,
      genre: "Cyberpunk",
    });
    expect(engine.generateNPC).toHaveBeenCalledWith(
      expect.objectContaining({
        useAI: true,
        theme,
        ancestry: expect.any(String),
        role: expect.any(String),
        alignment: expect.any(String),
      }),
    );
    expect(engine.generateQuestHook).toHaveBeenCalledWith({
      useAI: true,
      genre: "Cyberpunk",
    });
    expect(engine.generateVillain).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateMinorMagicItem).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateArtifact).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateCouncilVote).toHaveBeenCalledWith({
      useAI: true,
    });
    expect(engine.generateComicBookEvent).toHaveBeenCalledWith({
      useAI: true,
    });
    expect(engine.generateHeist).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateSecretSociety).toHaveBeenCalledWith({
      useAI: true,
      theme,
    });
    expect(engine.generateSocialHub).toHaveBeenCalledWith({
      useAI: true,
      genre: "Cyberpunk",
    });
    expect(engine.generatePantheon).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
      mode: "pantheon",
    });
    expect(engine.generatePantheon).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
      mode: "single",
    });
    expect(engine.generateCreature).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateEncounter).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateOrigin).toHaveBeenCalledWith({
      useAI: true,
    });
    expect(engine.generateHoliday).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateTome).toHaveBeenCalledWith({
      useAI: true,
      theme,
    });
    expect(engine.generatePointCrawl).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
    expect(engine.generateBusiness).toHaveBeenCalledWith({
      useAI: true,
      genre: theme,
    });
  });

  it("rolls NPC inputs from the given theme's tables", async () => {
    const engine = {
      generateNPC: vi.fn().mockResolvedValue("npc-result"),
    } as unknown as DefaultGeneratorEngine;
    const theme = "Post-Apocalyptic";
    const npc = randomIdeaCategories.find((c) => c.key === "npc")!;

    await npc.generate(engine, true, theme);

    const options = (engine.generateNPC as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(npcThemeConfig.ancestries[theme]).toContain(options.ancestry);
    expect(npcThemeConfig.backgrounds[theme]).toContain(options.background);
    expect(npcThemeConfig.roles[theme]).toContain(options.role);
    expect(npcThemeConfig.moralities[theme].map((m) => m.id)).toContain(
      options.alignment,
    );
  });

  it("omits ancestry and includes a themed background for human-only NPC themes", async () => {
    const npc = randomIdeaCategories.find((c) => c.key === "npc")!;
    for (const theme of HUMAN_ONLY_NPC_THEMES) {
      const engine = {
        generateNPC: vi.fn().mockResolvedValue("npc-result"),
      } as unknown as DefaultGeneratorEngine;
      await npc.generate(engine, false, theme);
      const options = (engine.generateNPC as ReturnType<typeof vi.fn>).mock
        .calls[0][0];
      expect(options).not.toHaveProperty("ancestry");
      expect(npcThemeConfig.backgrounds[theme]).toContain(options.background);
      expect(npcThemeConfig.roles[theme]).toContain(options.role);
    }
  });

  it("keeps the NPC roll usable for canonical themes without NPC-specific pools", async () => {
    const engine = {
      generateNPC: vi.fn().mockResolvedValue("npc-result"),
    } as unknown as DefaultGeneratorEngine;
    const npc = randomIdeaCategories.find((c) => c.key === "npc")!;

    await npc.generate(engine, false, "Superhero / Comic Book");

    const options = (engine.generateNPC as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(npcConfig.races).toContain(options.ancestry);
    expect(npcConfig.backgrounds).toContain(options.background);
    expect(npcConfig.roles).toContain(options.role);
    expect(npcConfig.alignments).toContain(options.alignment);
  });

  it("forwards useAI false to the engine", async () => {
    const engine = {
      generateQuestHook: vi.fn().mockResolvedValue("quest-result"),
    } as unknown as DefaultGeneratorEngine;
    const quest = randomIdeaCategories.find((c) => c.key === "quest")!;

    await quest.generate(engine, false, "Classic Fantasy");

    expect(engine.generateQuestHook).toHaveBeenCalledWith(
      expect.objectContaining({ useAI: false }),
    );
  });
});

describe("themeToHubGenre", () => {
  it("maps every canonical theme to a valid social hub and nation genre", () => {
    for (const theme of factionConfig.themes) {
      const genre = themeToHubGenre[theme];
      expect(genre, `missing genre mapping for theme: ${theme}`).toBeDefined();
      expect(socialHubConfig.genres).toContain(genre);
      expect(nationConfig.genres).toContain(genre);
    }
  });
});

describe("pickRandomIdeaTheme", () => {
  it("picks from the canonical theme list", () => {
    expect(pickRandomIdeaTheme(() => 0)).toBe(factionConfig.themes[0]);
    expect(pickRandomIdeaTheme(() => 0.999)).toBe(
      factionConfig.themes[factionConfig.themes.length - 1],
    );
  });
});

describe("pickNextCategory", () => {
  const byKey = (key: RandomIdeaCategory["key"]) =>
    randomIdeaCategories.find((c) => c.key === key)!;

  it("picks from the full pool on the first roll", () => {
    expect(pickNextCategory(null, false, () => 0)).toBe(
      randomIdeaCategories[0],
    );
    expect(pickNextCategory(null, false, () => 0.999)).toBe(
      randomIdeaCategories[randomIdeaCategories.length - 1],
    );
  });

  it("keeps the current category for the regenerate-category flow", () => {
    const current = byKey("quest");
    expect(pickNextCategory(current, true)).toBe(current);
  });

  it("falls back to a random pick when keep is requested without a current category", () => {
    expect(pickNextCategory(null, true, () => 0)).toBe(randomIdeaCategories[0]);
  });

  it("never repeats the current category on reroll everything", () => {
    const current = byKey("faction");
    for (let i = 0; i < 50; i++) {
      expect(pickNextCategory(current, false).key).not.toBe("faction");
    }
  });
});
