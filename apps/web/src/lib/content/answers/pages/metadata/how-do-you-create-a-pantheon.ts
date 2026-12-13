import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-a-pantheon.ts reuses this summary.
 */
const discovery = {
  id: "answer-pantheon",
  parentCluster: "gods-and-faith",
  primaryIntent: "how do you create a pantheon",
  intentAliases: ["how to design rpg gods", "fantasy pantheon design"],
  uniqueValue:
    "Builds entanglements between gods before domains, with five structural moves and a three-god example that yields a legal system.",
  relatedIntents: [
    "generator-pantheon-generator",
    "answer-fictional-religion",
    "answer-gods-vs-demon-lords",
    "answer-overlapping-divine-domains",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-fictional-religion",
      reason:
        "Pantheon covers the roster of gods and how they are entangled; religion covers the institution, its rites and its funding. Both pages state the split explicitly and a setting can need either alone.",
    },
    {
      with: "answer-gods-vs-demon-lords",
      reason:
        "Pantheon covers the relationships among gods and their portfolios; the gods and demon lords answer compares divine office and other supernatural natures across a wider cosmology.",
    },
    {
      with: "answer-overlapping-divine-domains",
      reason:
        "Pantheon design covers the relationships between gods, while the overlapping-domains answer focuses on the cosmological models and table consequences of shared claims.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world",
  "can-multiple-gods-share-a-domain",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-does-magic-affect-politics-and-government",
  "how-should-magic-have-been-discovered-in-my-world",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-pantheon",
  question: "How do you create a pantheon?",
  kind: "how-to",
  shortAnswer:
    "Build the relationships between the gods first and their portfolios second. A pantheon is interesting because of how its members disagree: who was betrayed, who was replaced, whose worship displaced whose, and a list of deities with one domain each produces none of that. Start with three or four gods who are entangled, and let the rest of the roster grow out of the gaps that leaves.",
  category: "worldbuilding",
  publishedAt: "2026-08-30",
  labels: ["fantasy"],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Build the entanglements between gods before their domains. Five structural moves, a three-god worked example, and the question that decides how a pantheon plays.",
  },
};

export default { summary, discovery, relatedAnswers };
