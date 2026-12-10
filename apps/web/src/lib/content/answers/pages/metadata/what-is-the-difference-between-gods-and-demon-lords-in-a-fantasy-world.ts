import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-gods-vs-demon-lords",
  parentCluster: "gods-and-faith",
  clusters: ["gods-and-faith", "cosmology", "worldbuilding"],
  primaryIntent:
    "what is the difference between gods and demon lords in a fantasy world",
  intentAliases: [
    "gods vs demon lords worldbuilding",
    "how are gods different from demon lords",
    "difference between a god and a demon lord in fantasy",
  ],
  uniqueValue:
    "A system-neutral framework separates supernatural beings by nature, power source, authority, mortal ties, magic, succession, and cosmic legitimacy, then demonstrates how overlapping portfolios create play.",
  userJob: "understand",
  relatedIntents: [
    "answer-pantheon",
    "answer-fictional-religion",
    "answer-create-magic-system",
    "answer-magic-discovery-origin",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-pantheon",
      reason:
        "The pantheon answer builds relationships among gods and their portfolios; this page compares what kinds of supernatural beings those titles describe, including powers outside a pantheon.",
    },
    {
      with: "answer-fictional-religion",
      reason:
        "The religion answer designs mortal practice and institutions; this page defines the metaphysical and cosmic distinctions behind beings those traditions may worship or bargain with.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-pantheon",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-create-a-magic-system",
  "how-should-magic-have-been-discovered-in-my-world",
];

const summary: AnswerSummary = {
  slug: "what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world",
  question:
    "What’s the difference between gods and demon lords in a fantasy world?",
  kind: "framework",
  shortAnswer:
    "A god and a demon lord need not differ in raw power. Decide what each being is, where its power comes from, and how it relates to cosmic law and mortal followers: a god might hold a recognised office over pestilence, while a demon lord of worms feeds on plague and commands a cult through bargains. Their portfolios can overlap without either title becoming meaningless.",
  category: "worldbuilding",
  publishedAt: "2026-10-03",
  labels: ["fantasy", "religion"],
  discovery: discovery,
  seo: {
    description:
      "Distinguish gods and demon lords by nature, power, authority, followers, magic, and succession, with a pestilence and worms example for your setting.",
  },
};

export default { summary, discovery, relatedAnswers };
