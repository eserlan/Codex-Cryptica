import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-can-i-do-on-my-turn-in-dnd-combat.ts reuses this summary.
 */
const discovery = {
  id: "answer-what-can-i-do-on-my-turn-in-dnd-combat",
  parentCluster: "beginner-entry",
  clusters: ["beginner-entry", "dnd-new-player"],
  primaryIntent: "what can i do on my turn in dnd combat",
  intentAliases: [
    "what can you do on your turn in dnd",
    "dnd combat actions explained for beginners",
    "dnd 5e turn structure movement action bonus action reaction",
    "how does a turn work in dnd combat",
    "dnd bonus action and reaction explained",
    "what actions can i take in dnd combat",
  ],
  uniqueValue:
    "Reframes the combat turn as a small menu of movement, action, occasional bonus action, interaction, and reaction, with purpose-led actions and a describe-your-intent habit that keeps 2014 and 2024 terminology compatible.",
  relatedIntents: [
    "topic-dnd-beginners",
    "answer-new-dnd-player-first-game",
    "answer-read-dnd-character-sheet-beginner",
    "answer-new-dnd-player-learn-first",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-beginner-start",
      reason:
        "The beginner-start answer covers how to join or run a first tabletop RPG session; this answer assumes a D&D combat is underway and explains the choices available during one turn.",
    },
    {
      with: "answer-player-engagement-combat-turns",
      reason:
        "The engagement answer helps the table follow combat between turns; this answer helps the individual player decide what to do on their own turn.",
    },
    {
      with: "answer-faster-exciting-combat",
      reason:
        "The faster-combat answer addresses table pacing and GM bookkeeping; this answer stays at the beginner's decision on a single turn and the small menu of legal choices.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "what-should-a-new-dnd-player-learn-first",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "which-dice-do-i-roll-in-dnd-and-when",
  "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
];

const summary: AnswerSummary = {
  slug: "what-can-i-do-on-my-turn-in-dnd-combat",
  question: "What can I do on my turn in D&D combat?",
  kind: "framework",
  shortAnswer:
    "On your turn in D&D combat, you can normally move up to your speed and take one action. You can also use a bonus action when a rule grants one. A reaction responds to a specific trigger and can happen on your turn or another creature's turn. You can usually interact once with a simple object as part of your movement or action, and speak a few words. A reaction is not a free extra choice: once used, it is unavailable again until the start of your next turn. Your class and features determine which options are available, so describe what you want to accomplish and let the Dungeon Master tell you which action fits.",
  category: "getting-started",
  publishedAt: "2026-10-09",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "What can you do on your D&D turn? Move, take an action, and sometimes use a bonus action. Learn reactions, common combat options and edition differences.",
  },
};

export default { summary, discovery, relatedAnswers };
