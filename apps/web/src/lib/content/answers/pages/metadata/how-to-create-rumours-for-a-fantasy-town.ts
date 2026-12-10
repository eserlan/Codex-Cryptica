import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-to-create-rumours-for-a-fantasy-town.ts reuses this summary.
 */
const discovery = {
  id: "answer-create-fantasy-town-rumours",
  parentCluster: "settlement-creation",
  clusters: ["rumour", "settlement-creation"],
  primaryIntent: "how to create rumours for a fantasy town",
  intentAliases: [
    "fantasy town rumour table",
    "how to write rpg town rumours",
    "fantasy rumour ideas for a town",
  ],
  uniqueValue:
    "A source-and-consequence rumour method that makes true, distorted, and false reports actionable, so each one leads to an investigation and changes the town when the party acts on it.",
  relatedIntents: [
    "answer-settlement-contents",
    "answer-sandbox-campaign-prep",
    "generator-rumour",
    "generator-settlement",
    "generator-tavern",
    "generator-news-sheet-generator",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-settlement-contents",
      reason:
        "The settlement answer prepares the town's locations, economy, people, and local problem, while this page builds the information network that reveals and changes those elements.",
    },
    {
      with: "answer-sandbox-campaign-prep",
      reason:
        "The sandbox answer uses a compact set of rumours as part of regional campaign preparation, while this page explains how to write and update each rumour inside one fantasy town.",
    },
    {
      with: "answer-cyberpunk-city-district",
      reason:
        "The cyberpunk district answer designs the physical and political structure of one district, while this page designs the rumour sources and consequences that make information travel through a fantasy town.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
];

const summary: AnswerSummary = {
  slug: "how-to-create-rumours-for-a-fantasy-town",
  question: "How do you create rumours for a fantasy town?",
  kind: "framework",
  shortAnswer:
    "Create fantasy-town rumours by tying each one to a named source, a local tension, and a consequence the party can discover or change. Write a small mix of true, distorted, and false reports, but make every one point towards a person, place, object, or event the players can pursue. The useful question is not whether a rumour is accurate, but why this speaker believes it and what changes if the party repeats, tests, or ignores it.",
  category: "worldbuilding",
  publishedAt: "2026-09-08",
  labels: ["fantasy", "rumour"],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Write useful fantasy-town rumours with sources, true and false claims, local tension, consequences, and leads players can investigate.",
  },
};

export default { summary, discovery, relatedAnswers };
