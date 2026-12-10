import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../xp-leveling-vs-milestone-leveling.ts reuses this summary.
 */
const discovery = {
  id: "answer-xp-leveling-vs-milestone-leveling",
  parentCluster: "character-campaign-progression",
  clusters: ["character-campaign-progression"],
  primaryIntent:
    "choose between xp and milestone levelling in a tabletop rpg campaign",
  intentAliases: [
    "xp vs milestone leveling",
    "should I use XP or milestone leveling",
    "advantages of XP leveling",
    "advantages of milestone leveling",
    "how to award XP without encouraging combat",
    "milestone vs xp d&d",
  ],
  userJob: "evaluate",
  uniqueValue:
    "A system-neutral decision guide comparing the behaviour and pacing signalled by XP and milestone advancement, with hybrid options and worked examples across dungeon, sandbox, intrigue, and mission campaigns.",
  relatedIntents: [
    "answer-sandbox-campaign-prep",
    "answer-manage-campaign-timeline",
    "answer-track-time-in-campaign",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-you-keep-track-of-time-in-a-tabletop-campaign",
  "how-do-i-structure-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "xp-leveling-vs-milestone-leveling",
  question: "XP vs milestone levelling: which should I use?",
  kind: "comparison",
  shortAnswer:
    "Use XP levelling when you want progress to be visible and tied to what characters accomplish; use milestones when you want levels to follow agreed campaign goals or story developments. XP can reward the wrong behaviour if its sources are narrow, while milestones can feel arbitrary if players cannot see what moves them forward. Choose the reward signal and pace your group wants, not a universal winner.",
  category: "session-prep",
  publishedAt: "2026-09-22",
  labels: [],
  discovery: { ...{ acknowledgedOverlap: [] }, ...discovery },
  seo: {
    description:
      "Compare XP and milestone levelling, see how each shapes player behaviour and campaign pace, and choose a method or hybrid that fits your table.",
  },
};

export default { summary, discovery, relatedAnswers };
