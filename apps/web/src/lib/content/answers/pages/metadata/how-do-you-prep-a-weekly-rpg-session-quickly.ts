import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-prep-a-weekly-rpg-session-quickly.ts reuses this summary.
 */
const discovery = {
  id: "answer-prep-weekly-session-quickly",
  parentCluster: "session-prep",
  primaryIntent: "how to prep a weekly rpg session quickly",
  intentAliases: [
    "how to prep a weekly session fast",
    "quick weekly rpg prep routine",
    "fast session prep for gm",
    "how to prepare weekly dnd session quickly",
    "weekly rpg prep checklist",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Provides a repeatable 35-minute timeboxed preparation routine for weekly tabletop campaigns, detailing a 5-step checklist, an overprep comparison, and a practical worked example to prevent GM burnout.",
  relatedIntents: [
    "answer-session-prep",
    "answer-unresolved-plot-hooks",
    "answer-npcs-memorable",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "That page teaches the full procedure from hook to run sheet for GMs who do not yet know what to prepare; this one is a timeboxed routine for GMs already running a weekly campaign.",
    },
    {
      with: "answer-session-prep",
      reason:
        "answer-session-prep establishes the high-level philosophy of prep coverage versus time spent, whereas this guide provides an operational, timeboxed 35-minute step-by-step prep routine and overprep comparison specifically engineered for weekly GM cadences.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-keep-track-of-time-in-a-tabletop-campaign",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-you-write-a-one-shot-adventure",
  "how-do-you-improvise-npcs-on-the-spot",
  "how-do-you-give-hints-for-an-rpg-puzzle-without-giving-away-the-answer",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-recap-a-ttrpg-session",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-i-prepare-a-dnd-session",
];

const summary: AnswerSummary = {
  slug: "how-do-you-prep-a-weekly-rpg-session-quickly",
  question: "How do you prep a weekly RPG session quickly?",
  kind: "framework",
  shortAnswer:
    "Give yourself a 35-minute timebox aimed squarely at the next three hours of play, nothing further out. Pull one or two unresolved hooks from last session's recap, write a strong opening scene, sketch two or three flexible scene nodes instead of a linear plot, prepare one or two portable encounters with condensed stats, and outline two key NPCs with a want and a mannerism. Whatever time is left is an improvisation buffer, and everything else gets generated or improvised live.",
  category: "session-prep",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "A practical, timeboxed 35-minute preparation routine for weekly tabletop RPG sessions. Avoid GM burnout with focused scene nodes, portable encounters, and minimal overprep.",
  },
};

export default { summary, discovery, relatedAnswers };
