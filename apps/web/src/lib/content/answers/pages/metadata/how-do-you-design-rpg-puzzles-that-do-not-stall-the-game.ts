import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-design-rpg-puzzles-that-do-not-stall-the-game.ts reuses this summary.
 */
const discovery = {
  id: "answer-rpg-puzzles",
  parentCluster: "puzzle-design",
  clusters: ["puzzle"],
  primaryIntent: "how do you design rpg puzzles that do not stall the game",
  intentAliases: ["rpg puzzle design", "stop puzzles stalling the table"],
  uniqueValue:
    "Names the single cause of stalling, gives four properties that prevent it, redesigns a vault door, and lists safety valves to prepare.",
  relatedIntents: [
    "generator-puzzle",
    "answer-rpg-puzzle-hints",
    "example-venting-helix",
    "example-bell-beneath-blackglass",
    "example-null-key-reliquary",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-rpg-puzzle-hints",
      reason:
        "This answer owns designing a puzzle with multiple solutions and cheap failure; the hints answer owns the narrower, distinct problem of what a GM says out loud mid-session once a puzzle has already stalled.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-makes-a-good-random-encounter",
  "what-is-a-point-crawl",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-give-hints-for-an-rpg-puzzle-without-giving-away-the-answer",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-run-secret-doors-in-dnd",
];

const summary: AnswerSummary = {
  slug: "how-do-you-design-rpg-puzzles-that-do-not-stall-the-game",
  question: "How do you design RPG puzzles that do not stall the game?",
  kind: "framework",
  shortAnswer:
    "Give the puzzle more than one solution and make failure cost something other than time. A puzzle stalls when there is exactly one intended answer and no way forward until someone says it out loud: the table stops, guesses, and waits. If the party can make partial progress, buy information, or take a worse route through, the puzzle becomes a pressure point rather than a locked door.",
  category: "adventure-design",
  publishedAt: "2026-08-30",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Puzzles stall when there is one answer and no exit. Four properties that keep play moving, a redesigned vault door, and safety valves to prepare in advance.",
  },
};

export default { summary, discovery, relatedAnswers };
