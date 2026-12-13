import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-write-a-good-call-of-cthulhu-one-shot.ts reuses this summary.
 */
const discovery = {
  id: "answer-write-call-of-cthulhu-one-shot",
  parentCluster: "adventure-mapping",
  clusters: ["adventure-mapping", "session-prep"],
  primaryIntent: "how to write a call of cthulhu one shot",
  intentAliases: [
    "call of cthulhu one shot tips",
    "how to write a coc scenario",
    "homebrew call of cthulhu scenario",
    "how to structure a call of cthulhu mystery",
    "call of cthulhu scenario pacing",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Provides a single-session cosmic horror mystery framework with redundant clue vectors, escalation clocks, and incomplete-understanding conclusions.",
  acknowledgedOverlap: [
    {
      with: "answer-write-one-shot-adventure",
      reason:
        "The cornerstone one-shot guide provides a system-neutral four-beat framework against the table clock, whereas this answer specifically addresses Call of Cthulhu's investigative clue networks, escalating dread, and Sanity-pressured single-session structures.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "The general mystery guide covers the Three-Clue Rule and open-ended perpetrator timelines, whereas this answer focuses on single-session cosmic horror pacing, countdown clocks, and surviving with partial knowledge.",
    },
    {
      with: "answer-investigative-horror-system-selection",
      reason:
        "The system selection guide compares different investigative horror games, whereas this answer provides a dedicated scenario-writing framework specifically for Call of Cthulhu.",
    },
  ],
  relatedIntents: [
    "answer-write-one-shot-adventure",
    "answer-run-mystery-without-railroading",
    "answer-investigative-horror-system-selection",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-write-a-one-shot-adventure",
  "how-do-you-run-a-mystery-without-railroading",
  "what-rpg-should-i-play-for-investigative-horror",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-i-pace-an-rpg-one-shot",
];

const summary: AnswerSummary = {
  slug: "how-do-i-write-a-good-call-of-cthulhu-one-shot",
  question: "How do I write a good Call of Cthulhu one-shot?",
  kind: "framework",
  shortAnswer:
    "Design backward from a hidden truth, and give investigators more than one route to facts the scenario needs them to find. For especially critical deductions, three clue vectors are a useful benchmark. Let the threat escalate as the investigation continues, then resolve the crisis through player choices rather than complete occult knowledge.",
  category: "adventure-design",
  publishedAt: "2026-09-25",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A framework for designing single-session Call of Cthulhu mysteries, with resilient clue routes, flexible escalation clocks, Sanity considerations, and multiple endings.",
  },
};

export default { summary, discovery, relatedAnswers };
