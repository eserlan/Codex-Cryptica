import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-expand-a-simple-rpg-campaign-idea.ts reuses this summary.
 */
const discovery = {
  id: "answer-expand-simple-rpg-campaign-idea",
  parentCluster: "adventure-design",
  primaryIntent: "how to expand a simple rpg campaign idea",
  intentAliases: [
    "how to expand a dnd campaign idea",
    "how to develop an rpg idea",
    "how to flesh out a campaign idea",
    "how to turn a simple idea into a campaign",
    "i only have one small rpg idea",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Starts from a very small seed such as one sentence or image and expands it through relationships, beliefs and consequences instead of lore, keeping the result recognisably the user's own idea.",
  relatedIntents: [
    "answer-is-my-rpg-campaign-idea-good",
    "answer-turn-rpg-idea-into-adventure",
    "generator-adventure-generator",
    "generator-adventure-idea-generator",
    "answer-run-factions-sandbox",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-turn-rpg-idea-into-adventure",
      reason:
        "This page grows a tiny seed into enough material to run; the other page is the procedure for turning a developed idea into a playable situation.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "is-my-rpg-campaign-idea-good",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-i-start-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-expand-a-simple-rpg-campaign-idea",
  question: "How do I expand a simple RPG campaign idea?",
  kind: "framework",
  shortAnswer:
    "Expand outward from the original idea through relationships and consequences, and skip the encyclopaedia. Ask what tension sits at the centre, who gains from it, who is hurt by it, what everyone believes that may be wrong, what changed recently, and what happens if nobody acts. Then choose three people, places or things that make the idea tangible at the table, and leave the deeper answers as questions for play to settle.",
  category: "session-prep",
  publishedAt: "2026-09-20",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Expand a one-line RPG or D&D idea without a lore dump: eight questions on tension, beliefs and consequences, plus a worked example and a checklist.",
  },
};

export default { summary, discovery, relatedAnswers };
