import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-prepare-an-rpg-session-step-by-step.ts reuses this summary.
 */
const discovery = {
  id: "answer-prepare-session-step-by-step",
  parentCluster: "session-prep",
  primaryIntent: "how to prepare an rpg session step by step",
  intentAliases: [
    "how to prep an rpg session",
    "how to prepare an rpg session",
    "how to prep a ttrpg session",
    "how to plan a dnd session",
    "how to write a dnd session",
    "gm session prep checklist",
    "how to turn a hook into a session",
    "what to prepare before a dnd session",
    "how to write a session without railroading players",
  ],
  uniqueValue:
    "A nine-step procedure that takes one hook to a one-page run sheet for a single session, contrasting scripted and playable prep, with a full hook-to-run-sheet worked example, a 30-minute version and a copyable prep template.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-session-prep",
    "answer-prep-weekly-session-quickly",
    "answer-turn-rpg-idea-into-adventure",
    "answer-in-person-gm-notes",
    "tools-session-prep-builder",
  ],
  acknowledgedOverlap: [
    {
      with: "tools-session-prep-builder",
      reason:
        "This Answer teaches the nine-step prep method for the reader to follow; the tool is an interactive workspace that applies the same steps to the GM's own hook.",
    },
    {
      with: "answer-session-prep",
      reason:
        "That page answers how much prep is enough and separates essential prep from worldbuilding; this one is the step-by-step procedure for producing that essential prep from a hook.",
    },
    {
      with: "answer-prep-weekly-session-quickly",
      reason:
        "That page is a timeboxed routine for GMs already running a weekly campaign; this one teaches the full procedure from hook to run sheet for GMs who do not yet know what to prepare.",
    },
    {
      with: "answer-turn-rpg-idea-into-adventure",
      reason:
        "That page develops a premise into a playable adventure situation; this one turns a hook or current situation into material for the next single session.",
    },
    {
      with: "answer-run-one-shot-rpg-session",
      reason:
        "This answer is a general preparation procedure for an upcoming session; the run answer begins when the one-shot starts and handles live choices through its epilogue.",
    },
    {
      with: "answer-in-person-gm-notes",
      reason:
        "That page covers how to organise notes and reference material at the table; this one covers what to prepare before the session.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "how-do-i-expand-a-simple-rpg-campaign-idea",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-you-write-a-one-shot-adventure",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-improvise-npcs-on-the-spot",
  "how-do-i-pace-an-rpg-one-shot",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-long-should-a-ttrpg-session-be",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "how-do-i-run-my-first-online-tabletop-rpg-session",
  "how-do-i-run-a-one-shot-rpg-session",
  "how-do-i-plan-a-one-shot-rpg-session",
];

const summary: AnswerSummary = {
  slug: "how-do-i-prepare-an-rpg-session-step-by-step",
  question: "How do I prepare an RPG session step by step?",
  kind: "how-to",
  shortAnswer:
    "Prepare a situation rather than a script. Work out where play starts and what is changing tonight. Prepare the people who matter, places the players might visit and information they can act on; decide how the world reacts to success, failure or delay. Give critical information more than one route, keep a short reserve of names and complications, then put what you need on one page for the table. The plan should still work when the players choose a route you did not expect.",
  category: "session-prep",
  publishedAt: "2026-09-25",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Turn a hook into a session you can run: nine prep steps, scripted versus playable prep, a worked example, a 30-minute version and a copyable prep template.",
  },
};

export default { summary, discovery, relatedAnswers };
