import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-make-travel-interesting-in-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-travel-interesting",
  parentCluster: "adventure-mapping",
  primaryIntent: "how to make travel interesting in a tabletop rpg",
  intentAliases: [
    "how to run travel in dnd",
    "rpg wilderness travel framework",
    "interesting journey mechanics ttrpg",
  ],
  uniqueValue:
    "A five-pillar wilderness travel framework replacing empty random combat with branching route dilemmas, camp roles, tangible time costs, and situational road discoveries.",
  relatedIntents: ["answer-point-crawl", "answer-random-encounter"],
  acknowledgedOverlap: [
    {
      with: "answer-encounter-frequency-travel",
      reason:
        "The travel framework concerns how to structure an engaging journey with routes, roles, and costs; the encounter frequency answer concerns the narrower pacing decision of how often encounters should occur and how much table time each should receive.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  question: "How do you make travel interesting in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "Travel becomes interesting when a journey is structured around genuine decisions rather than random combat interruptions. Rather than rolling for wandering monsters or hand-waving the trip in a single check, give players competing routes with distinct hazards, active travel roles that grant agency, tangible resource trade-offs, and environmental discoveries that reveal the world they are crossing.",
  category: "adventure-design",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Make RPG travel engaging with route choices, meaningful resource costs, active journey roles, and situational encounters instead of combat filler.",
  },
};

export default { summary, discovery };
