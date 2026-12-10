import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-balance-a-magic-system.ts reuses this summary.
 */
const discovery = {
  id: "answer-balance-magic-system",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how do you balance a magic system",
  intentAliases: [
    "how to balance magic in a fantasy novel",
    "how to balance spells in a tabletop rpg",
    "magic system too powerful how to fix it",
    "overpowered magic system balance guide",
    "narrative vs game balance for magic systems",
  ],
  userJob: "understand",
  uniqueValue:
    "Separates narrative balance, where magic must preserve tension and consequence, from game balance, where magic must preserve meaningful choices, niches and spotlight. Covers opportunity cost, counterplay and escalation with the same ability worked for a novel and for a tabletop game.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-handle-divination-magic-without-solving-every-mystery",
    "answer-balanced-party-roles",
    "answer-specialist-character-spotlight",
    "answer-find-loopholes-in-a-magic-system",
    "answer-magic-system-limitations",
    "answer-interesting-costs-of-using-magic",
    "topic-magic-systems",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-types-of-magic-systems",
      reason:
        "The types answer classifies a magic system along five axes; this answer tests whether a drafted system preserves tension, choices and spotlight, and says which limit to adjust.",
    },
    {
      with: "answer-create-magic-system",
      reason:
        "The creation answer designs a system's source, costs and hard limits from scratch; this answer assumes a draft system exists and tests whether it preserves tension in fiction or choices and spotlight at the table.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer sets how many people can learn, practise and provide magic; this answer tests what each use costs, what it replaces, how others answer it and how it escalates once those prevalence choices are set.",
    },
    {
      with: "answer-handle-divination-magic-without-solving-every-mystery",
      reason:
        "The divination answer handles one information-gathering problem in play; this answer gives the wider balance checks that apply to any school, including information, travel, healing and combat magic.",
    },
    {
      with: "answer-find-loopholes-in-a-magic-system",
      reason:
        "The loopholes answer attacks a rule's wording for exploits during design; this answer judges whether a working rule preserves tension, choice and spotlight, and links there for the full stacking, repetition and scale stress test.",
    },
    {
      with: "answer-magic-system-limitations",
      reason:
        "The limitations answer catalogues the kinds of boundary a magic system can have; this answer decides which lever to change when an ability fails a balance check.",
    },
    {
      with: "answer-interesting-costs-of-using-magic",
      reason:
        "The costs answer taxonomises who pays for magic and when; this answer tests whether a given cost actually competes with another option at the moment of choice.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-do-characters-learn-and-improve-their-magic",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "does-an-rpg-party-need-balanced-roles",
  "how-do-i-give-specialist-characters-spotlight",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-do-you-find-loopholes-in-a-magic-system",
  "how-do-you-design-limitations-for-a-magic-system",
  "what-are-interesting-costs-of-using-magic",
  "how-do-you-make-a-magic-system-internally-consistent",
];

const summary: AnswerSummary = {
  slug: "how-do-you-balance-a-magic-system",
  question: "How do you balance a magic system?",
  kind: "framework",
  shortAnswer:
    "Balance a magic system against the problem it is meant to preserve, not against equal power. In fiction, balanced magic leaves problems that effort, knowledge or sacrifice still have to solve. At the table, balanced magic leaves every character a job, every strong option a cost or a window for counterplay, and no single spell the obvious answer to unrelated problems. Test niches, opportunity costs, spotlight, counterplay and escalation, then adjust the limit that failed rather than adding a blanket penalty.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Balance magic for a novel or TTRPG by testing niches, opportunity costs, spotlight, counterplay and escalation, with the same ability worked both ways.",
  },
};

export default { summary, discovery, relatedAnswers };
