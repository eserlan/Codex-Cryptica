import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-build-a-believable-economy-for-a-fantasy-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-believable-fantasy-economy",
  parentCluster: "economy-trade",
  clusters: ["economy-trade"],
  primaryIntent: "how to build a believable economy for a fantasy world",
  intentAliases: [
    "believable fantasy economy for worldbuilding",
    "how to make rpg economy feel realistic",
    "fantasy world trade and prices guide",
  ],
  uniqueValue:
    "A six-link prep method (resources, production, exchange, control, pressure, consequences) that makes a fantasy economy coherent through dependence and visible strain rather than price lists, with a linked valley worked example.",
  userJob: "create",
  relatedIntents: [
    "generator-settlement",
    "generator-faction",
    "generator-world",
    "generator-rumour",
    "for-economy-trade",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-post-scarcity-civilisation",
      reason:
        "This answer builds production, exchange, control, and pressure for economies where resources are limited; the post-scarcity answer starts from guaranteed basic goods and examines what replaces wages and property, and which limits remain.",
    },
    {
      with: "answer-trade-routes-shape-cities-kingdoms",
      reason:
        "This answer builds a whole economy from resources, production, exchange, and pressure; the trade-routes answer focuses on where goods must pass, who collects there, and how rival paths reshape settlements.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-to-create-rumours-for-a-fantasy-town",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-i-run-a-campaign-where-the-players-own-a-business",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-does-magic-create-social-classes-and-inequality",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
  "how-do-i-build-a-believable-post-scarcity-civilisation",
  "how-would-a-realistic-adventurers-guild-work",
  "how-much-loot-and-how-many-magic-items-should-i-give-my-players",
  "how-does-magic-affect-a-fantasy-economy",
];

const summary: AnswerSummary = {
  slug: "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  question: "How do I build a believable economy for a fantasy world?",
  kind: "framework",
  shortAnswer:
    "Build a believable fantasy economy by tracing six links for each region: what it has and needs, how resources are worked, how goods and labour move, who controls access or takes a share, what strains the arrangement, and what the players can see changing as a result. A believable economy does not need a perfectly calibrated price list; it needs causes the players can see, such as bread costing more after a blocked pass, a mine town having coin but no food, or someone with power responding to the strain.",
  category: "worldbuilding",
  publishedAt: "2026-09-27",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A six-link method for a coherent fantasy economy: resources, production, exchange, control, pressure, and visible consequences, with a worked example.",
  },
};

export default { summary, discovery, relatedAnswers };
