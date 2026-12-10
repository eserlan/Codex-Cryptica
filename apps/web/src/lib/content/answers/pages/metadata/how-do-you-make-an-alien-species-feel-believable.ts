import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-make-an-alien-species-feel-believable.ts reuses this summary.
 */
const discovery = {
  id: "answer-make-alien-species-believable",
  parentCluster: "worldbuilding",
  primaryIntent: "how to make an alien species feel believable",
  intentAliases: [
    "how to design believable aliens",
    "alien species worldbuilding",
    "how to create an alien species for an rpg",
  ],
  uniqueValue:
    "A coherence-first alien design framework that derives body plan, sensory apparatus, basic needs, social structures, and internal diversity directly from evolutionary pressures.",
  relatedIntents: [
    "generator-alien-race",
    "generator-world",
    "for-space-opera",
    "answer-worldbuilding-from-scratch",
    "answer-fictional-language",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-constitutional-crisis-or-coup",
      reason:
        "This page designs the biology and culture of a species; the constitutional crisis page designs the institutional fault lines of a government. They share the word believable but serve different worldbuilding jobs.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-fictional-language-for-an-rpg",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-to-create-a-sci-fi-star-system-for-an-rpg",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-i-build-a-believable-post-scarcity-civilisation",
  "how-do-i-run-a-sci-fi-horror-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-make-an-alien-species-feel-believable",
  question: "How do you make an alien species feel believable?",
  kind: "framework",
  shortAnswer:
    "Make an alien species feel believable by linking its biology, environment, and social institutions into a single chain of cause and effect instead of relying on a single psychological gimmick. Start with the evolutionary pressures of their homeworld, derive physical constraints and sensory organs from those pressures, establish what resources their biology makes scarce, and build institutions around those needs. Give them competing factions and internal disagreements so the species never behaves as a monolithic monoculture at the table.",
  category: "worldbuilding",
  publishedAt: "2026-09-07",
  labels: ["sci-fi"],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Design believable alien species for sci-fi RPGs by linking planetary pressures, biology, sensory organs, material needs, and internal cultural diversity.",
  },
};

export default { summary, discovery, relatedAnswers };
