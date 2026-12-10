import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-find-loopholes-in-a-magic-system.ts reuses this summary.
 */
const discovery = {
  id: "answer-find-loopholes-in-a-magic-system",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how do you find loopholes in a magic system",
  intentAliases: [
    "how to spot exploits in a magic system",
    "how to stress test magic rules for loopholes",
    "magic system loopholes and plot breaking exploits",
    "how to close magic system loopholes without banning spells",
    "adversarial testing for fantasy magic rules",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "An adversarial stress test for draft magic rules that tries stacking, repetition, scale, resource substitution, delegation and unintended consequences, then separates clever use from plot-breaking exploits and repairs the rule while keeping its premise.",
  relatedIntents: [
    "answer-interesting-costs-of-using-magic",
    "answer-create-magic-system",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-magic-affects-politics-and-government",
    "answer-handle-divination-magic-without-solving-every-mystery",
    "topic-magic-systems",
    "answer-magic-system-limitations",
    "resource-magic-system-evaluation-worksheet",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-interesting-costs-of-using-magic",
      reason:
        "The costs answer checks whether the cheapest response to a price trains the intended behaviour; this answer tests whether substitution or delegation makes a draft rule cheap, repeatable and premise-breaking.",
    },
    {
      with: "answer-create-magic-system",
      reason:
        "The creation answer designs a system's source, costs and hard limits; this answer assumes a draft rule exists and attacks its wording to find unstated permissions before the system is finished.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society hub traces what a working capability does to schooling, work, law and government; this answer tests a single rule for repeatable exploits and repairs its wording before those wider consequences are settled.",
    },
    {
      with: "answer-handle-divination-magic-without-solving-every-mystery",
      reason:
        "The divination answer adjudicates information effects already in play at the table; this answer stress-tests any draft rule during design, including non-information effects, and decides whether a use should be kept or repaired.",
    },
    {
      with: "answer-magic-system-limitations",
      reason:
        "The limitations answer gives a framework for choosing boundaries; this answer stress-tests a draft rule to find which unstated permission needs one of those boundaries.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-design-limitations-for-a-magic-system",
  "what-are-interesting-costs-of-using-magic",
  "how-do-you-create-a-magic-system",
  "how-do-you-balance-a-magic-system",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-affect-politics-and-government",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-do-you-create-an-original-magic-system",
  "how-do-you-make-a-magic-system-internally-consistent",
];

const summary: AnswerSummary = {
  slug: "how-do-you-find-loopholes-in-a-magic-system",
  question: "How do you find loopholes in a magic system?",
  kind: "framework",
  shortAnswer:
    "Find loopholes by reading each magical rule as a literal contract and trying to break it six ways: stack the effect, repeat it, scale it up, substitute a cheaper input, delegate it to other people or objects, and follow the consequences one step past the intended use. Keep a use that pays the stated cost and stays inside the premise. Repair a use that is cheap, repeatable and able to replace the ordinary answer to a recurring problem, and repair it by tightening one limit rather than banning the effect.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Stress-test a magic rule for stacking, repetition, scale and substitution, tell clever use from a plot-breaking exploit, and repair it without banning it.",
  },
};

export default { summary, discovery, relatedAnswers };
