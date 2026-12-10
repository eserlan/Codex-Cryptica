import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-much-prep-do-you-need-for-an-rpg-session.ts reuses this summary.
 */
const discovery = {
  id: "answer-session-prep",
  parentCluster: "session-prep",
  primaryIntent: "how much prep do you need for an rpg session",
  intentAliases: [
    "how much prep do i need for an rpg session",
    "how much should a gm prep",
    "how much prep for a dnd session",
    "how long should session prep take",
    "low prep gming",
  ],
  uniqueValue:
    "Replaces the search for a universal prep-time ratio with a seven-item coverage checklist, a clear stopping rule, a compact worked example, and the essential/reusable/optional-worldbuilding distinction that explains why more hours prepped isn't the same as better prepared.",
  relatedIntents: [
    "answer-campaign-notes",
    "answer-random-encounter",
    "answer-npc-relationships",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "That page is the step-by-step procedure for producing a session's prep from a hook; this one answers how much prep is enough and separates essential prep from worldbuilding.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-organise-rpg-campaign-notes",
  "what-makes-a-good-random-encounter",
  "how-do-you-organise-npc-relationships",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "what-should-i-look-for-in-an-rpg-campaign-manager",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "what-rpg-system-is-good-for-solo-play",
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-i-pace-an-rpg-one-shot",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-long-should-a-ttrpg-session-be",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-start-a-dnd-campaign",
  "what-are-the-pros-and-cons-of-becoming-a-dungeon-master",
  "how-do-i-plan-a-one-shot-rpg-session",
];

const summary: AnswerSummary = {
  slug: "how-much-prep-do-you-need-for-an-rpg-session",
  question: "How much prep do you need for an RPG session?",
  kind: "framework",
  shortAnswer:
    "You have enough prep when you can start the next session, respond to the likely player choices, and improvise or defer the rest without stalling the table. There is no time or page-count that applies to every GM, system or campaign: judge by coverage, not hours. If you know the immediate situation, the people in it and what they want, a couple of likely places, a complication or two, and what happens if the players do nothing, you are ready whether that took twenty minutes or two hours.",
  category: "session-prep",
  publishedAt: "2026-08-31",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Know when to stop preparing for an RPG session with a practical coverage checklist, stopping rule, and a compact worked example. More worldbuilding is optional, not a readiness test.",
  },
};

export default { summary, discovery, relatedAnswers };
