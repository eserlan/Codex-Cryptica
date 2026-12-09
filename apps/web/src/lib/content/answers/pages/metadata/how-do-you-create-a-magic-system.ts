import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-a-magic-system.ts reuses this summary.
 */
const discovery = {
  id: "answer-create-magic-system",
  parentCluster: "worldbuilding",
  primaryIntent: "how to create a magic system",
  intentAliases: [
    "how to design a magic system",
    "worldbuilding magic system guide",
    "creating magic rules for ttrpg",
    "hard vs soft magic system design",
    "tabletop rpg magic system creation",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A step-by-step worldbuilding framework for designing gameable, thematic magic systems rooted in tangible costs, hard limits, and institutional consequences.",
  relatedIntents: [
    "answer-worldbuilding-from-scratch",
    "answer-npcs-memorable",
    "answer-magic-affects-politics-and-government",
    "tools-magic-system-evaluator",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-magic-discovery-origin",
      reason:
        "This answer designs a magic system's costs and limits and considers their consequences; the discovery answer traces how people learned magic and how that history shapes access and authority.",
    },
    {
      with: "answer-gods-vs-demon-lords",
      reason:
        "The magic-system answer defines magical rules, costs, and limits; the gods and demon lords answer applies those questions to supernatural patrons and their grants of power.",
    },
    {
      with: "answer-magic-affects-politics-and-government",
      reason:
        "This answer designs magical rules, costs and limits; the politics answer assumes those capabilities exist and traces who controls, regulates and counters them through government and public institutions.",
    },
    {
      with: "answer-magic-creates-social-classes-and-inequality",
      reason:
        "This answer designs the rules, costs and limits of magic itself; the social-classes answer assumes a system exists and traces how talent, training and access turn those rules into social stratification.",
    },
    {
      with: "tools-magic-system-evaluator",
      reason:
        "This Answer teaches the step-by-step design framework; the tool provides an interactive ten-dimension self-assessment workspace for testing an existing draft against Hard, Soft, or Hybrid intent.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-magic-system",
  question: "How do you create a magic system?",
  kind: "framework",
  shortAnswer:
    "A magic system gets interesting from its limitations, costs, and societal consequences, not from a list of spectacular spells. Define where the energy originates, what physical or psychological price it extracts from the caster, what problems it can't solve, and how mundane institutions like law, commerce, and warfare have adapted to its existence.",
  category: "worldbuilding",
  publishedAt: "2026-09-04",
  labels: ["fantasy"],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Learn how to design a cohesive magic system for tabletop RPGs and fiction. Focus on hard limits, tangible costs, and societal consequences to deepen worldbuilding.",
  },
};

export default { summary, discovery };
