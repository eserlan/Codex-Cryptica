import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-make-npcs-memorable-without-lots-of-prep.ts reuses this summary.
 */
const discovery = {
  id: "answer-npcs-memorable",
  parentCluster: "npc-creation",
  primaryIntent: "how to make npcs memorable without lots of prep",
  intentAliases: [
    "how to make memorable npcs",
    "quick npc creation framework",
    "lightweight npc design rpg",
  ],
  uniqueValue:
    "A five-element table-ready NPC anatomy replacing biographical prep with an immediate want, physical mannerism, contradiction, relationship hook, and sensory tag.",
  relatedIntents: ["generator-npc", "answer-npc-relationships"],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-organise-npc-relationships",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "what-makes-a-good-random-encounter",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-create-a-magic-system",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-you-improvise-npcs-on-the-spot",
  "how-many-npcs-does-an-rpg-town-need",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-much-campaign-lore-should-players-be-expected-to-remember",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
  "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-make-npcs-memorable-without-lots-of-prep",
  question: "How do you make NPCs memorable without lots of prep?",
  kind: "framework",
  shortAnswer:
    "NPCs become memorable when defined by playable surface cues rather than hidden backstory. Instead of writing paragraphs of history that players never discover, give each non-player character five immediate elements: an urgent concrete want, an observable physical mannerism or vocal cadence, a sharp internal contradiction, an existing relationship hook, and one striking sensory detail.",
  category: "running-the-game",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: {
    ...{ clusters: [], userJob: "understand", acknowledgedOverlap: [] },
    ...discovery,
  },
  seo: {
    description:
      "Make tabletop RPG NPCs unforgettable in seconds using a 5-point framework: an immediate want, physical mannerism, contradiction, relationship hook, and sensory tag.",
  },
};

export default { summary, discovery, relatedAnswers };
