import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-to-create-a-sci-fi-star-system-for-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-create-sci-fi-star-system",
  parentCluster: "worldbuilding",
  primaryIntent: "how to create a sci-fi star system for an rpg",
  intentAliases: [
    "sci-fi star system worldbuilding",
    "how to design a space rpg star system",
    "rpg star system design",
  ],
  uniqueValue:
    "A tabletop-first star system framework that turns locations into an economic network, then adds travel constraints, competing claimants, hazards, and a live flashpoint that creates immediate crew decisions.",
  relatedIntents: [
    "generator-star-system",
    "generator-world",
    "for-space-opera",
    "for-traveller",
    "answer-make-alien-species-believable",
    "answer-travel-interesting",
    "answer-worldbuilding-from-scratch",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-make-alien-species-believable",
      reason:
        "The alien species answer develops one culture from biology and environment, while this answer organises destinations, travel, trade, and disputes across a whole playable system.",
    },
    {
      with: "answer-worldbuilding-from-scratch",
      reason:
        "The worldbuilding answer starts any campaign from a local sandbox, while this page gives science-fiction campaigns a system-scale route and faction framework.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-make-an-alien-species-feel-believable",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-start-worldbuilding-from-scratch",
  "what-kind-of-ship-should-a-sci-fi-rpg-party-start-with",
  "what-rpg-should-i-play-for-an-over-the-top-space-opera",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
];

const summary: AnswerSummary = {
  slug: "how-to-create-a-sci-fi-star-system-for-an-rpg",
  question: "How do you create a sci-fi star system for an RPG?",
  kind: "framework",
  shortAnswer:
    "Create a sci-fi star system for an RPG by giving each major body a job in the local economy, then placing travel limits, competing factions, hazards, and a current dispute between those places. Start with three to five destinations the crew can reach, decide what moves between them, and make at least one route or resource worth fighting over. The system becomes playable when a journey changes who can act, what supplies cost, or which problem reaches the crew first.",
  category: "worldbuilding",
  publishedAt: "2026-09-08",
  labels: ["sci-fi"],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Build a playable sci-fi RPG star system with useful locations, travel limits, competing factions, hazards, resources, and adventure hooks.",
  },
};

export default { summary, discovery, relatedAnswers };
