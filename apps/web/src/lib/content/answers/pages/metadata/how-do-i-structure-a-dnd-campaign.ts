import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-structure-a-dnd-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-structure-dnd-campaign",
  parentCluster: "campaign-notes",
  primaryIntent: "how do i structure a dnd campaign from levels 1 to 20",
  userJob: "adopt-workflow",
  intentAliases: [
    "how to structure a dnd campaign from level 1 to 20",
    "dnd tiers of play explained",
    "how to plan a dnd campaign by level",
    "do i need to plan to level 20 in dnd",
    "what changes at higher levels in dnd",
    "dnd campaign planning by tier",
    "how long should a dnd campaign be in levels",
  ],
  uniqueValue:
    "Explains what changes across fifth edition D&D's four tiers of play in scope, decision-making, relationships and threats, with a branching four-tier mountain example where each tier resolves on its own and a player choice can redirect or prevent the next, plus a four-question tier worksheet and an explicit level 8 stopping point.",
  relatedIntents: [
    "answer-plan-story-arcs-rpg-campaign",
    "answer-how-much-plot-should-a-dm-prepare",
    "answer-start-dnd-campaign",
    "answer-dnd-campaign-organisation",
    "answer-xp-leveling-vs-milestone-leveling",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-plan-story-arcs-rpg-campaign",
      reason:
        "That page teaches how to structure a long campaign into flexible arcs using campaign, arc and session horizons; this page teaches what changes as D&D characters advance through the four tiers of play and how to give each tier its own conflict, climax and stopping point.",
    },
    {
      with: "answer-how-much-plot-should-a-dm-prepare",
      reason:
        "That page teaches how much plot to prepare using firm events, conditional triggers and open outcomes; this page uses tiers to decide the scale of conflict and consequence at each stage of a D&D campaign.",
    },
    {
      with: "answer-start-dnd-campaign",
      reason:
        "That page covers choosing a premise, agreeing rules and preparing the first playable situation; this page begins after the start and covers how scope, stakes and play change as the characters gain levels.",
    },
    {
      with: "answer-dnd-campaign-organisation",
      reason:
        "That page organises a D&D campaign by entities and relationships so facts stay retrievable; this page organises campaign time by tier so each level band has a distinct conflict and a satisfying ending.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-organise-a-dnd-campaign",
  "xp-leveling-vs-milestone-leveling",
  "how-do-i-encourage-party-bonding-during-downtime",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
];

const summary: AnswerSummary = {
  slug: "how-do-i-structure-a-dnd-campaign",
  question: "How do I structure a D&D campaign from levels 1 to 20?",
  kind: "framework",
  shortAnswer:
    "Structure a D&D campaign by tier rather than by individual level. Sketch a distinct conflict, cast and climax for levels 1 to 4, 5 to 10, 11 to 16 and 17 to 20, give each tier an ending that would satisfy on its own, and let what the player characters do decide whether and how the next tier begins. You do not need to reach level 20: a campaign that resolves its central conflict at level 5, 8 or 12 is complete, and higher levels widen the party's options and the consequences of their choices without requiring them to govern territory or face world-ending threats.",
  category: "campaign-notes",
  publishedAt: "2026-11-15",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Plan a D&D campaign across four tiers of play, with evolving threats, meaningful downtime, growing influence and satisfying story arcs.",
  },
};

export default { summary, discovery, relatedAnswers };
