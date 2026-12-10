import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-an-rpg-campaign-in-one-city.ts reuses this summary.
 */
const discovery = {
  id: "answer-single-city-campaign",
  parentCluster: "sandbox-campaigns",
  primaryIntent: "how to run an rpg campaign in one city",
  intentAliases: [
    "single city rpg campaign",
    "how to run a campaign confined to one city",
  ],
  uniqueValue:
    "A depth-over-breadth framework for confining a whole campaign to one city: three to five districts, a recurring cast of six to eight NPCs with relationships to each other, locations that change permanently, and secrets split across the cast rather than held by one villain.",
  relatedIntents: [
    "answer-sandbox-campaign-prep",
    "answer-settlement-contents",
    "answer-cyberpunk-city-district",
    "answer-run-factions-sandbox",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-sandbox-campaign-prep",
      reason:
        "That page preps a breadth-first regional sandbox (one hub, three sites, six rumours) that expands outward as players travel. This page assumes the campaign stays inside one city and goes for depth instead: fewer locations and NPCs, reused repeatedly, with consequences that compound.",
    },
    {
      with: "answer-settlement-contents",
      reason:
        "That page covers what a single settlement needs for a session or two. This page covers structuring an entire multi-session campaign around one city: districts as recurring sites, a cast that persists, and secrets layered across sessions.",
    },
    {
      with: "answer-gta-inspired-tabletop-campaign",
      reason:
        "This answer gives a genre-neutral depth-over-breadth framework for any single-city campaign, whereas the GTA-inspired campaign answer specialises it for a modern crime sandbox with a repeatable job loop, police heat, and underworld standing.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-to-create-a-cyberpunk-city-district",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-organise-npc-relationships",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-many-npcs-does-an-rpg-town-need",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-an-rpg-campaign-in-one-city",
  question: "How do you run an RPG campaign in one city?",
  kind: "framework",
  shortAnswer:
    "Run a campaign in one city by trading breadth for depth: prepare a handful of districts instead of a whole map, build a small recurring cast the party keeps running into, let locations change permanently when the party acts, and layer secrets so each one implicates people the table already knows. A city campaign works when the same names, streets, and debts keep resurfacing rather than when new ones get introduced every session.",
  category: "adventure-design",
  publishedAt: "2026-09-07",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Run a whole campaign in one city with a depth-over-breadth framework: a few districts, a recurring NPC cast, permanent consequences, and layered secrets.",
  },
};

export default { summary, discovery, relatedAnswers };
