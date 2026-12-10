import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../point-crawl-vs-hex-crawl.ts reuses this summary.
 */
const discovery = {
  id: "answer-point-crawl-vs-hex-crawl",
  parentCluster: "adventure-mapping",
  primaryIntent: "point crawl vs hex crawl for rpg campaigns",
  intentAliases: [
    "point crawl versus hex crawl",
    "should i use a point crawl or hex crawl",
  ],
  userJob: "evaluate",
  uniqueValue:
    "Compares the two exploration structures by what players can choose and discover, how much geography remains on the map, and the prep each demands, with direct campaign-fit guidance.",
  relatedIntents: [
    "answer-point-crawl",
    "answer-build-a-point-crawl",
    "answer-travel-interesting",
    "for-west-marches",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-point-crawl",
      reason:
        "The point-crawl definition explains its nodes, links, and basic use; this comparison helps a GM choose between that structure and a hex crawl before preparing a region.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-is-a-point-crawl",
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "what-rpg-map-making-tool-should-i-use",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-many-random-encounters-during-rpg-travel",
];

const summary: AnswerSummary = {
  slug: "point-crawl-vs-hex-crawl",
  question: "Point crawl vs hex crawl: which should you use?",
  kind: "comparison",
  shortAnswer:
    "Use a point crawl when play is about choosing between known or rumoured destinations and routes, with each journey carrying a clear cost. Use a hex crawl when finding the landscape is itself the game: the party chooses a direction, exposes unknown ground, and manages time and supplies across a broad region. Neither is more open by default; they make different parts of exploration visible at the table.",
  category: "worldbuilding",
  publishedAt: "2026-09-07",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Choose between a point crawl and hex crawl for your RPG campaign. Compare player freedom, prep, map detail, hidden information, and campaign fit.",
  },
};

export default { summary, discovery, relatedAnswers };
