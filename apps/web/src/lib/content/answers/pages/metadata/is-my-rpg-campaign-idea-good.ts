import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../is-my-rpg-campaign-idea-good.ts reuses this summary.
 */
const discovery = {
  id: "answer-is-my-rpg-campaign-idea-good",
  parentCluster: "adventure-design",
  primaryIntent: "is my rpg campaign idea good",
  intentAliases: [
    "is my dnd campaign idea good",
    "how do i know if my rpg idea is good",
    "does my dnd idea need to be original",
    "has my rpg idea been done before",
    "how to test a campaign idea",
  ],
  userJob: "understand",
  uniqueValue:
    "Gives a five-question diagnostic for judging a campaign idea by what it does at the table instead of how original it is, and shows which missing piece to fix first.",
  relatedIntents: [
    "answer-turn-rpg-idea-into-adventure",
    "generator-adventure-generator",
    "generator-adventure-idea-generator",
    "answer-quest-hooks-without-railroading",
    "answer-run-factions-sandbox",
    "tools-idea-developer",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-turn-rpg-idea-into-adventure",
      reason:
        "This page diagnoses whether an idea is workable and which piece is missing; the other page is the step-by-step procedure for building the playable situation.",
    },
    {
      with: "tools-idea-developer",
      reason:
        "This page helps the reader assess an idea themselves; the interactive tool works directly on the premise to produce optional development while preserving its core.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-i-expand-a-simple-rpg-campaign-idea",
];

const summary: AnswerSummary = {
  slug: "is-my-rpg-campaign-idea-good",
  question: "Is my RPG campaign idea good?",
  kind: "framework",
  shortAnswer:
    "An idea does not need to be original to be good, because tables run familiar premises well all the time. It needs to make the players curious, put something at risk, give several people competing goals, and leave the party with things to do. Test it with five questions: curiosity, pressure, competing goals, player actions and discovery.",
  category: "session-prep",
  publishedAt: "2026-09-20",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Originality is not the test. Check an RPG or D&D campaign idea against five questions on curiosity, pressure, competing goals, player actions and discovery.",
  },
};

export default { summary, discovery, relatedAnswers };
