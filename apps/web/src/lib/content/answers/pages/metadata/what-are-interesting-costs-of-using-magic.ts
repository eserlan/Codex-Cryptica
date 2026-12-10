import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-are-interesting-costs-of-using-magic.ts reuses this summary.
 */
const discovery = {
  id: "answer-interesting-costs-of-using-magic",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "what are interesting costs of using magic",
  intentAliases: [
    "interesting magic costs for fantasy worldbuilding",
    "costs of casting spells beyond mana or spell slots",
    "who pays the cost of magic and when",
    "magic costs without a resource pool",
  ],
  userJob: "understand",
  uniqueValue:
    "A taxonomy of magic costs by timing and bearer: immediate, deferred, externalised, opportunity, social and uncertain costs, with incentives, recovery and a worked example for systems with no explicit resource cost.",
  relatedIntents: [
    "topic-magic-systems",
    "answer-magic-system-limitations",
    "answer-find-loopholes-in-a-magic-system",
    "answer-create-magic-system",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-magic-creates-social-classes-and-inequality",
    "answer-magic-affects-politics-and-government",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-magic-system-limitations",
      reason:
        "The limitations answer decides what magic cannot do or under what conditions it works; this answer distinguishes those boundaries from what a successful working costs, who pays and when.",
    },
    {
      with: "answer-find-loopholes-in-a-magic-system",
      reason:
        "The loopholes answer stress-tests draft rules for cheap substitution and delegation; this answer checks whether a cost's cheapest response produces the intended behaviour.",
    },
    {
      with: "answer-create-magic-system",
      reason:
        "The creation answer designs a whole magic system and lists what casting can consume; this answer takes one effect and asks when its cost falls due, who pays it, whether it can be recovered or passed on, and what behaviour that creates.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society hub traces what magic does to schooling, work, faith, law and government; this answer stays at the scale of a single casting decision and the incentives and debts that follow from it.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer decides how many people can learn, practise and encounter magic; this answer decides what a single casting costs, who pays it and how that payment shapes whether people cast at all.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-design-limitations-for-a-magic-system",
  "how-do-you-find-loopholes-in-a-magic-system",
  "how-do-you-create-a-magic-system",
  "how-do-you-balance-a-magic-system",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-create-social-classes-and-inequality",
  "how-does-magic-affect-politics-and-government",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-do-you-create-an-original-magic-system",
];

const summary: AnswerSummary = {
  slug: "what-are-interesting-costs-of-using-magic",
  question: "What are interesting costs of using magic?",
  kind: "framework",
  shortAnswer:
    "An interesting cost changes the decision to cast, not only the price of casting. Sort costs by when they fall due and who pays them: immediate costs spent at the moment of casting, deferred costs that arrive later, externalised costs passed to other people or places, opportunity costs that close off a better use, social costs paid in standing or obligation, and uncertain costs whose size or timing nobody can predict. A cost earns its place when players can see it coming, choose whether to accept it, and feel a clear route to recovery, repayment or refusal.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Sort magic costs by timing and bearer, from immediate to uncertain, and design recovery, incentives and who pays, even with no mana pool.",
  },
};

export default { summary, discovery, relatedAnswers };
