import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-manage-a-campaign-timeline-in-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-manage-campaign-timeline",
  parentCluster: "campaign-management",
  primaryIntent: "how to manage a campaign timeline in an rpg",
  intentAliases: [
    "rpg campaign timeline tracker",
    "how to track dated events in a campaign",
    "campaign chronology framework",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A four-kind-of-date framework (exact, relative, approximate, future) for recording campaign chronology as linked, lookup-ready timeline entries instead of prose recaps.",
  relatedIntents: [
    "answer-track-time-in-campaign",
    "answer-campaign-notes",
    "answer-unresolved-plot-hooks",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-track-time-in-campaign",
      reason:
        "That page covers in-fiction pacing during play: dungeon turns, travel watches, and downtime clocks. This page covers recording the world's permanent chronology afterwards: dated events, their precision, and which entities they touch.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-keep-track-of-time-in-a-tabletop-campaign",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-organise-npc-relationships",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-you-recap-a-ttrpg-session",
  "xp-leveling-vs-milestone-leveling",
  "how-much-of-the-plot-should-a-dm-prepare",
  "what-rpg-map-making-tool-should-i-use",
  "how-do-i-take-useful-rpg-notes-during-play",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-do-i-organise-a-dnd-campaign",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  question: "How do you manage a campaign timeline in an RPG?",
  kind: "framework",
  shortAnswer:
    "Log every event with the most precise date you actually know, not the date you wish you knew: exact when a session pins it down, a season or a year when it does not, and a relative marker such as 'three days after the fire' when there is no calendar yet at all. Attach each entry to the entities it involves rather than burying it in a prose recap, and the timeline answers 'what happened, and when' without you rereading six sessions of notes.",
  category: "campaign-notes",
  publishedAt: "2026-09-07",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "A framework for tracking RPG campaign chronology: exact, relative, approximate and future dates, linked to the entities each event involves.",
  },
};

export default { summary, discovery, relatedAnswers };
