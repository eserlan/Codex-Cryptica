import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-many-npcs-does-an-rpg-town-need.ts reuses this summary.
 */
const discovery = {
  id: "answer-npcs-per-town",
  parentCluster: "npc-creation",
  primaryIntent: "how many npcs does an rpg town need",
  intentAliases: [
    "how many named npcs per town",
    "npc count for rpg settlement",
    "how many characters does a town need dnd",
  ],
  uniqueValue:
    "Sizes the named cast to the length of the visit (three to five for a stopover, six to ten for a recurring base) rather than to population, and gives a reuse-before-adding rule to stop the roster from sprawling.",
  relatedIntents: ["answer-settlement-contents", "answer-npcs-memorable"],
  acknowledgedOverlap: [
    {
      with: "answer-settlement-contents",
      reason:
        "The settlement answer covers everything a settlement needs (locations, economy, problem); this answer isolates the single question of how many named NPCs specifically, at what scale, and when to add more.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-an-rpg-settlement-contain",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-organise-npc-relationships",
  "how-do-you-improvise-npcs-on-the-spot",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "stop-players-investigating-every-detail",
];

const summary: AnswerSummary = {
  slug: "how-many-npcs-does-an-rpg-town-need",
  question: "How many NPCs does an RPG town need?",
  kind: "framework",
  shortAnswer:
    "A town needs roughly three to five named NPCs for a single visit, six to ten for a settlement the party returns to across a campaign, and no fixed number for the background population, which stays unnamed until a player addresses someone directly. Scale by how many roles the party will interact with, not by the town's population figure, and add named NPCs only when the story creates a reason for one.",
  category: "adventure-design",
  publishedAt: "2026-09-07",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Three to five named NPCs for a stopover, six to ten for a recurring base. How to scale a town's cast by role instead of population, with a worked example.",
  },
};

export default { summary, discovery, relatedAnswers };
