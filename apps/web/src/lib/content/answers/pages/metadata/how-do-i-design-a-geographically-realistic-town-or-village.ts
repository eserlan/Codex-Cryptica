import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-design-a-geographically-realistic-town-or-village.ts reuses this summary.
 */
const discovery = {
  id: "answer-geographically-realistic-town-village",
  parentCluster: "settlement-creation",
  clusters: ["settlement-creation", "worldbuilding"],
  primaryIntent: "how to design a geographically realistic town or village",
  intentAliases: [
    "how are medieval towns laid out around rivers and wells",
    "how to design a realistic fantasy town map",
    "where should settlements be built relative to water and floodplains",
    "fantasy village layout rivers roads farmland",
    "how geography shapes city streets markets and districts",
  ],
  uniqueValue:
    "A spatial method for laying out a settlement from reliable water, flood-safe building ground, food-producing hinterland, movement routes and staged historical growth, with a three-stage river-crossing worked example and a 10-minute sketch sequence.",
  userJob: "create",
  relatedIntents: [
    "answer-settlement-contents",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-settlement-production-imports-exports",
    "answer-living-fantasy-city",
    "generator-settlement",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-settlement-contents",
      reason:
        "The settlement contents answer decides what to prepare and why a settlement exists. This answer decides where homes, streets, fields, markets, mills, workshops and walls sit in physical relation to water, terrain and routes.",
    },
    {
      with: "answer-trade-routes-shape-cities-kingdoms",
      reason:
        "The trade routes answer maps the wider network of routes, tolls and rival paths between settlements. This answer lays out movement and facilities inside one settlement and its immediate hinterland.",
    },
    {
      with: "answer-settlement-production-imports-exports",
      reason:
        "The production answer derives what one settlement makes, imports and exports. This answer places the fields, grazing, woodland, fisheries, mills and stores that make that production physically possible.",
    },
    {
      with: "answer-living-fantasy-city",
      reason:
        "The living city answer shows how prepared districts, routines and groups feel active during play. This answer explains the geographical layout that produced those districts and streets.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-an-rpg-settlement-contain",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "where-do-worldbuilding-ideas-come-from",
];

const summary: AnswerSummary = {
  slug: "how-do-i-design-a-geographically-realistic-town-or-village",
  question: "How do I design a geographically realistic town or village?",
  kind: "how-to",
  shortAnswer:
    "Start with reliable clean water that people can reach in every season, then place homes on safe, buildable ground above flood risk, surround the settlement with the fields, grazing, woodland and fisheries that feed it, and let roads to the crossing, market and fields shape the streets. Add facilities where the work happens, such as the mill on the stream and warehouses by the quay, and let later growth explain bent streets, old walls and districts outside the gates. There is no single correct medieval layout: water, terrain, climate, technology, government and history change the answer each time.",
  category: "worldbuilding",
  publishedAt: "2026-10-18",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Lay out a town or village from reliable water, flood-safe ground, fields, routes and staged growth, with a three-stage river-crossing example and sketch steps.",
  },
};

export default { summary, discovery, relatedAnswers };
