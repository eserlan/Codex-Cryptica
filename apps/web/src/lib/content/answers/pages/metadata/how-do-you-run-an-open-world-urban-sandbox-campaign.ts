import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-an-open-world-urban-sandbox-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-open-world-urban-sandbox",
  parentCluster: "sandbox-campaigns",
  primaryIntent: "how to run an open-world urban sandbox campaign",
  intentAliases: [
    "open world city sandbox rpg",
    "urban sandbox campaign",
    "how to run a city sandbox campaign",
    "open-world urban sandbox",
  ],
  uniqueValue:
    "A city-specific sandbox method: five linked districts on a copyable neighbourhood map and key, one recurring location and contact per district, rumours that point across districts, and progress clocks with visible signs, run through a five-step session loop. Distinct from regional sandbox prep and from single-city depth play.",
  relatedIntents: [
    "answer-sandbox-campaign-prep",
    "answer-single-city-campaign",
    "answer-run-factions-sandbox",
    "answer-track-faction-turns-between-sessions",
    "for-sandbox-campaigns",
    "topic-heists",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-sandbox-campaign-prep",
      reason:
        "That page preps a general regional sandbox that expands outward from a hub as players travel. This page stays inside one city and covers what city play needs instead: district-to-district choice, recurring urban locations, rumour routes, and clocks that change streets between visits.",
    },
    {
      with: "answer-single-city-campaign",
      reason:
        "That page runs one city for depth: a small recurring cast, permanent consequences, and secrets split across that cast. This page runs one city for open choice: a neighbourhood map and key players can move across in any order, clocks that advance whether a district is visited or not, and a session loop that turns that movement into prep.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "That page gives the general faction method (goal, resource, rival, scheduled move). This page applies pressure inside a city through district clocks with player-visible signs and shows how a clock changes a named street, price, or patrol when it ticks.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-to-create-a-cyberpunk-city-district",
  "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  "how-do-you-generate-useful-rpg-rumours",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-an-open-world-urban-sandbox-campaign",
  question: "How do you run an open-world urban sandbox campaign?",
  kind: "framework",
  shortAnswer:
    "Run an open-world urban sandbox by making one small city fully traversable instead of making a large city partly detailed: draw five linked districts on a simple neighbourhood map, give each district one recurring location, one named contact, and one thing players can change there, then connect the districts with rumours and progress clocks that move when established actions, events, or schedules advance them, whether the party is present or not. Each session, show any changes that occurred, offer the leads the city has produced, let the players choose where to go in any order, review clocks for established causes, and end by asking where they are heading next so you prep only that ground.",
  category: "adventure-design",
  publishedAt: "2026-12-09",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Run a city sandbox players can roam freely: five districts, a neighbourhood map and key, recurring locations, rumours, evolving clocks, and a session loop.",
  },
};

export default { summary, discovery, relatedAnswers };
