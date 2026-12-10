import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-plan-story-arcs-for-an-rpg-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-plan-story-arcs-rpg-campaign",
  parentCluster: "campaign-notes",
  primaryIntent: "how to plan story arcs for an rpg campaign",
  userJob: "adopt-workflow",
  intentAliases: [
    "how to structure a dnd campaign into arcs",
    "how many sessions should a campaign arc last",
    "should i plan my whole dnd campaign in advance",
    "how far ahead should i plan a campaign arc",
    "how to break a campaign into adventures",
    "dnd story arc planning",
  ],
  uniqueValue:
    "A three-horizon method that separates campaign pressures, arc conflicts and next-session prep, with a three-arc harbour-cult example where each arc resolves on its own and a player choice can change or remove the next arc.",
  relatedIntents: [
    "answer-how-much-plot-should-a-dm-prepare",
    "answer-start-dnd-campaign",
    "answer-dnd-campaign-organisation",
    "answer-manage-campaign-timeline",
    "answer-session-prep",
    "answer-turn-rpg-idea-into-adventure",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-how-much-plot-should-a-dm-prepare",
      reason:
        "That page teaches how much plot to prepare without scripting player actions using firm, conditional and open prep; this page teaches how to structure a long campaign into flexible arcs with their own conflicts and resolutions, and how far ahead each horizon should be prepared.",
    },
    {
      with: "answer-dnd-campaign-organisation",
      reason:
        "That page organises a D&D campaign by things and relationships; this page organises campaign time into arcs that connect through consequences rather than a fixed episode order.",
    },
    {
      with: "answer-structure-dnd-campaign",
      reason:
        "This page teaches how to structure a long campaign into flexible arcs with their own conflicts and resolutions, and how far ahead each horizon should be prepared; the D&D tier page teaches how scope, decisions and threats change across levels 1 to 20.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-organise-a-dnd-campaign",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-you-generate-useful-rpg-rumours",
  "how-to-adapt-a-video-game-into-a-tabletop-rpg",
  "how-do-i-structure-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  question: "How do I plan story arcs for a long-running RPG campaign?",
  kind: "framework",
  shortAnswer:
    "Sketch the campaign's central tensions and possible direction, develop the current arc and a few future possibilities, but prepare only the next session in detail. Give each arc its own problem and resolution that changes the situation, and let player decisions decide what follows. A simple way to keep prep light is three horizons: a broad campaign horizon for threats and factions, an arc horizon for the current conflict and its stakes, and a session horizon for the locations, NPCs and choices you need next time you play.",
  category: "campaign-notes",
  publishedAt: "2026-10-10",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Plan a campaign with three horizons: broad campaign pressures, a playable arc with its own conflict and resolution, and detailed prep for only the next session.",
  },
};

export default { summary, discovery, relatedAnswers };
