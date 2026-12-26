import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../where-do-i-start-if-i-have-never-played-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-beginner-start",
  parentCluster: "beginner-entry",
  primaryIntent: "how to start playing tabletop rpgs as a complete beginner",
  intentAliases: [
    "how to start playing tabletop rpgs",
    "beginner guide to rpgs",
    "what do i need to play dnd",
    "should i start as a player or gm",
    "tabletop rpgs for beginners",
  ],
  uniqueValue:
    "States the genuinely small minimum needed to start (no rulebook read-through, no gear list), covers both the player and GM entry points as equally valid, and is explicit that campaign-management software isn't needed for a first session.",
  relatedIntents: [
    "answer-find-rpg-group",
    "answer-system-selection",
    "answer-session-zero",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-read-dnd-character-sheet-beginner",
      reason:
        "Both help beginners enter tabletop play, but this page explains how to start any tabletop RPG while the companion page is a D&D-specific guide to reading a character sheet during play.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-learn-first",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  "how-do-i-start-gming-for-the-first-time",
  "what-rpg-system-is-good-for-solo-play",
  "what-rpg-feels-like-dnd-but-is-simpler",
  "which-dice-do-i-roll-in-dnd-and-when",
  "what-do-i-need-to-bring-to-my-first-dnd-game",
  "what-can-i-do-on-my-turn-in-dnd-combat",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-you-play-a-tabletop-rpg-by-yourself",
  "what-are-the-classic-must-play-tabletop-rpg-adventures",
];

const summary: AnswerSummary = {
  slug: "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  question: "Where do I start if I have never played a tabletop RPG before?",
  kind: "how-to",
  shortAnswer:
    "You need less than it looks like: a game or beginner ruleset, a small group (or a solo-friendly option), some way to resolve uncertainty (usually dice), and one short scenario to try. You don't need to read a large rulebook cover to cover first, own special gear, or already know the jargon. You can start as a player in someone else's game, or as the GM running a short beginner adventure for others; both are completely valid entry points, and neither requires the other to happen first.",
  category: "getting-started",
  publishedAt: "2026-08-31",
  labels: [],
  noindex: true,
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "What a complete beginner actually needs to play, starting as a player or a GM, a few terms explained, and a practical sequence from zero to a first session.",
  },
};

export default { summary, discovery, relatedAnswers };
