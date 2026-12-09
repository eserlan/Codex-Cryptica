import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-prepare-a-sandbox-rpg-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-sandbox-campaign-prep",
  parentCluster: "sandbox-campaigns",
  primaryIntent: "how to prepare a sandbox rpg campaign",
  intentAliases: [
    "how to prep a sandbox campaign",
    "sandbox rpg prep framework",
    "how to run an open world rpg",
    "prepping a sandbox rpg",
    "minimum viable sandbox prep",
  ],
  uniqueValue:
    "A minimum-viable sandbox prep framework replacing premature world atlas generation with a starting hub, three local factions in active friction, three adventure sites within a day's travel, and six visible rumours.",
  relatedIntents: [
    "for-sandbox-campaigns",
    "answer-session-prep",
    "answer-point-crawl",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-gta-inspired-tabletop-campaign",
      reason:
        "This answer prepares a general regional sandbox with a hub, factions, sites, and rumours, whereas the GTA-inspired campaign answer adapts sandbox prep for an urban crime campaign with a job loop, downtime, and shifting city consequences.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-prepare-a-sandbox-rpg-campaign",
  question: "How do you prepare a sandbox RPG campaign?",
  kind: "framework",
  shortAnswer:
    "A sandbox RPG campaign is prepared from the centre outward rather than the top down. Instead of drafting a continental atlas or extensive global lore, establish a compact starting region: one resilient settlement hub, three local factions in active friction, three immediate adventure sites within a day's travel, and a roster of six rumours that point towards distinct hazards and rewards. Worldbuilding beyond that perimeter is only developed when players declare their travel intentions at the end of a session.",
  category: "session-prep",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: {
    ...{ clusters: [], userJob: "understand", acknowledgedOverlap: [] },
    ...discovery,
  },
  seo: {
    description:
      "Prep a rich, player-driven sandbox RPG campaign without burnout using the 1-3-3-6 framework: one hub, three factions, three sites, and six actionable rumours.",
  },
};

export default { summary, discovery };
