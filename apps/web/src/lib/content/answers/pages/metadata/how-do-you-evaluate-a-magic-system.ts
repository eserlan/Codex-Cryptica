import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-evaluate-a-magic-system.ts reuses this summary.
 */
const discovery = {
  id: "answer-evaluate-magic-system",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how to evaluate a magic system",
  intentAliases: [
    "how to critique a magic system",
    "magic system review rubric",
    "how to test a magic system for flaws",
    "magic system feedback checklist",
    "evaluate hard or soft magic system",
  ],
  userJob: "evaluate",
  uniqueValue:
    "A ten-dimension evaluation rubric for an existing magic system draft, adapted for hard, soft or hybrid intent, with evidence-based verdicts, a worked before and after critique, and a copyable worksheet that turns findings into revision priorities.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-magic-system-limitations",
    "answer-find-loopholes-in-a-magic-system",
    "answer-magic-system-internal-consistency",
    "answer-balance-magic-system",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The creation answer designs a new system from costs, limits and consequences; this evaluation answer assumes a draft exists and judges it against intent, finds exploits and contradictions, and orders the revisions.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society hub traces what a finished system does to schooling, work, law and government; this answer uses world consequences as one of ten dimensions when deciding whether a draft needs revision.",
    },
    {
      with: "answer-find-loopholes-in-a-magic-system",
      reason:
        "The loopholes answer shows how to hunt for exploits in depth; this answer scores exploits as one of ten dimensions and decides how urgently a found loophole must be fixed.",
    },
    {
      with: "answer-balance-magic-system",
      reason:
        "The balance answer adjusts power and cost between users; this answer judges the whole draft against its intent and orders revisions across all ten dimensions, balance included.",
    },
    {
      with: "resource-magic-system-evaluation-worksheet",
      reason:
        "The worksheet is the fillable form for recording verdicts; this answer teaches the rubric behind it, how to adapt it to hard, soft or hybrid intent, and how to order the revisions it produces.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer sets how widely magic is available; this answer checks that choice under the access dimension and tests whether the draft keeps to it in practice.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-do-you-design-limitations-for-a-magic-system",
  "how-do-you-find-loopholes-in-a-magic-system",
  "how-do-you-make-a-magic-system-internally-consistent",
  "how-do-you-balance-a-magic-system",
  "how-does-magic-change-society-in-a-fantasy-world",
];

const summary: AnswerSummary = {
  slug: "how-do-you-evaluate-a-magic-system",
  question: "How do you evaluate a magic system?",
  kind: "framework",
  shortAnswer:
    "Evaluate a magic system against the job it is meant to do, not against a fixed ideal. Write down its intended feel, then test ten dimensions (identity, consistency, limits, cost, exploits, access, progression, world consequences, narrative purpose and clarity) with evidence from the draft itself. Mark each dimension strong, workable or in need of revision, quote the line or scene that proves the verdict, and fix contradictions and dominant exploits before you polish anything else.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "A ten-dimension rubric to evaluate a magic system draft: worked critique, revision priorities and a copyable worksheet for hard, soft or hybrid magic.",
  },
};

export default { summary, discovery, relatedAnswers };
