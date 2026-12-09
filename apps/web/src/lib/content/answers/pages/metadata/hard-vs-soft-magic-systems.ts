import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../hard-vs-soft-magic-systems.ts reuses this summary.
 */
const discovery = {
  id: "answer-hard-vs-soft-magic-systems",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "hard vs soft magic systems which should you use",
  intentAliases: [
    "hard magic vs soft magic explained",
    "should my magic system be hard or soft",
    "hard magic system rules vs soft magic mystery",
    "choosing a magic system for fantasy writing and ttrpgs",
  ],
  userJob: "evaluate",
  uniqueValue:
    "A comparison of hard and soft magic by how much readers and players can predict, how each resolves conflict, and how hybrid designs place different kinds of magic at different points on the scale, shown through the same premise written both ways.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The create-a-magic-system answer covers how to build any system from source, cost, limits and social consequences; this answer compares how explicitly rules are known to the audience and which approach, or mix, suits a given story or campaign.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society hub traces what magic does to institutions once its properties are set; this answer focuses on the prior choice of how predictable magic feels to readers and players and what that choice does to mystery and conflict.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer sets how widely magic is distributed and encountered; this answer sets how legible its rules are, which is a separate dial that can sit at either end for rare or common magic alike.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "hard-vs-soft-magic-systems",
  question: "Hard vs soft magic systems: which should you use?",
  kind: "comparison",
  shortAnswer:
    "Choose hard magic when readers or players should be able to predict what magic can and cannot do and use that knowledge to solve problems; choose soft magic when magic should stay partly unknown so it creates wonder, dread or pressure that characters must answer by other means. Neither is better, and soft does not mean inconsistent. Most settings mix the two, with everyday magic fairly legible and rare or ancient magic kept opaque.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Compare hard and soft magic by predictability, mystery and conflict resolution, see the same premise written both ways, and choose or mix them for your story or campaign.",
  },
};

export default { summary, discovery };
