import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-decide-what-a-settlement-produces-imports-and-exports.ts reuses this summary.
 */
const discovery = {
  id: "answer-settlement-production-imports-exports",
  parentCluster: "economy-trade",
  clusters: ["economy-trade"],
  primaryIntent: "how to decide what a settlement produces imports and exports",
  intentAliases: [
    "settlement trade goods production surplus imports exports",
    "what should a fantasy town produce and trade",
    "how to give an rpg settlement an economy",
  ],
  uniqueValue:
    "A six-step method deriving a settlement ledger (production, surplus, imports, exports) from local resources, skills, institutions, strategic position, routes, tools, and rulers, with a mining-town worked example and named dependencies.",
  userJob: "create",
  relatedIntents: [
    "answer-believable-fantasy-economy",
    "generator-settlement",
    "generator-world",
    "generator-faction",
    "for-economy-trade",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-believable-fantasy-economy",
      reason:
        "The economy guide designs a coherent world-scale system, while this answer derives one settlement's production, surplus, imports, and exports as a local ledger.",
    },
    {
      with: "answer-geographically-realistic-town-village",
      reason:
        "This answer derives a settlement's production, surplus, imports, and exports as a local ledger; the geography answer places the land and facilities that make that ledger possible.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  question: "How do I decide what a settlement produces, imports, and exports?",
  kind: "how-to",
  shortAnswer:
    "Derive a settlement's trade from its surroundings and capabilities rather than picking goods at will: note local resources, what its people and institutions can do, what it controls or connects, and the routes that carry goods and visitors. Production can use imported inputs or provide services; surplus is what remains after local demand, while imports may feed local needs or make exports possible. Goods made, processed, or passed onward, and services sold to travellers or neighbours, all give a settlement ways to earn.",
  category: "worldbuilding",
  publishedAt: "2026-09-27",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Derive a settlement's production, imports, and exports from local resources, skills, position, routes, and rulers, with worked trade examples.",
  },
};

export default { summary, discovery };
