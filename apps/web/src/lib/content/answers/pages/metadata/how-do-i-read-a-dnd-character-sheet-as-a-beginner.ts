import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-read-a-dnd-character-sheet-as-a-beginner.ts reuses this summary.
 */
const discovery = {
  id: "answer-read-dnd-character-sheet-beginner",
  parentCluster: "beginner-entry",
  clusters: ["beginner-entry", "dnd-new-player"],
  primaryIntent: "how to read a dnd character sheet as a beginner",
  intentAliases: [
    "how to read a dnd 5e character sheet",
    "dnd character sheet explained for beginners",
    "new dnd player character sheet",
    "understanding ability scores vs modifiers 5e",
    "how skills and saving throws work on a dnd sheet",
  ],
  uniqueValue:
    "Teaches a new player to read a 5e sheet in order of table usefulness, from hit points and Armour Class to modifiers, skills, saves, attacks, and safe-to-ignore fields, with a 1st-level walkthrough and 2014 versus 2024 guidance.",
  relatedIntents: [
    "topic-dnd-beginners",
    "answer-new-dnd-player-learn-first",
    "answer-new-dnd-player-first-game",
    "answer-beginner-start",
    "answer-session-zero",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-new-dnd-player-learn-first",
      reason:
        "Both support new D&D players, but the companion page covers character and rules preparation before session one while this page focuses specifically on reading and using the character sheet.",
    },
    {
      with: "answer-new-dnd-player-first-game",
      reason:
        "The first-game guide offers a brief orientation to the sheet as part of taking part at the table; this page owns the deeper character-sheet walkthrough.",
    },
    {
      with: "answer-beginner-start",
      reason:
        "Both help beginners enter tabletop play, but the broader page explains how to start any tabletop RPG while this page is a D&D-specific guide to reading a character sheet during play.",
    },
    {
      with: "answer-what-can-i-do-on-my-turn-in-dnd-combat",
      reason:
        "Both help a new D&D player during play, but this page explains how to read the character sheet while the combat-turn page explains which actions a player can choose during their turn.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-learn-first",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  "what-can-i-do-on-my-turn-in-dnd-combat",
  "what-do-i-need-to-bring-to-my-first-dnd-game",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "which-dice-do-i-roll-in-dnd-and-when",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-i-introduce-children-to-dnd-without-overwhelming-them",
];

const summary: AnswerSummary = {
  slug: "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  question: "How do I read a D&D character sheet as a beginner?",
  kind: "how-to",
  shortAnswer:
    "A D&D character sheet is a reference for play, not a document to memorise. At the table you will reach for four things constantly: your current and maximum hit points, your Armour Class, the labelled modifier you add to a d20 roll, and the block that lists your main attacks, spells, or actions. Learn where those live first, then let ability scores, skills, saving throws, and resources make sense around them.",
  category: "getting-started",
  publishedAt: "2026-10-09",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Learn a D&D character sheet in order of usefulness: hit points, Armour Class, modifiers, skills, saves, attacks, and what you can ignore until it matters.",
  },
};

export default { summary, discovery, relatedAnswers };
