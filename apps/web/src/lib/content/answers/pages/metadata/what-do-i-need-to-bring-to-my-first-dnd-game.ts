import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-do-i-need-to-bring-to-my-first-dnd-game.ts reuses this summary.
 */
const discovery = {
  id: "answer-bring-to-first-dnd-game",
  parentCluster: "beginner-entry",
  clusters: ["beginner-entry", "dnd-new-player"],
  primaryIntent: "what to bring to your first dnd game",
  intentAliases: [
    "what do i need to bring to my first dnd game",
    "what should i bring to my first dungeons and dragons session",
    "dnd first game checklist",
    "what do new dnd players need to bring",
    "do i need to buy dnd books before playing",
  ],
  uniqueValue:
    "Organises first-session preparation into essential, useful, and ask-your-DM tiers with a short top-of-page checklist, so a beginner sees the small minimum without buying unnecessary gear.",
  relatedIntents: [
    "topic-dnd-beginners",
    "answer-new-dnd-player-first-game",
    "answer-read-dnd-character-sheet-beginner",
    "answer-new-dnd-player-learn-first",
    "answer-beginner-start",
    "answer-session-zero",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-beginner-start",
      reason:
        "Both help beginners enter the hobby, but the existing page covers the minimum needed to start any tabletop RPG while this page focuses on the specific packing and table-expectation checklist for a first D&D session.",
    },
    {
      with: "answer-new-dnd-player-learn-first",
      reason:
        "That page teaches the D&D play loop and what to learn before session one; this page answers the narrower logistical question of what physical and digital items to bring, including the online branch.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "what-should-a-new-dnd-player-learn-first",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
];

const summary: AnswerSummary = {
  slug: "what-do-i-need-to-bring-to-my-first-dnd-game",
  question: "What do I need to bring to my first D&D game?",
  kind: "how-to",
  shortAnswer:
    "For most first D&D games you need only your character, a way to roll dice, something to take notes with, and anything the Dungeon Master specifically asked you to bring. You do not need to buy rulebooks, expensive dice, miniatures or accessories before you have played. Many tables will lend you dice, explain the rules, or supply a ready-made character, so check what your group already covers before you buy anything.",
  category: "getting-started",
  publishedAt: "2026-10-08",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A short, practical checklist for your first D&D game: the essentials, useful extras, what to ask your DM first, and what changes for online play.",
  },
};

export default { summary, discovery, relatedAnswers };
