import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-give-hints-for-an-rpg-puzzle-without-giving-away-the-answer.ts reuses this summary.
 */
const discovery = {
  id: "answer-rpg-puzzle-hints",
  parentCluster: "puzzle-design",
  clusters: ["puzzle"],
  primaryIntent:
    "how do you give players hints for an rpg puzzle without giving away the answer",
  intentAliases: [
    "rpg puzzle hints",
    "giving hints without spoiling the puzzle",
    "puzzle hint ladder",
  ],
  uniqueValue:
    "A three-step escalating hint ladder (restate, point at change, state the goal) distinct from the broader puzzle-design answer's multiple-solutions framework, with the exact criteria for when to climb it.",
  relatedIntents: [
    "generator-puzzle",
    "answer-rpg-puzzles",
    "example-bell-beneath-blackglass",
    "example-null-key-reliquary",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-rpg-puzzles",
      reason:
        "Both cover puzzle design in the same cluster, but the broader answer owns how to design a puzzle that has multiple solutions and cheap failure; this answer owns the narrower, distinct problem of what a GM says out loud mid-session once a puzzle has already stalled.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-design-rpg-puzzles-that-do-not-stall-the-game",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-i-run-secret-doors-in-dnd",
];

const summary: AnswerSummary = {
  slug: "how-do-you-give-hints-for-an-rpg-puzzle-without-giving-away-the-answer",
  question:
    "How do you give players hints for an RPG puzzle without giving away the answer?",
  kind: "how-to",
  shortAnswer:
    "Use a three-step hint ladder that gets more concrete each time it fires, but never states the exact solution: first repeat an existing clue in a new form, then point at whatever changed as a result of the party's last attempt, then state the puzzle's immediate goal without naming the method. Escalate one step at a time, and only when the table has genuinely stalled rather than on a fixed schedule.",
  category: "adventure-design",
  publishedAt: "2026-09-10",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A three-step escalating hint ladder for tabletop RPG puzzles: restate a clue, point at what changed, then state the goal without the method. When to climb it, and when not to.",
  },
};

export default { summary, discovery, relatedAnswers };
