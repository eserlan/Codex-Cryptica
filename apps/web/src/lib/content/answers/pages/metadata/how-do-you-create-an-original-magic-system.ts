import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-an-original-magic-system.ts reuses this summary.
 */
const discovery = {
  id: "answer-create-original-magic-system",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding", "magic-systems"],
  primaryIntent: "how do you create an original magic system",
  intentAliases: [
    "how to make a magic system original",
    "how to make a unique magic system",
    "original magic system ideas for fantasy writing",
    "how to make magic feel distinctive in a ttrpg",
  ],
  userJob: "create",
  uniqueValue:
    "A five-part combination method (theme, source, action, constraint and consequence) for turning a familiar magical premise into a distinctive system through worked iterations, rather than inventing unprecedented spell effects.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-magic-discovery-origin",
    "answer-magic-system-limitations",
    "answer-interesting-costs-of-using-magic",
    "answer-find-loopholes-in-a-magic-system",
    "topic-magic-systems",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The general creation answer covers the basic structure of any magic system: source, cost, limits and societal effects. This answer assumes that structure and covers how to make the combination feel original by changing theme, action and constraint together and testing the result in a scene.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society answer traces the effects of an existing system on daily life and institutions. This answer works earlier, at the design stage, and uses one likely consequence as a test of whether a proposed system has a recognisable identity.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer decides how widely an existing system is distributed. This answer decides what the system is and how its parts combine before questions of rarity or access are settled.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-do-you-design-limitations-for-a-magic-system",
  "what-are-interesting-costs-of-using-magic",
  "how-do-you-find-loopholes-in-a-magic-system",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-does-magic-affect-politics-and-government",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-an-original-magic-system",
  question: "How do you create an original magic system?",
  kind: "framework",
  shortAnswer:
    "Build the system from one combination rather than one novel effect: name the theme the magic is about, where it comes from, what the caster physically does, what it cannot do or when it fails, and what changes for everyone else when it is used. Start from a familiar ability, change two of those parts at a time, and keep only the changes that produce a choice a reader or player can see. Originality is that recognisable combination and its consequences, not an effect nobody has described before.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Combine theme, source, action, constraint and consequence to turn a familiar premise into an original magic system, with worked iterations you can test in a scene.",
  },
};

export default { summary, discovery, relatedAnswers };
