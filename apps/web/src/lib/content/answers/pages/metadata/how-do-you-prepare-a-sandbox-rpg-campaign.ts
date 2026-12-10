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

const relatedAnswers: string[] = [
  "how-much-prep-do-you-need-for-an-rpg-session",
  "what-is-a-point-crawl",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "point-crawl-vs-hex-crawl",
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-to-create-rumours-for-a-fantasy-town",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "is-my-rpg-campaign-idea-good",
  "how-do-i-expand-a-simple-rpg-campaign-idea",
  "xp-leveling-vs-milestone-leveling",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "what-rpg-map-making-tool-should-i-use",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "stop-players-investigating-every-detail",
  "what-are-the-classic-must-play-tabletop-rpg-adventures",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-prepare-a-sandbox-rpg-campaign",
  question: "How do you prepare a sandbox RPG campaign?",
  kind: "framework",
  shortAnswer:
    "A sandbox RPG campaign is prepared from the centre outward rather than the top down. Instead of drafting a continental atlas or extensive global lore, establish a compact starting region: one resilient settlement hub, three local factions in active friction, three immediate adventure sites within a day's travel, and a roster of six rumours that point towards distinct hazards and rewards. Worldbuilding beyond that perimeter is only developed when players declare their travel intentions at the end of a session.",
  category: "session-prep",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Prep a rich, player-driven sandbox RPG campaign without burnout using the 1-3-3-6 framework: one hub, three factions, three sites, and six actionable rumours.",
  },
};

export default { summary, discovery, relatedAnswers };
