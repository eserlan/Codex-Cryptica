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

export default { summary, discovery };
