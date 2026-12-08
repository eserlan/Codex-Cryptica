import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-trade-routes-shape-cities-kingdoms",
  parentCluster: "economy-trade",
  clusters: ["economy-trade"],
  primaryIntent: "how trade routes shape cities and kingdoms in an rpg world",
  intentAliases: [
    "trade routes worldbuilding fantasy cities",
    "how do trade routes affect kingdoms in rpgs",
    "rpg trade route tolls and rival paths",
  ],
  uniqueValue:
    "Five map-placing questions (valuable nodes, who captures value, local and kingdom effects, cargo-fit and rival paths, stoppage costs) that turn a drawn route into settlements, state choices, and rivalries, with a harbour-versus-road worked example.",
  userJob: "create",
  relatedIntents: [
    "answer-believable-fantasy-economy",
    "answer-settlement-production-imports-exports",
    "generator-settlement",
    "generator-faction",
    "generator-world",
    "for-economy-trade",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-believable-fantasy-economy",
      reason:
        "This answer maps choke points, collectors, and rival routes onto settlements; the economy answer traces resources, production, exchange, and pressure across a whole region.",
    },
    {
      with: "answer-geographically-realistic-town-village",
      reason:
        "This answer maps regional routes, valuable nodes, and the power around them; the geography answer lays out movement within one settlement and its immediate hinterland.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  question: "How do trade routes shape cities and kingdoms in an RPG world?",
  kind: "framework",
  shortAnswer:
    "Trade routes shape settlements wherever movement becomes easier, safer, cheaper, more concentrated, or easier to control. Crossings and passes matter, but so do junctions, deep-water harbours, markets, and places that offer storage, repairs, credit, or reliable passage. Ask who captures value from the flow, which goods suit each path, what grows around it, how rulers respond, and who bears the cost if it stops. The answers place towns, infrastructure, factions, and rivalries on the map without simulating an entire economy.",
  category: "worldbuilding",
  publishedAt: "2026-09-27",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Place trade power on the map: valuable route nodes, who captures value, cargo-fit, kingdom choices, rival paths, and who bears the cost when trade stops.",
  },
};

export default { summary, discovery };
