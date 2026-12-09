import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-should-a-new-dnd-player-know-before-their-first-game.ts reuses this summary.
 */
const discovery = {
  id: "answer-new-dnd-player-first-game",
  parentCluster: "getting-started",
  clusters: ["getting-started", "dnd-campaign", "dnd-new-player"],
  primaryIntent: "what should a new dnd player know before their first game",
  intentAliases: [
    "new dnd player guide",
    "first dnd game",
    "how to play dnd for beginners",
    "what should i know before playing dnd",
    "what do you do in dnd",
    "dnd first session tips",
    "what do new dnd players need to know",
    "what is confusing for new dnd players",
    "how do i play dnd for the first time",
    "what am i supposed to do during a dnd game",
    "do i need to know all the rules before playing dnd",
  ],
  uniqueValue:
    "Player-facing reassurance for a nervous first session: the four-step DM-to-result loop, the d20 and damage-die split, a constrained character-sheet orientation, why roleplaying does not require acting, free-form versus initiative structure, and a five-line reminder framed as normal table questions.",
  relatedIntents: [
    "topic-dnd-beginners",
    "answer-new-dnd-player-learn-first",
    "answer-read-dnd-character-sheet-beginner",
    "answer-beginner-start",
    "answer-start-dnd-campaign",
    "answer-prepare-dnd-session",
    "answer-session-zero",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-new-dnd-player-learn-first",
      reason:
        "That answer helps a new player prepare before play with a d20 primer and character-building questions for the DM; this answer focuses on participating during play, including the live-play loop, when to roll, how to speak at the table, and normalising questions and failed rolls.",
    },
    {
      with: "answer-read-dnd-character-sheet-beginner",
      reason:
        "This first-game guide gives a concise orientation to the few sheet areas used during play; the specialist answer owns detailed character-sheet literacy and explains where to find and use those entries.",
    },
    {
      with: "answer-beginner-start",
      reason:
        "The existing beginner start covers the minimum needed to begin any tabletop RPG as player or GM; this page is D&D-specific and player-facing, covering D&D's conversational loop, the d20 split, character-sheet orientation, and combat versus free-form expectations.",
    },
    {
      with: "answer-start-dnd-campaign",
      reason:
        "The D&D campaign-start answer is for the GM choosing a campaign premise, rules baseline, and opening situation; this answer is for a new player learning how to take part once they arrive at the table.",
    },
    {
      with: "answer-first-time-gm-hub",
      reason:
        "The first-time GM answer helps someone run a game in any system; this answer helps a player join a D&D game and understand its live-play loop, dice, character sheet, and table conversation.",
    },
    {
      with: "answer-introduce-children-to-dnd",
      reason:
        "This answer prepares a new player to join an existing D&D game; the children-focused answer prepares an adult to run a first game for children aged 8 to 12, with staged teaching and a complete short adventure.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-learn-first",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-organise-a-dnd-campaign",
  "what-can-i-do-on-my-turn-in-dnd-combat",
  "what-do-i-need-to-bring-to-my-first-dnd-game",
  "which-dice-do-i-roll-in-dnd-and-when",
  "what-are-the-pros-and-cons-of-becoming-a-dungeon-master",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-i-introduce-children-to-dnd-without-overwhelming-them",
];

const summary: AnswerSummary = {
  slug: "what-should-a-new-dnd-player-know-before-their-first-game",
  question: "What should a new D&D player know before their first game?",
  kind: "framework",
  shortAnswer:
    "You do not need to understand all of D&D before your first game. Learn the basic conversation at the table, how a d20 roll works when the outcome is uncertain, and the handful of places on your character sheet you will actually use. Describe what your character tries to do in ordinary language, roll when the Dungeon Master asks, and ask questions whenever you are unsure. That is enough to take part with confidence.",
  category: "getting-started",
  publishedAt: "2026-10-09",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A welcoming first-game guide for new D&D players: the play loop, which dice matter, what to know on your sheet, how to speak at the table, and why failed rolls are normal.",
  },
};

export default { summary, discovery, relatedAnswers };
