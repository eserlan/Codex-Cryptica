import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-build-a-point-crawl-for-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-build-a-point-crawl",
  parentCluster: "adventure-mapping",
  primaryIntent: "how to build a point crawl for an rpg",
  intentAliases: [
    "how to design a point crawl",
    "point crawl creation guide",
    "building a point crawl map",
    "pointcrawl prep rpg",
    "how to make a point crawl",
  ],
  uniqueValue:
    "A five-step construction guide and copyable six-node example with route costs, alternate approaches, and consequences to track during play.",
  relatedIntents: [
    "answer-point-crawl",
    "answer-travel-interesting",
    "for-sandbox-campaigns",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-point-crawl",
      reason:
        "The definition page ('what is a point crawl') defines the structure, component anatomy, and when to choose point crawls over hex crawls; this how-to page teaches the step-by-step procedure for laying out nodes, establishing travel trade-offs, and engineering loops.",
    },
    {
      with: "answer-travel-interesting",
      reason:
        "Travel interesting teaches journey procedures (camp roles, road dilemmas, weather hazards); this page teaches how to map and lay out the static point crawl network.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-is-a-point-crawl",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "point-crawl-vs-hex-crawl",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "what-rpg-map-making-tool-should-i-use",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
];

const summary: AnswerSummary = {
  slug: "how-do-you-build-a-point-crawl-for-an-rpg",
  question: "How do you build a point crawl for an RPG?",
  kind: "how-to",
  shortAnswer:
    "To build a point crawl, name five to seven places the party could visit, connect them with routes, and note each route's travel time, cost, and known risk. Give the party at least two meaningful ways to reach an important destination, then decide what changes if they take longer or accept a hazard.",
  category: "worldbuilding",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Build a playable RPG point crawl in five steps. Copy a six-location route map with travel times, hazards, alternate approaches and consequences.",
  },
};

export default { summary, discovery, relatedAnswers };
