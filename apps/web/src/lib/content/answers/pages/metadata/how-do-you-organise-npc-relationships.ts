import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-organise-npc-relationships.ts reuses this summary.
 */
const discovery = {
  id: "answer-npc-relationships",
  parentCluster: "relationship-modelling",
  primaryIntent: "how do you organise npc relationships",
  intentAliases: ["track npc relationships rpg", "npc relationship map"],
  uniqueValue:
    "Argues for directed, named links over ally/enemy lists, says what each link must record, and gives a five-link worked scenario.",
  relatedIntents: ["solution-rpg-knowledge-graph"],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-organise-npc-relationships",
  question: "How do you organise NPC relationships?",
  kind: "how-to",
  shortAnswer:
    'Record relationships as directed, named links between two named people, stored once rather than restated on both pages. "Alder Cass owes a debt to Vess Marrow" is a fact with a direction and a reason; a list headed "Allies" on each character\'s page is not, and it will drift out of step the first time the relationship changes. Keep the direction, the reason, and whether the party knows about it.',
  category: "campaign-notes",
  publishedAt: "2026-08-30",
  labels: [],
  discovery: {
    ...{ clusters: [], userJob: "understand", acknowledgedOverlap: [] },
    ...discovery,
  },
  seo: {
    description:
      "Store NPC relationships as directed, named links with a reason and a visibility, not as ally lists on each page. What to record, a worked example, and when to stop.",
  },
};

export default { summary, discovery };
