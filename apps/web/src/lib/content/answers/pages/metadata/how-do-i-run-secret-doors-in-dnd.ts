import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-secret-doors-in-dnd.ts reuses this summary.
 */
const discovery = {
  id: "answer-secret-doors-dnd",
  parentCluster: "adventure-mapping",
  clusters: ["adventure-mapping", "running-the-game"],
  primaryIntent: "how to run secret doors in d&d",
  intentAliases: [
    "passive perception and secret doors",
    "finding hidden doors in d&d",
    "repeated investigation checks for secret doors",
    "what happens when players fail to find a secret door",
    "how to open a secret door in d&d",
    "how to stop perception check dogpiles",
  ],
  uniqueValue:
    "Shows how passive Perception locates a secret door, when an independently motivated active search can still fail, and how to handle its opening without redundant checks.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-run-mystery-without-railroading",
    "answer-rpg-puzzles",
    "answer-rpg-puzzle-hints",
    "answer-huge-ruined-city-exploration",
    "answer-run-stealth-mission-in-tabletop-rpg",
    "answer-prepare-dnd-session",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-rpg-puzzles",
      reason:
        "The puzzle answer owns designing multi-solution puzzles that cannot stall play; this answer owns the narrower exploration procedure for one hidden door, from passive notice through search retries to opening.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "The mystery answer owns redundant clue networks for essential conclusions; this answer applies the same care to a single door and covers the check-by-check adjudication the mystery page does not.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-design-rpg-puzzles-that-do-not-stall-the-game",
  "how-do-you-give-hints-for-an-rpg-puzzle-without-giving-away-the-answer",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
  "how-do-i-prepare-a-dnd-session",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-secret-doors-in-dnd",
  question:
    "How do I run secret doors in D&D without endless Perception checks?",
  kind: "how-to",
  shortAnswer:
    "Use passive Perception to determine whether a character notices a secret door without searching; meeting its DC locates the door, though its catch can remain unknown. If passive detection fails but the party has a reason to search, call for one active check only when a plausible approach could still fail and failure has a cost. Once found, the door opens without another roll unless its mechanism is a distinct problem.",
  category: "running-the-game",
  publishedAt: "2026-10-18",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run secret doors without redundant checks: passive detection, active searches after a missed door, and a DC 15 worked example.",
  },
};

export default { summary, discovery, relatedAnswers };
