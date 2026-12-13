import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-criminal-underworld",
  parentCluster: "faction-creation",
  primaryIntent: "how do you create a criminal underworld for a tabletop rpg",
  intentAliases: [
    "how to build a criminal underworld for an rpg",
    "criminal underworld worldbuilding",
    "thieves guild underworld design",
    "organised crime faction map for a campaign",
  ],
  uniqueValue:
    "Builds a whole fictional underworld as a playable map of demand, territory, intermediaries, debts and outside pressure, with a worked faction map, disruption consequences and hooks.",
  relatedIntents: [
    "answer-memorable-criminal-factions-rival-gangs",
    "generator-faction",
    "generator-npc",
    "generator-heist",
    "answer-fantasy-faction",
    "answer-run-factions-sandbox",
    "answer-run-heist-in-tabletop-rpg",
    "answer-open-world-urban-sandbox",
    "answer-wanted-levels-heat-tabletop-rpg",
    "answer-gta-inspired-tabletop-campaign",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-memorable-criminal-factions-rival-gangs",
      reason:
        "That page designs individual gangs (income, limit, leader, internal crack) and the rivalries between them. This page maps the whole underworld network those gangs sit in: demand, territory, intermediaries, debts and outside pressure.",
    },
    {
      with: "answer-fantasy-faction",
      reason:
        "The faction page designs one goal-driven organisation. This page designs the wider criminal network that several organisations, intermediaries and the watch form together.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "This page covers building the underworld before play. The sandbox page assumes factions already exist and covers running them as ongoing pressure during a campaign.",
    },
    {
      with: "answer-secret-society",
      reason:
        "A secret society is one hidden organisation with a cover story. An underworld can include open, tolerated and hidden actors, and is defined by trade, territory and debts between them.",
    },
    {
      with: "answer-gta-inspired-tabletop-campaign",
      reason:
        "That page sets up a three-faction triangle for a modern crime campaign. This page builds the system-neutral network of demand, intermediaries and debts that any number of groups sit in.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "what-makes-a-good-heist-target-in-a-tabletop-rpg",
  "how-do-you-organise-npc-relationships",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  question: "How do you create a criminal underworld for a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "Start with demand: name what people in the setting want but cannot get openly, then decide who supplies it, which streets or docks each group holds, who moves goods and messages between groups, and who owes whom. Add one outside pressure, such as a watch captain, a tax audit or a rival port, and one rumour for each connection. That gives you a fictional network the party can trade with, rob, join or disrupt, and whose reactions you can work out from the map instead of inventing a new boss for every session.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Build a fictional criminal underworld from demand, territory, intermediaries, debts and rumours, with a worked faction map, GM consequences and adventure hooks.",
  },
};

export default { summary, discovery, relatedAnswers };
