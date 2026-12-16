import type { DefaultGeneratorEngine } from "./generator-engine";
import { pickFrom, type GeneratorOutput } from "./generator-helpers";
import { factionConfig } from "generator-engine/public-faction";
import {
  isHumanOnlyNpcTheme,
  npcConfig,
  npcThemeConfig,
} from "generator-engine/public-npc";
import { themeToQuestGenre } from "generator-engine/public-quest";

export interface RandomIdeaCategory {
  key:
    | "faction"
    | "nation"
    | "npc"
    | "quest"
    | "villain"
    | "comic-book-event"
    | "minor-magic-item"
    | "artifact"
    | "council-vote"
    | "heist"
    | "secret-society"
    | "social-hub"
    | "pantheon"
    | "deity"
    | "creature"
    | "encounter"
    | "origin"
    | "holiday"
    | "tome"
    | "point-crawl"
    | "business"
    | "mystery-investigation"
    | "magic-system";
  label: string;
  generate: (
    engine: DefaultGeneratorEngine,
    useAI: boolean,
    theme: string,
  ) => Promise<GeneratorOutput>;
}

// Canonical themes are factionConfig.themes; nation and social-hub speak the
// shared genre vocabulary instead, so map theme -> genre for those.
export const themeToHubGenre: Record<string, string> = {
  "Classic Fantasy": "Fantasy",
  Pirate: "Pirate",
  "Cyberpunk / Corporate": "Cyberpunk",
  "Gothic Horror": "Horror",
  "Vampire / Urban Noir": "Vampire",
  "Vampire / Gothic Noir": "Horror",
  "Cosmic Horror": "Cosmic Horror",
  "Sci-Fi / Space Opera": "Sci-Fi",
  "Modern Conspiracy": "Modern",
  "Post-Apocalyptic": "Post-Apocalyptic",
  "Western / Frontier": "Western",
  Steampunk: "Steampunk",
  Lancer: "Lancer",
  "Optimistic Exploration Sci-Fi": "Optimistic Exploration Sci-Fi",
  "Space Opera Resistance": "Space Opera Resistance",
  "Space Western": "Space Western",
  "Superhero / Comic Book": "Superhero / Comic Book",
};

export function pickRandomIdeaTheme(
  random: () => number = Math.random,
): string {
  return factionConfig.themes[
    Math.floor(random() * factionConfig.themes.length)
  ];
}

