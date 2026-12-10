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

const relatedAnswers: string[] = [
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-you-improvise-npcs-on-the-spot",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-many-npcs-does-an-rpg-town-need",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-you-use-player-backstories-in-an-rpg-campaign-world",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "how-do-i-organise-a-dnd-campaign",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
];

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

export default { summary, discovery, relatedAnswers };
