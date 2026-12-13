import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-system-is-good-for-solo-play.ts reuses this summary.
 */
const discovery = {
  id: "answer-solo-rpg-system-selection",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection", "solo-rpg"],
  primaryIntent: "what rpg system is good for solo play",
  intentAliases: [
    "best rpg for solo play",
    "tabletop rpg to play alone",
    "solo friendly rpg system",
    "what ttrpg can i play by myself",
    "best fantasy rpg for solo play",
    "rpg with built in solo rules",
    "solo rpg recommendations",
  ],
  uniqueValue:
    "Compares built-for-solo engines, procedural dungeon crawlers across crunch levels, traditional systems with built-in oracles, and emulator overlays by mechanical feel rather than popularity.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-system-selection",
    "answer-dungeon-crawl-system-selection",
    "for-solo-worldbuilding",
    "answer-base-building-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-system-selection",
      reason:
        "That page guides groups leaving D&D across all multiplayer genres; this page evaluates systems specifically designed or adapted for solitary play.",
    },
    {
      with: "answer-space-opera-system-selection",
      reason:
        "That page evaluates systems for over-the-top space opera multiplayer campaigns; this page evaluates systems and emulators across all genres specifically for solitary play.",
    },
    {
      with: "answer-dungeon-crawl-system-selection",
      reason:
        "That page evaluates group systems for fantasy dungeon crawling; this page evaluates systems and emulators specifically for solo play across all genres.",
    },
    {
      with: "answer-simpler-dnd-alternative",
      reason:
        "That page evaluates group systems for simpler fantasy adventure; this page evaluates systems and emulators specifically for solo play.",
    },
    {
      with: "answer-base-building-system-selection",
      reason:
        "The base-building answer evaluates games by persistent home and upgrade rules; this page evaluates systems for solitary play without a GM or group.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-play-a-tabletop-rpg-by-yourself",
  "what-is-a-solo-rpg-oracle",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "what-rpg-should-i-play-for-an-over-the-top-space-opera",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "what-rpg-feels-like-dnd-but-is-simpler",
  "what-ttrpgs-let-you-build-and-upgrade-a-base",
  "what-are-the-best-classless-fantasy-rpgs-with-skill-based-progression",
  "what-rpg-systems-work-best-for-a-gta-style-campaign",
];

const summary: AnswerSummary = {
  slug: "what-rpg-system-is-good-for-solo-play",
  question: "What RPG system is good for solo play?",
  kind: "comparison",
  shortAnswer:
    "The best RPG for solo play depends less on genre than on how you want the game to feel mechanically. If you want narrative momentum driven by quest vows and built-in oracles, Ironsworn provides the most cohesive dedicated engine. If you prefer procedural dungeon crawling without story writing, your choice scales by mechanical crunch: Four Against Darkness offers light party survival, 2D6 Dungeon adds character depth, D100 Dungeon delivers crunchy simulation with optional overland hexcrawling, and Ker Nethalas provides dark atmospheric survival in a vast necropolis. Players wanting the feel of a traditional RPG with built-in solo support can look to tactical systems such as Riftbreakers Second Edition or the sci-fi derelict horror of Across a Thousand Dead Worlds, while those wishing to run classic old-school modules alone can use Scarlet Heroes as a dedicated solo engine or as an overlay for sandbox systems like Worlds Without Number. Systems named here belong to their respective publishers; mentioning one is not an endorsement of Codex Cryptica by that publisher, or the reverse.",
  category: "getting-started",
  publishedAt: "2026-09-17",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Compare procedural dungeon crawlers, narrative engines, traditional RPGs with built-in oracles, and emulator overlays to find the right solo tabletop RPG for your play style.",
  },
};

export default { summary, discovery, relatedAnswers };
