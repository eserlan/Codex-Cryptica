import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-does-magic-create-social-classes-and-inequality.ts reuses this summary.
 */
const discovery = {
  id: "answer-magic-creates-social-classes-and-inequality",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how does magic create social classes and inequality",
  intentAliases: [
    "magic and social inequality fantasy worldbuilding",
    "how magic creates class divide in fantasy",
    "magical dynasties and guild inequality guide",
    "social mobility through magic in dnd worldbuilding",
  ],
  userJob: "understand",
  uniqueValue:
    "A framework that turns magical talent, training cost, rarity and countermeasures into concrete social dials, with five distinct class outcomes and a design checklist.",
  relatedIntents: [
    "answer-magic-affects-politics-and-government",
    "answer-create-magic-system",
    "answer-magic-discovery-origin",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-magic-affects-politics-and-government",
      reason:
        "The politics answer traces how magic reshapes courts, law, succession and state institutions; this answer traces how magic reshapes class, wealth, schooling and everyday status across households and regions.",
    },
    {
      with: "answer-create-magic-system",
      reason:
        "The magic-system answer designs the rules, costs and limits of magic itself; this answer assumes a system exists and shows how talent, training and access turn those rules into social stratification.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-does-magic-affect-politics-and-government",
  "how-do-you-create-a-magic-system",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-create-a-believable-fictional-religion",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-does-magic-affect-a-fantasy-economy",
  "how-do-characters-learn-and-improve-their-magic",
  "what-are-interesting-costs-of-using-magic",
  "how-do-you-design-limitations-for-a-magic-system",
];

const summary: AnswerSummary = {
  slug: "how-does-magic-create-social-classes-and-inequality",
  question: "How does magic create social classes and inequality?",
  kind: "framework",
  shortAnswer:
    "Magic creates inequality when access to talent, training or resources is uneven, not because every mage automatically rules. Whether a gifted child rises, a family entrenches a dynasty, a guild locks out outsiders, or a state keeps mages as licensed specialists depends on how rare magic is, how costly it is to learn, how organised its practitioners are, and whether non-magical people have reliable counters.",
  category: "worldbuilding",
  publishedAt: "2026-10-02",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Show how magical talent, training cost and licensing turn gifts into dynasties, guilds and everyday price gaps, without assuming mages must rule.",
  },
};

export default { summary, discovery, relatedAnswers };
