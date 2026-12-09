import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-should-a-new-dnd-player-learn-first.ts reuses this summary.
 */
const discovery = {
  id: "answer-new-dnd-player-learn-first",
  parentCluster: "beginner-entry",
  clusters: ["beginner-entry", "dnd-new-player"],
  primaryIntent:
    "what a new dnd player should learn before their first session",
  intentAliases: [
    "what should i learn before playing dnd",
    "how much dnd do i need to know before playing",
    "what do i need to know to play dnd",
    "how to make a first dnd character",
    "where do i start with dnd as a new player",
  ],
  uniqueValue:
    "Reduces D&D's character and rules choices to the small set a player needs before session one, with a d20 primer, a playable-concept test, and questions to ask the DM.",
  relatedIntents: [
    "topic-dnd-beginners",
    "answer-beginner-start",
    "answer-session-zero",
    "answer-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-beginner-start",
      reason:
        "Both help someone enter tabletop RPGs, but the existing page covers the minimum needed to start any RPG while this page focuses on the D&D player's first rules, character choices, and questions for the DM.",
    },
    {
      with: "answer-introduce-children-to-dnd",
      reason:
        "This answer prepares a new player to learn their own D&D rules and character choices; the children-focused answer helps an adult teach those rules gradually and run a first session for children aged 8 to 12.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "which-dice-do-i-roll-in-dnd-and-when",
  "what-do-i-need-to-bring-to-my-first-dnd-game",
  "what-can-i-do-on-my-turn-in-dnd-combat",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-i-introduce-children-to-dnd-without-overwhelming-them",
];

const summary: AnswerSummary = {
  slug: "what-should-a-new-dnd-player-learn-first",
  question: "What should a new D&D player learn first?",
  kind: "framework",
  shortAnswer:
    "Before your first D&D session, learn only what your own character can do, how the basic d20 roll works, and how the table takes turns describing actions and resolving them. You do not need to memorise every class, species, background, rule, or spell. Ask the Dungeon Master which books and options the campaign uses, bring a simple reason for your character to join the party, and expect to ask questions while you play.",
  category: "getting-started",
  publishedAt: "2026-09-09",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A focused first-session guide for new D&D players: the basic d20 rules, what to learn about your character, what to ask the DM, and what you can ignore for now.",
  },
};

export default { summary, discovery, relatedAnswers };
