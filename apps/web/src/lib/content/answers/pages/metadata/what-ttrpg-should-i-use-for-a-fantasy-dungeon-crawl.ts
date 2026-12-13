import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl.ts reuses this summary.
 */
const discovery = {
  id: "answer-dungeon-crawl-system-selection",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection"],
  primaryIntent: "choose a tabletop rpg system for a fantasy dungeon crawl",
  intentAliases: [
    "best rpg systems for dungeon crawling",
    "what ttrpg for a dungeon crawl",
    "what ttrpg should i use for a fantasy dungeon crawl",
    "rpg like dnd but simpler for dungeon crawls",
    "old-school dungeon crawl rpg",
    "shadowdark vs dungeon crawl classics",
  ],
  uniqueValue:
    "Matches six mechanically distinct systems to the dungeon experience each produces, so a group picks by lethality, crunch, and magic style rather than by popularity.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-space-opera-system-selection",
    "answer-system-selection",
    "answer-solo-rpg-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-space-opera-system-selection",
      reason:
        "Sibling vibe-to-system chooser for colourful space opera; this page owns dungeon-crawl system choice and links across rather than repeating the pattern.",
    },
    {
      with: "answer-solo-rpg-system-selection",
      reason:
        "That page evaluates systems and emulators specifically for solitary play; this page evaluates group systems for fantasy dungeon crawling.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-system-should-we-try-instead-of-dnd",
  "what-rpg-system-is-good-for-solo-play",
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "how-do-you-design-rpg-puzzles-that-do-not-stall-the-game",
  "what-rpg-feels-like-dnd-but-is-simpler",
  "what-rpg-should-i-use-for-tactical-combat",
  "what-rpg-should-i-play-for-investigative-horror",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "what-ttrpg-should-i-play-for-a-pirate-campaign",
  "what-are-the-best-classless-fantasy-rpgs-with-skill-based-progression",
  "what-are-the-classic-must-play-tabletop-rpg-adventures",
];

const summary: AnswerSummary = {
  slug: "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  question: "What TTRPG should I use for a fantasy dungeon crawl?",
  kind: "comparison",
  shortAnswer:
    "There is no single best system for fantasy dungeon crawling: the right pick depends on the crawl your group wants. For fast, dangerous old-school exploration with modern rules, Shadowdark; for gonzo magic and lethal funnel play, Dungeon Crawl Classics; for a game where the dungeon itself is the whole campaign, His Majesty the Worm; for very light, improvisable play, EZD6; for grim, stylish doom, Mörk Borg; and for tactical combat with deep character builds, Pathfinder Second Edition or D&D itself.",
  category: "getting-started",
  publishedAt: "2026-09-17",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Match the system to your dungeon: fast old-school delves, gonzo funnel play, megadungeon campaigns, rules-light improv, grim doom or tactical combat.",
  },
};

export default { summary, discovery, relatedAnswers };
