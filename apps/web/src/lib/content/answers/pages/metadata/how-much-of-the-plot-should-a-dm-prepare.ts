import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-much-of-the-plot-should-a-dm-prepare.ts reuses this summary.
 */
const discovery = {
  id: "answer-how-much-plot-should-a-dm-prepare",
  parentCluster: "adventure-design",
  primaryIntent: "how much of the plot should a dm prepare",
  intentAliases: [
    "how much should a dm plan ahead",
    "how much of a campaign should i plan in advance",
    "how far ahead should a dm plan",
    "should a dm plan the whole campaign",
    "how to plan a campaign without railroading",
  ],
  uniqueValue:
    "Separates campaign-scale planning into fixed world events, conditional triggers and open player outcomes, with a worked timeline and guidance on how far ahead to plan, so a GM can plan a long way without scripting the players.",
  relatedIntents: [
    "answer-session-prep",
    "answer-turn-rpg-idea-into-adventure",
    "answer-manage-campaign-timeline",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-structure-dnd-campaign",
      reason:
        "This page teaches how much plot to prepare without scripting player actions, using firm, conditional and open prep; the D&D tier page uses level bands to set the scale of conflicts and consequences across a campaign.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "how-to-adapt-a-video-game-into-a-tabletop-rpg",
  "how-do-i-structure-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "how-much-of-the-plot-should-a-dm-prepare",
  question: "How much of the plot should a DM prepare?",
  kind: "framework",
  shortAnswer:
    "Prepare what the world is doing, not what the players will do. Write down what would happen if the players did nothing, then let their actions change it. Note external events, actors' current plans and conditional triggers; keep player-dependent outcomes as questions, not answers. You can plan a long way ahead this way, because you are planning a situation that keeps moving rather than a story the players are expected to walk through.",
  category: "session-prep",
  publishedAt: "2026-09-26",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Prepare what the world is doing, not what the players will do. External events, scheduled intentions, conditional triggers, a worked timeline and how far ahead a DM should plan.",
  },
};

export default { summary, discovery, relatedAnswers };
