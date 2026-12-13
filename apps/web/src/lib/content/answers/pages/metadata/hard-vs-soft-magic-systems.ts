import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../hard-vs-soft-magic-systems.ts reuses this summary.
 */
const discovery = {
  id: "answer-hard-vs-soft-magic-systems",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding", "magic-systems"],
  primaryIntent: "hard vs soft magic systems which should you use",
  intentAliases: [
    "hard magic vs soft magic explained",
    "should my magic system be hard or soft",
    "hard magic system rules vs soft magic mystery",
    "choosing between hard soft and hybrid magic systems",
  ],
  userJob: "evaluate",
  uniqueValue:
    "Compares hard and soft magic by predictability, mystery, conflict resolution and narrative role, then helps a writer or GM choose or combine them through one harbour premise shown both ways.",
  relatedIntents: [
    "topic-magic-systems",
    "answer-create-magic-system",
    "answer-types-of-magic-systems",
    "answer-evaluate-magic-system",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "resource-magic-system-evaluation-worksheet",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The creation answer builds a whole system from its purpose, source, capabilities and consequences; this answer compares how predictable the audience should find magic and what that choice does to scenes and conflict.",
    },
    {
      with: "answer-types-of-magic-systems",
      reason:
        "The types answer classifies source, access, method, predictability and narrative role; this answer examines the hard-to-soft predictability scale in depth so a writer or GM can choose its effect on play and plot.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society answer traces how established magic shapes institutions and daily life; this answer focuses on how predictable the audience finds magic and how that shapes mystery and conflict before those wider effects are explored.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "what-are-the-different-types-of-magic-systems",
  "how-do-you-evaluate-a-magic-system",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
];

const summary: AnswerSummary = {
  slug: "hard-vs-soft-magic-systems",
  question: "Hard vs soft magic systems: which should you use?",
  kind: "comparison",
  shortAnswer:
    "Use hard magic when readers or players should be able to predict how magic can solve a problem; use soft magic when uncertainty about what it will do is part of the effect. Neither is inherently better, and a soft system still needs consistent patterns and consequences. You can mix both by making familiar practices dependable while leaving particular forces unexplained.",
  category: "worldbuilding",
  publishedAt: "2026-12-13",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Compare hard and soft magic by what readers and players can predict, how each shapes conflict, and when a hybrid design preserves both planning and mystery.",
  },
};

export default { summary, discovery, relatedAnswers };
