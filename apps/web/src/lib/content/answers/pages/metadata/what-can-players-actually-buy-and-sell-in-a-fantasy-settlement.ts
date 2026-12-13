import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-can-players-actually-buy-and-sell-in-a-fantasy-settlement.ts reuses this summary.
 */
const discovery = {
  id: "answer-settlement-market-buy-sell",
  parentCluster: "economy-trade",
  clusters: ["economy-trade"],
  primaryIntent:
    "what can players actually buy and sell in a fantasy settlement",
  intentAliases: [
    "what can players buy in a fantasy town",
    "can players sell treasure in a small town",
    "how to handle shops in a fantasy rpg",
    "fantasy market availability for adventurers",
  ],
  uniqueValue:
    "A six-line market profile (scale, common, imported, specialists, buyer capacity, pressure) that rules every buy, commission, and sale at the counter, with a Harrowgate worked example and explicit availability-versus-affordability guidance.",
  userJob: "create",
  relatedIntents: [
    "answer-believable-fantasy-economy",
    "answer-settlement-production-imports-exports",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-scarcity-shortages-prices-conflict",
    "answer-economic-pressures-adventure-hooks",
    "for-economy-trade",
    "generator-settlement",
    "generator-faction",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-settlement-production-imports-exports",
      reason:
        "The ledger answer derives what a settlement makes and depends on from its surroundings. This page starts where the ledger ends and rules the player-facing counter: what can be bought, commissioned, or sold, and to whom.",
    },
    {
      with: "answer-scarcity-shortages-prices-conflict",
      reason:
        "The scarcity answer traces how a missing good produces competing claims and conflict. This page treats pressure as one line of the market profile and rules what remains purchasable or saleable while the shortage lasts.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
  "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
  "how-much-loot-and-how-many-magic-items-should-i-give-my-players",
];

const summary: AnswerSummary = {
  slug: "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  question: "What can players actually buy and sell in a fantasy settlement?",
  kind: "framework",
  shortAnswer:
    "Give each settlement a small market profile: its scale, the common goods always about, the imports that arrive irregularly, the specialists who make or commission the rest, the buyers able to absorb treasure or bulk, and the current pressure bending all of it. A hamlet sells bread and buys nothing precious; a regional market stocks ordinary gear and takes ordinary treasure; only a city or port moves luxuries, bulk cargo, or extraordinary items, and then through named brokers, guild permission, or waiting time. Availability stays separate from affordability: the sword can hang on the rack beyond any purse, or sit affordable in the capital but absent here.",
  category: "session-prep",
  publishedAt: "2026-09-27",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Rule every market trip with a six-line profile: scale, common goods, imports, specialists, buyer capacity, and current pressure.",
  },
};

export default { summary, discovery, relatedAnswers };
