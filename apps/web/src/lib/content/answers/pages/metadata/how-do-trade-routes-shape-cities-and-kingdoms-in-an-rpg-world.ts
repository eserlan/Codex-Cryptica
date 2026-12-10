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

const relatedAnswers: string[] = [
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-fantasy-faction",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
  "how-do-i-design-a-geographically-realistic-town-or-village",
  "how-does-magic-affect-a-fantasy-economy",
];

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

export default { summary, discovery, relatedAnswers };
