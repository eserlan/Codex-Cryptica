import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-scarcity-shortages-prices-conflict",
  parentCluster: "economy-trade",
  clusters: ["economy-trade"],
  primaryIntent:
    "how scarcity and shortages affect prices and conflict in an rpg world",
  intentAliases: [
    "rpg shortage price rises faction conflict",
    "how to run scarcity in a fantasy campaign",
    "fantasy world shortages effects on trade",
  ],
  uniqueValue:
    "A five-link method (missing good, access, behaviour responses, competing claims, visible signs) for running shortages through group responses rather than price maths, with a charcoal-crisis worked example.",
  userJob: "understand",
  relatedIntents: [
    "answer-believable-fantasy-economy",
    "answer-settlement-production-imports-exports",
    "answer-trade-routes-shape-cities-kingdoms",
    "generator-faction",
    "generator-settlement",
    "for-economy-trade",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-post-scarcity-civilisation",
      reason:
        "This answer runs shortages through changing access, group responses, and visible pressure when goods can run out; the post-scarcity answer designs a guaranteed material floor and shifts conflict toward finite attention, places, consent, and competing values.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-you-create-a-fantasy-faction",
  "how-to-create-rumours-for-a-fantasy-town",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
  "how-do-i-build-a-believable-post-scarcity-civilisation",
  "how-does-magic-affect-a-fantasy-economy",
];

const summary: AnswerSummary = {
  slug: "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  question:
    "How do scarcity and shortages affect prices and conflict in an RPG world?",
  kind: "framework",
  shortAnswer:
    "Run scarcity as a short chain: name what is missing and why, decide who loses access first, then let each affected group respond through changed prices or terms, rationing, conservation, substitutes, redistribution, migration, or smuggling. Scarcity changes access; changed access forces responses; incompatible responses can create conflict. Players feel a shortage through changed behaviour and visible pressure, not through an inflation formula, so track who holds stock, who needs it, and who can act rather than tracking percentages.",
  category: "worldbuilding",
  publishedAt: "2026-09-27",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run RPG shortages beyond higher prices: changing access, rationing, substitutes, competing responses, and visible pressure, with a worked example.",
  },
};

export default { summary, discovery, relatedAnswers };
