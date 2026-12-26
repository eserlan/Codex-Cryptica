import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../which-dice-do-i-roll-in-dnd-and-when.ts reuses this summary.
 */
const discovery = {
  id: "answer-which-dice-to-roll-in-dnd",
  parentCluster: "beginner-entry",
  clusters: ["beginner-entry", "dnd-new-player"],
  primaryIntent: "which dice to roll in dnd and when",
  intentAliases: [
    "which dice do i roll in dnd",
    "what dice do you roll in dnd",
    "dnd dice explained for beginners",
    "d20 checks attacks and saves explained",
    "dnd dice notation explained",
    "how does advantage and disadvantage work in dnd",
  ],
  uniqueValue:
    "Teaches the single d20 habit for checks, attacks and saves, shows how weapon and spell entries name the damage die, decodes notation such as 1d8 + 3, and gives a plain-English advantage and disadvantage rule that reassures beginners the sheet or DM names the die.",
  relatedIntents: [
    "topic-dnd-beginners",
    "answer-new-dnd-player-first-game",
    "answer-read-dnd-character-sheet-beginner",
    "answer-what-can-i-do-on-my-turn-in-dnd-combat",
    "answer-new-dnd-player-learn-first",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-new-dnd-player-learn-first",
      reason:
        "The cornerstone orients a new player across the whole first session, while this page focuses only on dice literacy: which die to roll, how to read notation, and how advantage works.",
    },
    {
      with: "answer-new-dnd-player-first-game",
      reason:
        "The first-game guide orients a new player across the session, while this page focuses on choosing dice and resolving common rolls.",
    },
    {
      with: "answer-beginner-start",
      reason:
        "The general beginner start page covers starting any tabletop RPG, while this page is D&D-specific and teaches the d20 habit, damage dice, notation, and advantage in D&D terms.",
    },
    {
      with: "answer-read-dnd-character-sheet-beginner",
      reason:
        "The character-sheet guide explains where to find values across the whole sheet, while this page focuses on choosing dice and resolving common rolls at the table.",
    },
    {
      with: "answer-what-can-i-do-on-my-turn-in-dnd-combat",
      reason:
        "The combat-turn guide explains which actions are available during a turn, while this page explains which dice resolve checks, attacks, saves, and damage.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "what-can-i-do-on-my-turn-in-dnd-combat",
  "what-should-a-new-dnd-player-learn-first",
  "how-do-i-improvise-npcs-in-dnd",
  "how-do-i-run-a-successful-session-0",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-i-introduce-children-to-dnd-without-overwhelming-them",
  "how-can-i-practise-being-a-dungeon-master-without-a-group",
];

const summary: AnswerSummary = {
  slug: "which-dice-do-i-roll-in-dnd-and-when",
  question: "Which dice do I roll in D&D, and when?",
  kind: "framework",
  shortAnswer:
    "Most D&D ability checks, attack rolls and saving throws use a d20 plus the relevant modifier. For an attack that requires an attack roll, a successful hit is followed by the listed damage dice. Healing and other effects name their own dice and do not always require a d20 first. Your character sheet, spell, item or Dungeon Master normally tells you what to roll.",
  category: "getting-started",
  publishedAt: "2026-10-08",
  labels: [],
  noindex: true,
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Learn which D&D dice to roll: d20 for checks, attacks and saves; other dice for damage and healing. Includes dice notation and advantage.",
  },
};

export default { summary, discovery, relatedAnswers };
