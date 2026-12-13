import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-does-magic-affect-a-fantasy-economy.ts reuses this summary.
 */
const discovery = {
  id: "answer-magic-affects-fantasy-economy",
  parentCluster: "economy-trade",
  clusters: ["economy-trade", "worldbuilding"],
  primaryIntent: "how does magic affect a fantasy economy",
  intentAliases: [
    "how magic changes fantasy prices trade and labour",
    "magic and economics in fantasy worldbuilding",
    "fantasy economy with magical services and transport",
    "what happens to trade when magic is real",
  ],
  uniqueValue:
    "A seven-channel method for tracing one bounded magical capability through scarcity, substitutes, productivity, transport, labour, regulation and externalities, with a worked grain and salt trade ledger showing who gains, who loses and what changes at market.",
  userJob: "understand",
  relatedIntents: [
    "answer-believable-fantasy-economy",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-magic-creates-social-classes-and-inequality",
    "answer-scarcity-shortages-prices-conflict",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-settlement-production-imports-exports",
    "answer-post-scarcity-civilisation",
    "generator-settlement",
    "generator-faction",
    "generator-world",
    "for-economy-trade",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
      reason:
        "The guild finance answer sets dues, wages and a common fund inside one organisation; this answer follows how a magical capability changes prices, jobs and trade across an economy.",
    },
    {
      with: "answer-believable-fantasy-economy",
      reason:
        "The economy answer builds a whole regional economy from resources, production, exchange, control, pressure and consequences; this answer starts from one magical capability and follows how it reprices that chain.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society hub maps magic across schooling, work, faith, law, war, status and government; this answer stays inside markets and trade, following prices, jobs, routes and side effects in detail.",
    },
    {
      with: "answer-scarcity-shortages-prices-conflict",
      reason:
        "The scarcity answer runs a shortage through access, group responses and visible pressure; this answer explains how a magical capability changes what is scarce in the first place, and who controls the new bottleneck.",
    },
    {
      with: "answer-post-scarcity-civilisation",
      reason:
        "The post-scarcity answer designs a society where basic goods are guaranteed; this answer assumes bounded magic inside a limited economy and traces the costs and bottlenecks that remain.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-create-social-classes-and-inequality",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-i-build-a-believable-post-scarcity-civilisation",
];

const summary: AnswerSummary = {
  slug: "how-does-magic-affect-a-fantasy-economy",
  question: "How does magic affect a fantasy economy?",
  kind: "framework",
  shortAnswer:
    "Magic affects a fantasy economy by moving scarcity rather than removing it. A bounded capability that keeps grain sound, carries goods further, or does the work of several hands makes that one task cheaper, then makes its casters, reagents, licences, or side effects the constraint everyone must plan around. Follow one capability at a time: what it replaces, how much more it produces, which jobs it shrinks or creates, how far it lets places trade, who is allowed to sell it, and what cost lands on people who never cast it.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Follow one spell into prices, jobs and trade: scarcity, substitutes, output, transport, labour, rules and side effects, with a worked grain and salt example.",
  },
};

export default { summary, discovery, relatedAnswers };
