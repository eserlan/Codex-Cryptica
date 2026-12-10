import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-to-adapt-a-video-game-into-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-adapt-video-game-into-tabletop-rpg",
  parentCluster: "campaign-management",
  primaryIntent: "adapt video game into tabletop rpg",
  intentAliases: [
    "turn video game into d&d campaign",
    "original protagonist in rpg adaptation",
    "how to adapt a video game into a ttrpg campaign",
    "run a video game setting as a tabletop campaign",
    "what to do with the original protagonist in a game adaptation",
  ],
  uniqueValue:
    "A system-agnostic method for adapting a single-player video game by transferring the original protagonist's choices and responsibilities to the party, choosing a timeline, and converting scripted quests into open situations with different possible outcomes.",
  relatedIntents: [
    "answer-quest-hooks-without-railroading",
    "answer-players-going-off-script",
    "answer-campaign-threat-without-railroading",
    "answer-how-much-plot-should-a-dm-prepare",
    "answer-plan-story-arcs-rpg-campaign",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-quest-hooks-without-railroading",
      reason:
        "The quest hooks page covers designing open hooks in any setting; this page covers reassigning a single-player protagonist's agency to a party when adapting an existing video game narrative.",
    },
    {
      with: "answer-how-much-plot-should-a-dm-prepare",
      reason:
        "The plot preparation page covers how much story to prepare in general; this page covers what to preserve, change and hand to the PCs when the starting material is a finished single-player game.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "how-do-i-start-gming-for-the-first-time",
];

const summary: AnswerSummary = {
  slug: "how-to-adapt-a-video-game-into-a-tabletop-rpg",
  question:
    "How do I turn a single-player video game into a tabletop RPG campaign?",
  kind: "how-to",
  shortAnswer:
    "Keep the setting, conflicts, factions and atmosphere that make the game worth visiting, but give the original hero's important choices to the player characters. The protagonist can be absent, missing, a legend, a rival or a supporting character; what they must not do is solve the central problem while the party watches. Adapt the game's possibilities, not its walkthrough: turn scripted quests into open problems, split the hero's jobs between the party, and let the ending differ from the one on screen.",
  category: "adventure-design",
  publishedAt: "2026-10-24",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Adapt a single-player video game into a tabletop RPG campaign: reassign the hero's choices to the party, choose a timeline, and convert scripted quests into open situations.",
  },
};

export default { summary, discovery, relatedAnswers };
