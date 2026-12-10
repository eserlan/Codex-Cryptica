import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-make-a-magic-system-internally-consistent.ts reuses this summary.
 */
const discovery = {
  id: "answer-magic-system-internal-consistency",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how do you make a magic system internally consistent",
  intentAliases: [
    "magic system consistency checklist",
    "how to keep magic rules consistent in fiction",
    "magic rules continuity across scenes",
    "rule ledger for a magic system",
    "fixing contradictions in a magic system",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A rule ledger and scene-by-scene continuity workflow for checking that magic behaves the same way in every scene, with causal dependencies, bounded exceptions and a worked contradiction and revision.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-magic-affects-politics-and-government",
    "answer-find-loopholes-in-a-magic-system",
    "answer-magic-system-limitations",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The creation answer designs a system's source, costs, limits and societal ripples; this answer assumes a draft exists and checks that its stated rules produce the same behaviour in every scene, with a ledger, dependency tracing and a contradiction repair.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society answer traces what a system's properties do to institutions and daily life; this answer checks the prior question of whether those properties stay stable enough across scenes for any consequence to be trusted.",
    },
    {
      with: "answer-magic-system-limitations",
      reason:
        "The limitations answer designs a system's boundaries and how to bound exceptions; this answer checks that the boundaries and exceptions already recorded hold across scenes, chapters and sessions.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-do-you-find-loopholes-in-a-magic-system",
  "how-do-you-design-limitations-for-a-magic-system",
  "how-do-you-balance-a-magic-system",
];

const summary: AnswerSummary = {
  slug: "how-do-you-make-a-magic-system-internally-consistent",
  question: "How do you make a magic system internally consistent?",
  kind: "framework",
  shortAnswer:
    "Keep a short rule ledger that records what magic can do, what it needs, what it costs, what it can never do and what each effect depends on. Before a scene, check the effect you want against that ledger; after it, log any new exception with its cost and limits. If a scene breaks a rule, revise the scene, or revise the rule and carry the change through every earlier and later consequence.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Use a rule ledger, causal dependencies and bounded exceptions to keep magic behaving consistently across scenes, with a worked contradiction and revision.",
  },
};

export default { summary, discovery, relatedAnswers };
