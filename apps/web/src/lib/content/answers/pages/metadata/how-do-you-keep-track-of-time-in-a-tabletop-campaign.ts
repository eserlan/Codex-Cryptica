import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-keep-track-of-time-in-a-tabletop-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-track-time-in-campaign",
  parentCluster: "campaign-management",
  primaryIntent: "how to keep track of time in a tabletop campaign",
  intentAliases: [
    "tracking time in dnd",
    "ttrpg time tracking guide",
    "how to track time in an rpg campaign",
    "dungeon turns and travel watches",
    "campaign calendar management",
    "pacing time in tabletop rpgs",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A three-tier tabletop time-tracking framework linking 10-minute dungeon turns, 4-hour travel watches, and ticking faction clocks into an engine of table urgency.",
  relatedIntents: [
    "answer-prep-weekly-session-quickly",
    "answer-run-heist-in-tabletop-rpg",
    "answer-worldbuilding-from-scratch",
    "answer-manage-campaign-timeline",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-manage-campaign-timeline",
      reason:
        "This page covers in-fiction pacing during play: dungeon turns, travel watches, and downtime clocks. The other page covers recording the world's permanent chronology afterwards: dated events, their precision, and which entities they touch.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-i-look-for-in-an-rpg-campaign-manager",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "xp-leveling-vs-milestone-leveling",
];

const summary: AnswerSummary = {
  slug: "how-do-you-keep-track-of-time-in-a-tabletop-campaign",
  question: "How do you keep track of time in a tabletop campaign?",
  kind: "framework",
  shortAnswer:
    "Track it at three separate scales: ten-minute dungeon turns for tactical resource use, four-to-six-hour travel watches for overland journeys, and a campaign calendar with ticking faction clocks so the world keeps moving whether the party acts or rests.",
  category: "campaign-notes",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Master time tracking in your tabletop RPG. Learn how to manage 10-minute dungeon turns, overland travel watches, and ticking faction clocks to maintain table tension.",
  },
};

export default { summary, discovery, relatedAnswers };
