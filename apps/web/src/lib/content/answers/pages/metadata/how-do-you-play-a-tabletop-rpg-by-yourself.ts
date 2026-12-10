import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-play-a-tabletop-rpg-by-yourself.ts reuses this summary.
 */
const discovery = {
  parentCluster: "solo-rpg",
  clusters: ["solo-rpg"],
  primaryIntent: "how to play a tabletop rpg by yourself",
  intentAliases: [
    "how to play a ttrpg solo",
    "how does solo roleplaying work without a gm",
    "what do you need to start playing a solo rpg",
    "playing an rpg alone for beginners",
    "solo rpg for beginners",
    "start solo role playing",
  ],
  uniqueValue:
    "Explains the solo play loop from a standing start: what replaces the game master, the minimum kit, and a six-step scene cycle with a worked example, independent of any one system.",
  userJob: "understand",
  relatedIntents: [
    "answer-solo-rpg-system-selection",
    "for-solo-worldbuilding",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-what-is-a-solo-rpg-oracle",
      reason:
        "This page teaches the whole solo loop and the minimum kit for a beginner; the oracle page defines one tool in that loop and how to phrase questions for it.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-system-is-good-for-solo-play",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-keep-a-solo-rpg-from-feeling-random",
  "how-do-you-keep-notes-for-a-solo-rpg-campaign",
  "what-is-a-solo-rpg-oracle",
  "how-can-i-practise-being-a-dungeon-master-without-a-group",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-play-a-tabletop-rpg-by-yourself",
  question: "How do you play a tabletop RPG by yourself?",
  kind: "how-to",
  shortAnswer:
    "To play a tabletop RPG alone, you replace the game master's surprise with a repeatable loop: set a scene, ask a yes-or-no question, roll on an oracle or random table to get an answer, interpret the result in context, write down what is now true, and let the consequences shape the next scene. You need a character, a place to start, one set of rules (or none), dice, and somewhere to keep notes. No game master, group or prepared adventure is required.",
  category: "getting-started",
  publishedAt: "2026-10-17",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Play a tabletop RPG alone with a six-step loop: set a scene, ask an oracle, interpret the answer, record what is true, and let consequences feed the next scene.",
  },
};

export default { summary, discovery, relatedAnswers };
