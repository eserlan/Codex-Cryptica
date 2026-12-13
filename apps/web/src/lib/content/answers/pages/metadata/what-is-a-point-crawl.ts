import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-is-a-point-crawl.ts reuses this summary.
 */
const discovery = {
  id: "answer-point-crawl",
  parentCluster: "adventure-mapping",
  primaryIntent: "what is a point crawl",
  intentAliases: ["point crawl meaning"],
  uniqueValue:
    "Defines the structure, names its parts, works a fen example with real travel costs, and says when not to use one.",
  relatedIntents: ["answer-point-crawl-vs-hex-crawl", "generator-point-crawl"],
  acknowledgedOverlap: [
    {
      with: "answer-point-crawl-vs-hex-crawl",
      reason:
        "This page defines point crawls and their component parts; the comparison page helps a GM decide between point crawls and hex crawls before choosing a mapping structure.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-an-rpg-settlement-contain",
  "what-makes-a-good-random-encounter",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "how-do-you-design-rpg-puzzles-that-do-not-stall-the-game",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "point-crawl-vs-hex-crawl",
  "what-rpg-map-making-tool-should-i-use",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "how-many-random-encounters-during-rpg-travel",
];

const summary: AnswerSummary = {
  slug: "what-is-a-point-crawl",
  question: "What is a point crawl?",
  kind: "definition",
  shortAnswer:
    "A point crawl is a way of mapping an adventure area as a set of named locations joined by explicit routes, rather than as a grid of hexes or squares. Players choose which link to travel along instead of which direction to walk, so the map is a small network of nodes and edges: this village connects to that ford, the ford connects to the ruined watchtower. It keeps overland and dungeon travel meaningful without asking anyone to track movement rates across empty terrain.",
  category: "worldbuilding",
  publishedAt: "2026-08-30",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A point crawl maps an adventure as named locations joined by explicit routes, not a hex grid. What it is made of, a worked fen example, and when not to use one.",
  },
};

export default { summary, discovery, relatedAnswers };
