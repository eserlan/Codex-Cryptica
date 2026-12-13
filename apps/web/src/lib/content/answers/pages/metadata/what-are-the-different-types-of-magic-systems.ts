import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-are-the-different-types-of-magic-systems.ts reuses this summary.
 */
const discovery = {
  id: "answer-types-of-magic-systems",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "what are the different types of magic systems",
  intentAliases: [
    "types of magic systems in fantasy worldbuilding",
    "magic system classification by source access and method",
    "how to classify a magic system for a novel or ttrpg",
    "magic system categories explained",
  ],
  userJob: "understand",
  uniqueValue:
    "Classifies any magic system on five separate axes (source, access, method, predictability and narrative function) with original profiles across the axes, so labels such as innate, ritual or hard describe one choice each rather than competing boxes.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-magic-discovery-origin",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The creation answer designs costs, limits and consequences for a new system; this answer classifies an existing or imagined system by source, access, method, predictability and narrative function so the writer can name what kind of system they have.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer sets how widely magic is distributed through aptitude, training and everyday exposure; this answer uses access as one classification axis and leaves the detailed prevalence decisions to that page.",
    },
    {
      with: "answer-magic-discovery-origin",
      reason:
        "The discovery answer traces how people first learned magic and how that history shapes authority; this answer treats origin as the source axis of a classification and does not retell discovery history.",
    },
    {
      with: "answer-hard-vs-soft-magic-systems",
      reason:
        "The types answer classifies source, access, method, predictability and narrative role; the hard versus soft answer examines the predictability scale in depth to help a writer or GM choose its effect on play and plot.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-does-magic-affect-politics-and-government",
];

const summary: AnswerSummary = {
  slug: "what-are-the-different-types-of-magic-systems",
  question: "What are the different types of magic systems?",
  kind: "framework",
  shortAnswer:
    "Magic systems are best classified on five separate axes rather than sorted into single boxes: where the power comes from (source), who can obtain it (access), how it is worked (method), how far its rules can be known in advance (predictability), and what job it does in the story (narrative function). Labels such as innate, divine, ritual or hard each answer only one of those questions, so one system normally carries one label from every axis at once.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Classify a magic system by source, access, method, predictability and narrative function, with worked profiles that show how the axes combine.",
  },
};

export default { summary, discovery, relatedAnswers };
