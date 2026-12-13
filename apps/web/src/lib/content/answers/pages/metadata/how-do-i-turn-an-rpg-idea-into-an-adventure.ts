import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-turn-an-rpg-idea-into-an-adventure.ts reuses this summary.
 */
const discovery = {
  id: "answer-turn-rpg-idea-into-adventure",
  parentCluster: "adventure-design",
  primaryIntent: "how to turn an rpg idea into an adventure",
  intentAliases: [
    "how to turn a dnd idea into a campaign",
    "how to make a setting idea playable",
    "how to make an rpg plot from an idea",
    "turn a campaign idea into a playable adventure",
    "from rpg premise to adventure",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Starts from a finished idea rather than a blank page and shows how to add pressure, people, choices and consequences so a static premise becomes a playable situation without scripting the plot.",
  relatedIntents: [
    "generator-adventure-generator",
    "generator-adventure-idea-generator",
    "answer-quest-hooks-without-railroading",
    "answer-write-one-shot-adventure",
    "answer-run-factions-sandbox",
    "tools-idea-developer",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "That page turns a hook or current situation into material for the next single session; this one develops a premise into a playable adventure situation.",
    },
    {
      with: "answer-is-my-rpg-campaign-idea-good",
      reason:
        "This page is the step-by-step procedure for building the playable situation; the other page diagnoses whether an idea is workable and which piece is missing.",
    },
    {
      with: "tools-idea-developer",
      reason:
        "This Answer teaches a reusable method; the tool applies AI to a supplied premise and returns a structured draft the user can adapt.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-you-write-a-one-shot-adventure",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "is-my-rpg-campaign-idea-good",
  "how-do-i-expand-a-simple-rpg-campaign-idea",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "what-are-the-classic-must-play-tabletop-rpg-adventures",
];

const summary: AnswerSummary = {
  slug: "how-do-i-turn-an-rpg-idea-into-an-adventure",
  question: "How do I turn an RPG idea into an adventure?",
  kind: "framework",
  shortAnswer:
    "Add pressure, people, choices and consequences. Something changes that makes your premise unstable; people want incompatible things because of it; give the players several ways to intervene; then decide what happens if nobody does. Prepare those conditions and leave the order of events for the table to decide.",
  category: "adventure-design",
  publishedAt: "2026-09-20",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Turn a premise into a playable adventure: add pressure, people, choices and consequences, with a worked example and a prep checklist that protects player agency.",
  },
};

export default { summary, discovery, relatedAnswers };
