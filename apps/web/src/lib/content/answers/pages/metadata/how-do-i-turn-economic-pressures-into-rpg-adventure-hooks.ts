import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-turn-economic-pressures-into-rpg-adventure-hooks.ts reuses this summary.
 */
const discovery = {
  id: "answer-economic-pressures-adventure-hooks",
  parentCluster: "economy-trade",
  clusters: ["economy-trade"],
  primaryIntent: "how to turn economic pressures into rpg adventure hooks",
  intentAliases: [
    "economy based adventure hooks for rpgs",
    "turn trade disputes into quests",
    "economic conflict adventure ideas tabletop",
  ],
  uniqueValue:
    "A five-step conversion (pressure, winners and losers, responses, collision, two doors) that turns cluster pressures into open situations with timetables, closing with four worked cases.",
  userJob: "create",
  relatedIntents: [
    "answer-believable-fantasy-economy",
    "answer-settlement-production-imports-exports",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-scarcity-shortages-prices-conflict",
    "generator-faction",
    "for-economy-trade",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-you-create-quest-hooks-without-railroading",
  "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-i-run-a-campaign-where-the-players-own-a-business",
  "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
];

const summary: AnswerSummary = {
  slug: "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  question: "How do I turn economic pressures into RPG adventure hooks?",
  kind: "how-to",
  shortAnswer:
    "Convert any economic pressure into a hook by naming who gains and who pays, giving each side a response the party can observe, letting those responses collide over something both sides need, and leaving the party a clear way in with more than one employer to choose between. A shortage, a new route, or a blocked pass becomes playable the moment two interested groups pull in opposite directions and either of them would pay the party to tip the balance.",
  category: "session-prep",
  publishedAt: "2026-09-27",
  labels: [],
  discovery: { ...{ acknowledgedOverlap: [] }, ...discovery },
  seo: {
    description:
      "Convert shortages, tolls, and blocked routes into open adventure situations with winners, losers, prizes, and two doors in.",
  },
};

export default { summary, discovery, relatedAnswers };
