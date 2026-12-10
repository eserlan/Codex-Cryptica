import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-should-magic-have-been-discovered-in-my-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-magic-discovery-origin",
  parentCluster: "worldbuilding",
  primaryIntent: "how should magic have been discovered in my world",
  intentAliases: [
    "magic origin vs discovery worldbuilding",
    "how was magic discovered fantasy setting",
    "magic discovery history fantasy world",
    "divine gift vs natural magic discovery",
  ],
  userJob: "understand",
  uniqueValue:
    "A framework that separates the origin of magic from how people learned to use it, with eight discovery models and a checklist that traces each history into modern authority, law, and cultural difference.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-fictional-religion",
    "answer-pantheon",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "This answer explains how people discovered magic and how that history shapes access and authority; the magic-system answer designs the rules, costs, and limits of using it.",
    },
    {
      with: "answer-gods-vs-demon-lords",
      reason:
        "Magic discovery traces how people learned to use magic and who claims it; the gods and demon lords answer distinguishes the supernatural sources and patrons that may provide power.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world",
  "how-do-you-create-a-magic-system",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-create-a-pantheon",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-does-magic-create-social-classes-and-inequality",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-do-characters-learn-and-improve-their-magic",
  "how-do-you-create-an-original-magic-system",
  "what-are-interesting-costs-of-using-magic",
  "how-do-you-design-limitations-for-a-magic-system",
  "what-are-the-different-types-of-magic-systems",
];

const summary: AnswerSummary = {
  slug: "how-should-magic-have-been-discovered-in-my-world",
  question: "How should magic have been discovered in my world?",
  kind: "framework",
  shortAnswer:
    "Choose how your people first learned to use magic separately from where magic itself comes from, then decide who remembers, controls, or forbids that discovery today. The model you pick, whether slow natural enquiry, divine gift, inheritance from a fallen civilisation, planar catastrophe, outsider teaching, rediscovery of banned lore, multiple independent traditions, or an ancient force only recently made usable, shapes who claims authority, which institutions guard the knowledge, and what laws, customs, and beliefs shape play now.",
  category: "worldbuilding",
  publishedAt: "2026-10-02",
  labels: ["fantasy"],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Pick a magic discovery model for your setting and trace how it shapes who controls lore, faith, and law today, with eight origins and a table-ready checklist.",
  },
};

export default { summary, discovery, relatedAnswers };
