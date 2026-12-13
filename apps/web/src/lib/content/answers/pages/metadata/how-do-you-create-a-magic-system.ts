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
    "tabletop rpg magic system creation",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A step-by-step worldbuilding framework for creating hard, soft, or hybrid magic systems matched to author or GM intent, covering origin, capabilities, optional boundaries or costs, and social consequences.",
  relatedIntents: [
    "answer-worldbuilding-from-scratch",
    "topic-magic-systems",
    "answer-magic-system-limitations",
    "answer-magic-affects-politics-and-government",
    "tools-magic-system-evaluator",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-magic-discovery-origin",
      reason:
        "This answer designs a magic system's intent, boundaries and consequences; the discovery answer traces how people learned magic and how that history shapes access and authority.",
    },
    {
      with: "answer-gods-vs-demon-lords",
      reason:
        "The magic-system answer defines a system's intent, origins, boundaries and optional costs; the gods and demon lords answer applies those questions to supernatural patrons and their grants of power.",
    },
    {
      with: "answer-magic-affects-politics-and-government",
      reason:
        "This answer designs a magic system's structure across hard, soft and hybrid styles; the politics answer assumes those capabilities exist and traces who controls, regulates and counters them through government and public institutions.",
    },
    {
      with: "answer-magic-creates-social-classes-and-inequality",
      reason:
        "This answer designs how a magic system works and what limits or conditions shape it; the social-classes answer assumes a system exists and traces how talent, training and access turn those rules into social stratification.",
    },
    {
      with: "tools-magic-system-evaluator",
      reason:
        "This Answer teaches the step-by-step design framework; the tool provides an interactive ten-dimension self-assessment workspace for testing an existing draft against Hard, Soft, or Hybrid intent.",
    },
    {
      with: "answer-hard-vs-soft-magic-systems",
      reason:
        "The creation answer builds a whole system from its purpose, source, capabilities and consequences; the hard versus soft answer compares how predictable magic should be and what that choice does to scenes and conflict.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-design-limitations-for-a-magic-system",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-does-magic-affect-politics-and-government",
  "how-does-magic-create-social-classes-and-inequality",
  "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
  "what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
  "what-happens-when-magic-fails",
  "how-to-keep-character-death-meaningful-with-resurrection",
  "how-does-magic-change-warfare",
  "how-do-characters-learn-and-improve-their-magic",
  "how-do-you-balance-a-magic-system",
  "how-do-you-create-an-original-magic-system",
  "what-are-interesting-costs-of-using-magic",
  "how-do-you-find-loopholes-in-a-magic-system",
  "what-are-the-different-types-of-magic-systems",
  "how-do-you-make-a-magic-system-internally-consistent",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-magic-system",
  question: "How do you create a magic system?",
  kind: "framework",
  shortAnswer:
    "Create a magic system by first deciding what role magic plays in your story or campaign: hard rules players or characters use to solve problems predictably, soft magic that preserves mystery and atmosphere, or a hybrid where dependable everyday craft sits beside deeper unknowns. From that choice, define where magic originates, what it can accomplish, what boundaries, conditions or costs keep it from flattening your conflicts, and how communities and institutions respond to it. Strict prohibitions, defined friction and dangerous failure belong where rule-driven tension is the goal; softer systems rely on rarity, narrative conditions, moral weight and uncertainty instead.",
  category: "worldbuilding",
  publishedAt: "2026-09-04",
  labels: ["fantasy"],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Create a magic system for tabletop RPGs and fiction. Match hard, soft, or hybrid rules to your story goals, set origins and boundaries, and trace how the world adapts.",
  },
};

export default { summary, discovery, relatedAnswers };
