import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-characters-learn-and-improve-their-magic.ts reuses this summary.
 */
const discovery = {
  id: "answer-how-do-characters-learn-and-improve-their-magic",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding", "magic-systems"],
  primaryIntent: "how do characters learn and improve their magic",
  intentAliases: [
    "how does magical training and progression work",
    "magic learning progression model for writers and gms",
    "how do mages get better without endless power escalation",
    "magical apprenticeship mastery and bottlenecks worldbuilding",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A progression model that separates access, instruction, practice and mastery, names the bottlenecks that stall improvement, and shows growth as wider repertoire and reliability rather than endless increases in scale.",
  relatedIntents: [
    "topic-magic-systems",
    "answer-create-magic-system",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-magic-creates-social-classes-and-inequality",
    "answer-magic-discovery-origin",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The magic-system answer designs the rules, costs and limits of magic itself; this answer assumes those rules exist and shows how an individual moves from first access to mastery within them.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer sets how many people can learn and practise in a population; this answer follows one learner through training, bottlenecks and specialisation.",
    },
    {
      with: "answer-magic-creates-social-classes-and-inequality",
      reason:
        "The social-classes answer traces how uneven access hardens into status across households; this answer shows the training steps and institutional controls that produce that unevenness for a single character.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-create-social-classes-and-inequality",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-does-magic-affect-politics-and-government",
  "how-does-magic-change-society-in-a-fantasy-world",
];

const summary: AnswerSummary = {
  slug: "how-do-characters-learn-and-improve-their-magic",
  question: "How do characters learn and improve their magic?",
  kind: "framework",
  shortAnswer:
    "Characters improve by moving through separate gates: gaining access to magic, finding instruction, practising under supervision, and then earning independent competence and mastery. Progress stalls at bottlenecks such as scarce teachers, cost, risk, legal permission and the limits of the body or material. In games whose rules set advancement by level or XP, keep those benefits on schedule; use the model to explain gains in fiction and guide freeform or homebrew magic.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Design magical training and progression: access, instruction, practice, mastery and bottlenecks, with a worked learner and a copyable checklist.",
  },
};

export default { summary, discovery, relatedAnswers };
