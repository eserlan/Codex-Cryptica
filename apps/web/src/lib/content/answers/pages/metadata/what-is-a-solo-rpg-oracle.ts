import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-is-a-solo-rpg-oracle.ts reuses this summary.
 */
const discovery = {
  parentCluster: "solo-rpg",
  clusters: ["solo-rpg"],
  primaryIntent: "what is a solo rpg oracle",
  intentAliases: [
    "how to ask good questions in a solo rpg oracle",
    "solo rpg oracle explained",
    "what is a yes no oracle",
    "how do oracles work in solo ttrpg",
    "how to use an oracle in solo play",
    "game master emulator explained",
  ],
  uniqueValue:
    "Defines the oracle by the job it replaces, compares the four kinds of oracle, and teaches question-asking with a weak-versus-strong worked example, independent of any one system.",
  userJob: "understand",
  relatedIntents: [
    "answer-solo-rpg-system-selection",
    "for-solo-worldbuilding",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-how-do-you-play-a-tabletop-rpg-by-yourself",
      reason:
        "This page defines the oracle and question-asking in depth; the beginner page covers the complete solo loop and what to prepare before a first session.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-play-a-tabletop-rpg-by-yourself",
  "what-rpg-system-is-good-for-solo-play",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-keep-a-solo-rpg-from-feeling-random",
  "how-can-i-practise-being-a-dungeon-master-without-a-group",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
];

const summary: AnswerSummary = {
  slug: "what-is-a-solo-rpg-oracle",
  question: "What is a solo RPG oracle, and how do you ask it good questions?",
  kind: "definition",
  shortAnswer:
    "A solo RPG oracle is a random method, usually a die roll or a table, that answers questions the game master would normally answer: is the guard awake, who is behind the door, what goes wrong next. Good oracle questions are specific, can be answered yes or no, and are asked about something you genuinely do not know. You set the odds for the answer first, roll, and then interpret the result to fit the scene.",
  category: "getting-started",
  publishedAt: "2026-10-17",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A solo RPG oracle answers the questions a game master would. Learn the kinds of oracle, how to set odds, and how to ask specific yes-or-no questions.",
  },
};

export default { summary, discovery, relatedAnswers };
