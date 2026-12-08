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

export default { summary, discovery };
