import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-long-should-a-ttrpg-session-be.ts reuses this summary.
 */
const discovery = {
  id: "answer-ttrpg-session-length",
  parentCluster: "running-the-game",
  clusters: ["running-the-game", "session-prep"],
  primaryIntent: "how long should a ttrpg session be",
  intentAliases: [
    "how long should a dnd session be",
    "typical rpg session length",
    "how many hours should a tabletop rpg session last",
    "how long should i run a game store rpg session",
    "how long should a dungeons and dragons session last",
    "ideal ttrpg session length",
    "how long do dnd sessions last",
    "rpg session length guide",
    "2 hour vs 4 hour rpg session",
  ],
  userJob: "understand",
  uniqueValue:
    "Gives GMs a practical session-length framework with trade-offs by duration and a context-by-context guide for home, store, online, one-shot and limited-time groups, plus pacing and fixed-slot planning so they can choose a sustainable length rather than a single ideal number.",
  relatedIntents: [
    "answer-pace-rpg-one-shot",
    "answer-short-session",
    "answer-monthly-campaign",
    "answer-prepare-session-step-by-step",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-pace-rpg-one-shot",
      reason:
        "This page compares general booked session lengths across play contexts; the one-shot page teaches how to pace content within a fixed single-session slot.",
    },
    {
      with: "answer-short-session",
      reason:
        "This page compares general booked session lengths; the short-session page focuses on designing a complete episode for a constrained 30-minute slot.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-pace-an-rpg-one-shot",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-run-a-campaign-when-you-only-play-once-a-month",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-i-enjoy-tabletop-rpgs-again",
];

const summary: AnswerSummary = {
  slug: "how-long-should-a-ttrpg-session-be",
  question: "How long should a TTRPG session be?",
  kind: "framework",
  shortAnswer:
    "There is no single ideal: most groups settle on a booking of two and a half to four hours, including setup, breaks and packing up. Three hours is a dependable default for home and online games, four hours works well for a weekly evening with a break in the middle, and a two-hour booking can be plenty when the content is planned around the window. Pick a predictable slot you can sustain, tell players the expected finish time in advance, and shape the adventure to fit the time you have rather than squeezing a fixed amount of plot into every session.",
  category: "running-the-game",
  publishedAt: "2026-10-01",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A practical guide to TTRPG session length: 2, 3, 4 and 5 hour trade-offs, advice for home, store and online play, and how to plan around a fixed slot.",
  },
};

export default { summary, discovery, relatedAnswers };
