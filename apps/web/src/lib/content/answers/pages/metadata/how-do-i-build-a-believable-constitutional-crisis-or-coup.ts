import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-build-a-believable-constitutional-crisis-or-coup.ts reuses this summary.
 */
const discovery = {
  id: "answer-constitutional-crisis-or-coup",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding", "faction-creation"],
  primaryIntent:
    "how to build a believable constitutional crisis or coup in a fictional government",
  intentAliases: [
    "how to write a coup in fantasy",
    "how to make a fictional coup believable",
    "how to write a constitutional crisis",
    "how to create political instability in a fictional country",
    "how to write a believable revolution",
    "how to design a government that can collapse",
    "worldbuilding coups and revolutions",
  ],
  uniqueValue:
    "A setting-facing framework for designing the institutional fault lines behind a political crisis: mapping legal authority, practical power and legitimacy, tracing institutional dependencies and fractures, then adding a trigger, a clock and costly responses.",
  userJob: "understand",
  relatedIntents: [
    "answer-run-political-intrigue",
    "answer-political-intrigue-system-selection",
    "answer-fantasy-faction",
    "answer-track-faction-turns-between-sessions",
    "example-karrow-council-vote",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-political-intrigue",
      reason:
        "That page is table-facing and covers running factions and scenes at the table; this one is setting-facing and covers designing the institutional fault lines that make a crisis believable in the first place.",
    },
    {
      with: "answer-make-alien-species-believable",
      reason:
        "That page designs the biology and culture of a species; this one designs the institutional fault lines of a government. They share the word believable but serve different worldbuilding jobs.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-political-intrigue-and-faction-play",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-does-magic-affect-politics-and-government",
];

const summary: AnswerSummary = {
  slug: "how-do-i-build-a-believable-constitutional-crisis-or-coup",
  question:
    "How do I build a believable constitutional crisis or coup in a fictional government?",
  kind: "framework",
  shortAnswer:
    "Map legal authority, practical power and legitimacy, then make them point at different actors. Practical power comes from resources such as force, money, administration, logistics and information, and depends on the institutions and people willing to use them. Add a trigger and deadline that expose the mismatch, make every response costly, and leave several outcomes open.",
  category: "worldbuilding",
  publishedAt: "2026-09-24",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Design a coup or constitutional crisis by mapping legal authority, practical power and legitimacy, tracing institutional loyalties, then adding a trigger and clock.",
  },
};

export default { summary, discovery, relatedAnswers };
