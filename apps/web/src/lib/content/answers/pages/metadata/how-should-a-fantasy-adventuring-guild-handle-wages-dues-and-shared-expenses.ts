import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses.ts reuses this summary.
 */
const discovery = {
  parentCluster: "economy-trade",
  clusters: ["economy-trade"],
  primaryIntent:
    "how should a fantasy adventuring guild handle wages dues and shared expenses",
  intentAliases: [
    "how does an adventurers guild make money",
    "how much should guild members contribute",
    "how do adventurers guilds pay their members",
    "what should guild dues look like in a fantasy rpg",
    "adventuring guild wages shared fund",
    "fantasy guild contribution and allowance system",
  ],
  uniqueValue:
    "Five table-ready guild finance models with practical 20 to 40 percent dials, a clear account of what the common fund pays for, and a struggling-hall worked example that ties money rules to visible play.",
  userJob: "understand",
  relatedIntents: [
    "answer-believable-fantasy-economy",
    "answer-scarcity-shortages-prices-conflict",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-settlement-production-imports-exports",
    "answer-settlement-market-buy-sell",
    "answer-economic-pressures-adventure-hooks",
    "answer-run-player-owned-business",
    "generator-faction",
    "generator-settlement",
    "for-economy-trade",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "how-do-i-run-a-campaign-where-the-players-own-a-business",
  "how-do-you-create-a-fantasy-faction",
  "how-would-a-realistic-adventurers-guild-work",
];

const summary: AnswerSummary = {
  slug: "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
  question:
    "How should a fantasy adventuring guild handle wages, dues, and shared expenses?",
  kind: "framework",
  shortAnswer:
    "Give your adventuring guild one clear money rule that fits its current pressure, not a supposedly correct historical percentage. Choose from fixed dues, a percentage of income, a cut of guild-arranged contracts, communal earnings with a modest stipend, or a hybrid, then set contribution rates as dials. A struggling hall might take around 20 to 40 percent of steady day-job wages and a larger share of guild contracts, pay every member a reliable living allowance, and hold the rest as a common fund for rent, food, gear, healing, burials, fines, dependants, and bad months.",
  category: "worldbuilding",
  publishedAt: "2026-10-06",
  labels: [],
  discovery: { ...{ acknowledgedOverlap: [] }, ...discovery },
  seo: {
    description:
      "Five guild finance models, practical 20 to 40 percent contribution dials, and what the common fund pays for, with a struggling-hall example.",
  },
};

export default { summary, discovery, relatedAnswers };
