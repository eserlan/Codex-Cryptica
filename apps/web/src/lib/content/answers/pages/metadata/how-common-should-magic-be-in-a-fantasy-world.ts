import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-common-should-magic-be-in-a-fantasy-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-how-common-should-magic-be-in-a-fantasy-world",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how common should magic be in a fantasy world",
  intentAliases: [
    "how rare should magic be in fantasy worldbuilding",
    "low magic vs high magic prevalence guide",
    "who can use magic in a fantasy setting",
    "urban vs rural magic access in worldbuilding",
    "magical prevalence framework for ttrpgs",
  ],
  userJob: "understand",
  uniqueValue:
    "A capability-first prevalence framework that follows aptitude through training, legal access, competence, service capacity and everyday exposure, with five practical questions and spatial-distribution guidance.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-magic-creates-social-classes-and-inequality",
    "answer-magic-affects-politics-and-government",
    "answer-magic-discovery-origin",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The magic-system answer designs magical rules, costs and limits; this answer assumes a system exists and guides how widely its use is distributed across population, training and daily life.",
    },
    {
      with: "answer-magic-creates-social-classes-and-inequality",
      reason:
        "The social-classes answer traces how aptitude, schooling and licensing produce stratification among households; this answer follows prevalence from potential ability through training, practice and everyday exposure.",
    },
    {
      with: "answer-magic-affects-politics-and-government",
      reason:
        "The politics answer follows magic through courts, law and state offices; this answer sets everyday prevalence and service availability, which then determines what political institutions must regulate or counter.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-does-magic-create-social-classes-and-inequality",
  "how-does-magic-affect-politics-and-government",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-you-create-a-fantasy-faction",
  "how-does-magic-change-society-in-a-fantasy-world",
  "what-happens-when-magic-fails",
  "how-much-loot-and-how-many-magic-items-should-i-give-my-players",
  "how-does-magic-affect-a-fantasy-economy",
  "how-does-magic-change-warfare",
  "how-do-characters-learn-and-improve-their-magic",
  "how-do-you-balance-a-magic-system",
  "how-do-you-create-an-original-magic-system",
  "what-are-interesting-costs-of-using-magic",
  "how-do-you-design-limitations-for-a-magic-system",
  "how-do-you-find-loopholes-in-a-magic-system",
  "what-are-the-different-types-of-magic-systems",
  "how-do-you-make-a-magic-system-internally-consistent",
];

const summary: AnswerSummary = {
  slug: "how-common-should-magic-be-in-a-fantasy-world",
  question: "How common should magic be in a fantasy world?",
  kind: "framework",
  shortAnswer:
    "Decide what an ordinary person should expect from magic, then work backwards through aptitude, practical training access, legal permission, competence, service capacity and everyday exposure. Set those dials for the kinds of magic that matter to play; cost, risk, visibility and place shape the result.",
  category: "worldbuilding",
  publishedAt: "2026-10-02",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Choose how aptitude, training, permission and service capacity shape everyday magic, with capability-specific prevalence and spatial distribution examples.",
  },
};

export default { summary, discovery, relatedAnswers };
