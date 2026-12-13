import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../can-multiple-gods-share-a-domain.ts reuses this summary.
 */
const discovery = {
  id: "answer-overlapping-divine-domains",
  parentCluster: "gods-and-faith",
  clusters: ["religion", "gods-and-faith", "fantasy-worldbuilding"],
  primaryIntent: "can multiple gods share the same domain",
  intentAliases: [
    "can two gods have the same domain",
    "can gods and demons share a domain",
    "overlapping divine portfolios in fantasy worldbuilding",
  ],
  uniqueValue:
    "Explains five system-neutral models for overlapping divine claims, then shows how a pestilence god and worm demon create practical choices for a campaign.",
  relatedIntents: ["answer-pantheon", "answer-fictional-religion"],
  acknowledgedOverlap: [
    {
      with: "answer-fictional-religion",
      reason:
        "The fictional-religion answer covers the rites and institutions of a faith; this page focuses on how supernatural claims can overlap and what those claims cause in play.",
    },
    {
      with: "answer-pantheon",
      reason:
        "Pantheon design uses overlapping claims to create relationships between gods; this page helps a worldbuilder choose how shared domains work and what their consequences look like in play.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-pantheon",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-create-a-fantasy-faction",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
];

const summary: AnswerSummary = {
  slug: "can-multiple-gods-share-a-domain",
  question: "Can multiple gods or supernatural beings share the same domain?",
  kind: "framework",
  shortAnswer:
    "Yes. A world can give several gods or other supernatural beings influence over the same concept, with each expressing a different aspect, claiming it in a different culture, or competing for the same power. Decide what their overlap means to worshippers and play, rather than treating every domain as exclusive by default.",
  category: "worldbuilding",
  publishedAt: "2026-10-03",
  labels: ["fantasy", "religion"],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Choose how gods and other powers share a portfolio, compete for influence, or serve different cultures, with a pestilence god and worm demon example.",
  },
};

export default { summary, discovery, relatedAnswers };
