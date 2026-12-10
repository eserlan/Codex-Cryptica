import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-exploration-in-a-huge-ruined-city.ts reuses this summary.
 */
const discovery = {
  id: "answer-huge-ruined-city-exploration",
  parentCluster: "adventure-mapping",
  clusters: ["adventure-mapping", "settlement-creation"],
  primaryIntent: "how to run exploration in a huge ruined city",
  intentAliases: [
    "how to run a city sized dungeon",
    "how to make exploring ruins interesting in an rpg",
    "how to structure exploration of a large rpg location",
    "how to run urban exploration without mapping every street",
    "how to run exploration in a ruined megacity",
    "fallen capital exploration structure rpg",
  ],
  uniqueValue:
    "A practical city-scale exploration procedure using districts as nodes, routes with changing states, orientation cues, nested sites, fiction-led information and route rewards that improve mobility over time.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-build-a-point-crawl",
    "answer-point-crawl",
    "answer-travel-interesting",
    "answer-living-fantasy-city",
    "answer-settlement-contents",
    "answer-fantasy-faction",
    "answer-sandbox-campaign-prep",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-build-a-point-crawl",
      reason:
        "That page teaches pointcrawl construction for wilderness regions; this page applies and extends the method specifically to dense urban ruins where districts replace wild landmarks and vertical routes, gates and nested interiors add city-specific structure.",
    },
    {
      with: "answer-living-fantasy-city",
      reason:
        "The living city page teaches daily rhythms and civic pressures that make an inhabited settlement feel active; this page teaches spatial exploration structure for ruined, district-scale locations where the loop is discovery, routes and gates rather than civic life.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "The mystery page structures non-linear clue discovery and culprit timelines; this page structures spatial exploration through ruined districts, routes and gates. The shared wording about avoiding railroading describes different play problems.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "what-is-a-point-crawl",
  "point-crawl-vs-hex-crawl",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "what-rpg-map-making-tool-should-i-use",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "how-do-i-run-secret-doors-in-dnd",
  "how-can-i-make-free-custom-maps-for-online-tabletop-rpgs",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-exploration-in-a-huge-ruined-city",
  question: "How do I run exploration in a huge ruined city?",
  kind: "framework",
  shortAnswer:
    "Run a huge ruined city as a layered pointcrawl, not as one giant dungeon map. Give districts distinct identities, connect them with routes whose costs and risks players can weigh, and use landmarks or other orientation cues to help them choose goals without seeing everything. As they travel, tell them what they know, advance relevant time and supplies, and resolve an event only when uncertainty or pressure makes it matter. Reveal information when the fiction gives them a reason to learn it; treat obstacles as pressures they can approach in different ways, and let mastered routes become quick summaries until something changes. Reward progress with faster, safer movement and deeper understanding, while factions, hazards and route conditions continue to shift between expeditions.",
  category: "adventure-design",
  publishedAt: "2026-09-29",
  labels: ["fantasy", "sci-fi", "modern", "post-apocalyptic"],
  discovery: discovery,
  seo: {
    description:
      "Run a ruined city as a layered pointcrawl with districts, changing routes, orientation cues, fiction-led discovery, nested sites and a practical travel loop.",
  },
};

export default { summary, discovery, relatedAnswers };
