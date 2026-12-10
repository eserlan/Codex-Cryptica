import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses.ts reuses this summary.
 */
const discovery = {
  id: "answer-civilisation-strengths-weaknesses",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how to give civilisations distinct strengths and weaknesses",
  intentAliases: [
    "how to make civilisations feel different without stereotypes",
    "civilisation strengths and weaknesses worldbuilding",
    "how to design nations with trade-offs for rpg",
  ],
  uniqueValue:
    "A causal framework (cause, capability, vulnerability, visible consequence) that derives organisational capabilities from geography, institutions, and history with scoped dependencies and plausible failure modes, plus an optional eight-stat generation method and settlement-scale examples.",
  userJob: "create",
  relatedIntents: [
    "answer-believable-fantasy-economy",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-scarcity-shortages-prices-conflict",
    "answer-economic-pressures-adventure-hooks",
    "answer-fantasy-faction",
    "answer-living-fantasy-city",
    "answer-settlement-production-imports-exports",
    "generator-kingdom",
    "generator-nation",
    "generator-settlement",
    "generator-faction",
    "for-fantasy-worldbuilding",
    "for-economy-trade",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-post-scarcity-civilisation",
      reason:
        "This answer profiles what polities can do through causes, capabilities, and dependencies across several domains; the post-scarcity answer traces the institutional and social effects of one specific capability: universal material provision.",
    },
    {
      with: "answer-believable-fantasy-economy",
      reason:
        "The economy answer builds a six-link model for regional production, exchange, control, and pressure; this answer builds a four-link model for capabilities and dependencies across military, logistics, economy, infrastructure, diplomacy, administration, knowledge, and social coordination.",
    },
    {
      with: "answer-trade-routes-shape-cities-kingdoms",
      reason:
        "The trade-routes answer focuses on where goods must pass, who collects there, and how rival paths reshape settlements; this answer treats trade as one of several civilisation capabilities, each paired with a dependency and a failure mode.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-i-build-a-believable-constitutional-crisis-or-coup",
  "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-do-i-build-a-believable-post-scarcity-civilisation",
];

const summary: AnswerSummary = {
  slug: "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  question:
    "How do I give different civilisations distinct strengths and weaknesses?",
  kind: "framework",
  shortAnswer:
    "Give each polity, region, institution, or network distinct capabilities by tracing why they developed, what they depend on, and what the players can see when conditions change. A maritime trading confederation may coordinate convoys and negotiate port access because its merchant houses need open sea lanes; a blockade or storm season strains those arrangements. Give each capability a scope, conditions, and dependencies so plausible failure modes emerge without requiring every strength to have an equal weakness. Describe what institutions and networks can do, not what ‘the people’ are inherently like.",
  category: "worldbuilding",
  publishedAt: "2026-09-30",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Describe polity and institutional capabilities through their causes, scope, dependencies, current conditions, and visible consequences.",
  },
};

export default { summary, discovery, relatedAnswers };
