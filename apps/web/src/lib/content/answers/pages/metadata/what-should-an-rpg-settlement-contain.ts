import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-should-an-rpg-settlement-contain.ts reuses this summary.
 */
const discovery = {
  id: "answer-settlement-contents",
  parentCluster: "settlement-creation",
  primaryIntent: "what should an rpg settlement contain",
  intentAliases: ["how to design a fantasy town", "rpg town prep checklist"],
  uniqueValue:
    "Prep sized to what gets used (a reason to exist, four enterable places, three wants, one unsolved problem) plus what to leave out.",
  relatedIntents: [
    "generator-settlement",
    "answer-base-building-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-cyberpunk-city-district",
      reason:
        "This answer gives general settlement prep, while the cyberpunk district answer applies it to power, infrastructure, exclusion, and street-level jobs.",
    },
    {
      with: "answer-npcs-per-town",
      reason:
        "This answer covers everything a settlement needs (locations, economy, problem) and gives a rough people count; the NPC count answer isolates how many named NPCs specifically, at what scale, and when to add more.",
    },
    {
      with: "answer-base-building-system-selection",
      reason:
        "This answer guides settlement content and prep; the base-building comparison evaluates which game rules support developing a settlement or other home over time.",
    },
    {
      with: "answer-geographically-realistic-town-village",
      reason:
        "This answer is a prep checklist for a settlement's purpose, places, people, and problem; the geography answer lays those elements out around water, terrain, routes, and growth.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-ttrpgs-let-you-build-and-upgrade-a-base",
  "how-do-you-create-a-fictional-language-for-an-rpg",
  "what-is-a-point-crawl",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "what-makes-a-good-random-encounter",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-to-create-a-cyberpunk-city-district",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-many-npcs-does-an-rpg-town-need",
  "how-to-create-rumours-for-a-fantasy-town",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "what-should-players-be-able-to-upgrade-in-an-rpg-base",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "what-rpg-map-making-tool-should-i-use",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-do-i-run-a-campaign-where-the-players-own-a-business",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "how-do-i-design-a-geographically-realistic-town-or-village",
];

const summary: AnswerSummary = {
  slug: "what-should-an-rpg-settlement-contain",
  question: "What should an RPG settlement contain?",
  kind: "framework",
  shortAnswer:
    "Whatever the party will interact with, plus the one thing that explains why the place exists. In practice that is three or four locations they can enter, two or three people worth talking to, one local problem nobody has solved, and a reason for the settlement to be here rather than a mile downriver. A full civic census is wasted prep; the reason-to-exist is what makes the place feel real in one sentence.",
  category: "worldbuilding",
  publishedAt: "2026-08-30",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Prepare a reason to exist, three or four enterable places, three people who want things, and one unsolved problem. A worked example, and what to leave out.",
  },
};

export default { summary, discovery, relatedAnswers };
