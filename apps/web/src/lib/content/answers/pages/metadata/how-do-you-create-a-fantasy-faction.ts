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

const relatedAnswers: string[] = [
  "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
  "how-do-you-organise-npc-relationships",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-you-create-a-pantheon",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "what-should-an-rpg-settlement-contain",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-you-use-player-backstories-in-an-rpg-campaign-world",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-i-expand-a-simple-rpg-campaign-idea",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-i-build-a-believable-constitutional-crisis-or-coup",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-do-i-run-a-campaign-where-the-players-own-a-business",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-does-magic-affect-politics-and-government",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-does-magic-create-social-classes-and-inequality",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "can-multiple-gods-share-a-domain",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
  "where-do-worldbuilding-ideas-come-from",
  "how-would-a-realistic-adventurers-guild-work",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
];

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

export default { summary, discovery, relatedAnswers };
