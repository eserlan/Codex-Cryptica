import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes.ts reuses this summary.
 */
const discovery = {
  id: "answer-cultures-without-stereotypes",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how to make cultures feel distinct without stereotypes",
  intentAliases: [
    "how to make cultures distinct without relying on stereotypes",
    "creating distinct fantasy cultures without monoculture",
    "culture creation framework principle behaviour tension",
  ],
  uniqueValue:
    "A principle to behaviour to tension to visible consequence framework for building coherent, internally varied cultures with playable institutions and adventure-relevant trade-offs.",
  userJob: "create",
  relatedIntents: [
    "answer-civilisation-strengths-weaknesses",
    "answer-fictional-religion",
    "answer-pantheon",
    "answer-fictional-language",
    "answer-make-alien-species-believable",
    "answer-believable-fantasy-economy",
    "answer-fantasy-faction",
    "answer-living-fantasy-city",
    "answer-trade-routes-shape-cities-kingdoms",
    "generator-settlement",
    "generator-faction",
    "generator-holiday",
    "generator-npc",
    "for-fantasy-worldbuilding",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-civilisation-strengths-weaknesses",
      reason:
        "The civilisation answer treats large-scale institutional capability (cause, capability, vulnerability, visible consequence across military, logistics, economy, infrastructure, diplomacy, administration, knowledge, cohesion). This answer treats cultural expectations (principle, behaviour, tension, visible consequence across values, etiquette, kinship, ritual, and daily life). The frameworks are paired but distinct.",
    },
    {
      with: "answer-make-alien-species-believable",
      reason:
        "The alien species answer links biology, environment, and institutions for a single species as a coherent whole. This answer assumes ordinary human cultural variation within and between groups and focuses on values, institutions, and internal disagreement without species-wide traits.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-create-a-pantheon",
  "how-do-you-create-a-fictional-language-for-an-rpg",
  "how-do-you-make-an-alien-species-feel-believable",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "can-multiple-gods-share-a-domain",
  "where-do-worldbuilding-ideas-come-from",
  "how-do-i-build-a-believable-post-scarcity-civilisation",
];

const summary: AnswerSummary = {
  slug: "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  question:
    "How do I make different cultures feel distinct without relying on stereotypes?",
  kind: "framework",
  shortAnswer:
    "Make cultures distinct by tracing a few principles, norms, or expectations into behaviour and visible consequences. Ask what happens when a norm meets another duty or pressure, where that creates useful friction, and what players can notice. A culture that treats hospitality as sacred does not simply wear different clothes; it may maintain guest rituals and host obligations that change how the party is received and protected. These patterns need an intelligible history and meaning, not an objectively efficient purpose, and they vary between people and settings rather than becoming species-wide personality traits.",
  category: "worldbuilding",
  publishedAt: "2026-09-30",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Build distinct cultures from principles to behaviours to tensions to visible consequences, with internal variation and adventure-ready customs.",
  },
};

export default { summary, discovery, relatedAnswers };
