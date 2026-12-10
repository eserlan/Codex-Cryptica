import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-enjoy-tabletop-rpgs-again.ts reuses this summary.
 */
const discovery = {
  id: "answer-enjoy-rpgs-again",
  parentCluster: "running-the-game",
  primaryIntent:
    "how to enjoy tabletop rpgs again when games have stopped feeling enjoyable",
  intentAliases: [
    "how to enjoy tabletop rpgs again",
    "not enjoying dnd anymore",
    "rpg burnout",
    "too picky about gms",
    "different playstyles tabletop rpg",
    "how to leave an rpg campaign politely",
    "not enjoying rpgs anymore",
    "lost interest in tabletop rpgs",
  ],
  uniqueValue:
    "Separates hobby FOMO, the GM-to-player adjustment, playstyle mismatch, and broader loss of enjoyment, then routes the reader towards discussing fit, agreeing a short trial, leaving politely, or pausing, with a worked Vampire: The Masquerade example and two ready-to-adapt scripts.",
  userJob: "understand",
  relatedIntents: [
    "answer-session-zero",
    "answer-session-engagement",
    "answer-find-rpg-group",
    "answer-system-selection",
    "answer-player-engagement",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-session-engagement",
      reason:
        "That answer helps a GM make a session engaging moment to moment, through scene purpose, pacing, and spotlight. This answer starts from the reader's own loss of enjoyment across tables and asks whether the cause is overload, habit, mismatch, or tiredness, so the reader and the remedies differ.",
    },
    {
      with: "answer-player-engagement",
      reason:
        "That answer helps a GM draw players into a campaign world. This answer is written for the player or GM who is the one feeling flat, deciding whether to adjust, discuss, leave, or pause.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-a-successful-session-0",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-long-should-a-ttrpg-session-be",
];

const summary: AnswerSummary = {
  slug: "how-do-i-enjoy-tabletop-rpgs-again",
  question: "How do I enjoy tabletop RPGs again?",
  kind: "framework",
  shortAnswer:
    "Start by working out which part of play you actually miss, then cut commitments that only looked appealing from the outside, and judge each table by fit rather than quality: a well-run chronicle in the wrong style will still feel flat. Say plainly what you are hoping for, agree a short trial if the gap might close, and leave politely, or pause altogether, when it does not. You do not owe every game your enjoyment, and a good Game Master (GM) is not owed your seat when the game on offer is not the one you want to play.",
  category: "running-the-game",
  publishedAt: "2026-11-10",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Rediscover the joy of tabletop RPGs by managing expectations, finding compatible groups, and recognising when it's time to take a break.",
  },
};

export default { summary, discovery, relatedAnswers };
