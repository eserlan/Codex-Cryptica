import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-a-fantasy-faction.ts reuses this summary.
 */
const discovery = {
  id: "answer-fantasy-faction",
  parentCluster: "faction-creation",
  primaryIntent: "how do you create a fantasy faction",
  intentAliases: ["how to make an rpg faction", "faction design framework"],
  uniqueValue:
    "Six ordered questions that make a faction predict its own next move, with a worked guild example and a usability test.",
  relatedIntents: ["generator-faction", "answer-run-factions-sandbox"],
  acknowledgedOverlap: [
    {
      with: "answer-run-factions-sandbox",
      reason:
        "This page covers designing a faction from scratch. The other page assumes a faction already exists and covers running it as ongoing pressure across a sandbox campaign.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-fantasy-faction",
  question: "How do you create a fantasy faction?",
  kind: "framework",
  shortAnswer:
    'Start with what the faction wants and what is stopping it, then work outwards to membership, methods and territory. A faction is only worth having if it would act differently from every other group in the setting when the same thing happens, so define its goal specifically enough that you can predict its next move: "restore the drowned line to the throne" rather than "gain power".',
  category: "worldbuilding",
  publishedAt: "2026-08-30",
  labels: ["fantasy"],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Six questions that turn a faction into a decision-making machine (goal, obstacle, recruits, limits, assets, next move) with a worked example and a usability test.",
  },
};

export default { summary, discovery };