// The Surprise Me pool: standalone generators only. Name generators and
// anything needing vault/archive/session context stay out by construction.
// Every input a user would normally pick on the generator page is rolled
// randomly here — the engine already randomises any omitted option. The
// theme is rolled (or locked) by the caller so a session can stay coherent.
export const randomIdeaCategories: RandomIdeaCategory[] = [
  {
    key: "faction",
    label: "Faction",
    generate: (engine, useAI, theme) =>
      engine.generateFaction({ theme, useAI }),
  },
  {
    key: "nation",
    label: "Kingdom & Nation",
    generate: (engine, useAI, theme) =>
      engine.generateNation({ genre: themeToHubGenre[theme], useAI }),
  },
  {
    key: "npc",
    label: "NPC",
    generate: (engine, useAI, theme) =>
      engine.generateNPC({
        theme,
        ...(isHumanOnlyNpcTheme(theme)
          ? {}
          : {
              ancestry: pickFrom(
                npcThemeConfig.ancestries[theme] ?? npcConfig.races,
              ),
            }),
        background: pickFrom(
          npcThemeConfig.backgrounds[theme] ?? npcConfig.backgrounds,
        ),
        role: pickFrom(npcThemeConfig.roles[theme] ?? npcConfig.roles),
        alignment: npcThemeConfig.moralities[theme]
          ? pickFrom(npcThemeConfig.moralities[theme]).id
          : pickFrom(npcConfig.alignments),
        useAI,
      }),
  },
  {
    key: "quest",
    label: "Quest Hook",
    generate: (engine, useAI, theme) =>
      engine.generateQuestHook({ genre: themeToQuestGenre[theme], useAI }),
  },
  {
    key: "villain",
    label: "BBEG / Campaign Villain",
    generate: (engine, useAI, theme) =>
      engine.generateVillain({ genre: theme, useAI }),
  },
  {
    key: "comic-book-event",
    label: "Comic Book Event",
    generate: (engine, useAI) => engine.generateComicBookEvent({ useAI }),
  },
  {
    key: "minor-magic-item",
    label: "Minor Magic Item",
    generate: (engine, useAI, theme) =>
      engine.generateMinorMagicItem({ genre: theme, useAI }),
  },
  {
    key: "artifact",
    label: "Artifact / Relic",
    generate: (engine, useAI, theme) =>
      engine.generateArtifact({ genre: theme, useAI }),
  },
  {
    key: "council-vote",
    label: "Council Vote",
    generate: (engine, useAI) => engine.generateCouncilVote({ useAI }),
  },
  {
    key: "heist",
    label: "Heist",
    generate: (engine, useAI, theme) =>
      engine.generateHeist({ genre: theme, useAI }),
  },
  {
    key: "secret-society",
    label: "Secret Society",
    generate: (engine, useAI, theme) =>
      engine.generateSecretSociety({ theme, useAI }),
  },
  {
    key: "social-hub",
    label: "Social Hub",
    generate: (engine, useAI, theme) =>
      engine.generateSocialHub({ genre: themeToHubGenre[theme], useAI }),
  },
  {
    key: "pantheon",
    label: "Pantheon",
    generate: (engine, useAI, theme) =>
      engine.generatePantheon({ genre: theme, mode: "pantheon", useAI }),
  },
  {
    key: "deity",
    label: "Deity",
    generate: (engine, useAI, theme) =>
      engine.generatePantheon({ genre: theme, mode: "single", useAI }),
  },
  {
    key: "creature",
    label: "Creature",
    generate: (engine, useAI, theme) =>
      engine.generateCreature({ genre: theme, useAI }),
  },
  {
    key: "encounter",
    label: "Encounter",
    generate: (engine, useAI, theme) =>
      engine.generateEncounter({ genre: theme, useAI }),
  },
  {
    key: "holiday",
    label: "Holiday & Festival",
    generate: (engine, useAI, theme) =>
      engine.generateHoliday({ genre: theme, useAI }),
  },
  {
    // Superhero / Comic Book only, by design (#3111) — ignores the rolled
    // theme entirely, the same way council-vote does, since this generator
    // has no genre option.
    key: "origin",
    label: "Superhero Origin",
    generate: (engine, useAI) => engine.generateOrigin({ useAI }),
  },
  {
    key: "tome",
    label: "Forbidden Tome",
    generate: (engine, useAI, theme) => engine.generateTome({ theme, useAI }),
  },
  {
    key: "point-crawl",
    label: "Point Crawl",
    generate: (engine, useAI, theme) =>
      engine.generatePointCrawl({ genre: theme, useAI }),
  },
  {
    key: "business",
    label: "Business",
    generate: (engine, useAI, theme) =>
      engine.generateBusiness({ genre: theme, useAI }),
  },
  {
    key: "mystery-investigation",
    label: "Mystery & Investigation",
    generate: (engine, useAI, theme) =>
      engine.generateMysteryInvestigation({ genre: theme, useAI }),
  },
  {
    key: "magic-system",
    label: "Magic System",
    generate: (engine, useAI, theme) =>
      engine.generateMagicSystem({ genre: theme, useAI }),
  },
];

/**
 * Picks the category for the next roll.
 * - "Regenerate [Category]" flow: keep === true returns the current category.
 * - "Reroll Everything" flow: picks a random category, never repeating the
 *   current one so a reroll always visibly changes the idea type.
 */
export function pickNextCategory(
  current: RandomIdeaCategory | null,
  keep: boolean,
  random: () => number = Math.random,
): RandomIdeaCategory {
  if (keep && current) return current;
  const pool = current
    ? randomIdeaCategories.filter((c) => c.key !== current.key)
    : randomIdeaCategories;
  return pool[Math.floor(random() * pool.length)];
}
