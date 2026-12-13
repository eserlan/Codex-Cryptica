import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-save-my-party-from-an-overpowered-encounter.ts reuses this summary.
 */
const discovery = {
  id: "answer-save-party-overpowered-encounter",
  parentCluster: "encounter-balance",
  clusters: ["encounter-balance", "running-the-game"],
  primaryIntent:
    "how to save a party from an overpowered encounter already in progress",
  intentAliases: [
    "encounter too hard mid combat",
    "bbeg too strong for party",
    "how to avoid tpk during combat",
    "accidentally overpowered boss dnd",
    "how to save party from tpk",
    "my encounter is too hard what do i do",
    "overpowered encounter mid fight rescue",
  ],
  uniqueValue:
    "Covers the in-progress emergency only: one-minute triage separating frightening damage from an unwinnable fight, transparent rules correction, motivated enemy goals, telegraphed openings and retreats, consequential defeat, and when to pause for an honest out-of-character fix. Works the haunted manor case through victory, escape and defeat branches without assuming unpublished monster statistics.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-encounter-balance",
    "answer-balance-one-powerful-vs-many-weaker",
    "answer-how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-encounter-balance",
      reason:
        "Encounter balance covers building a fair fight before play, signalling danger and designing adjustable pressure in advance; this page covers triage and intervention once a fight already running proves too lethal.",
    },
    {
      with: "answer-balance-one-powerful-vs-many-weaker",
      reason:
        "Composition balance compares one powerful enemy with many weaker enemies before initiative, using effective actions per round; this page assumes the composition is already on the table and covers what to change mid-fight.",
    },
    {
      with: "answer-how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
      reason:
        "The boss fight answer covers campaign payoff, preparation and aftermath for a planned climax; this page covers crisis management when any encounter, boss or otherwise, turns out too lethal during play.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "how-do-you-make-a-single-enemy-boss-fight-interesting",
];

const summary: AnswerSummary = {
  slug: "how-do-i-save-my-party-from-an-overpowered-encounter",
  question: "How do I save my party from an overpowered encounter?",
  kind: "how-to",
  shortAnswer:
    "Pause long enough to judge whether the fight is actually unwinnable, comparing what the enemies will do next with the progress the party can still make towards winning, escaping or ending the fight. Correct any rules mistake openly, and let the enemies act on goals they already have: guarding a place, finishing a ritual, taking a captive or protecting their own escape. Telegraph an opening, a negotiation or a retreat route the players can choose to use, and if the party still loses, give that defeat a consequence the campaign can continue from, such as capture, a lost relic or an unwanted bargain. If the numbers themselves are broken, say so briefly out of character and agree the fix with the table.",
  category: "running-the-game",
  publishedAt: "2026-11-05",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Fight already too hard? Triage first, fix real mistakes openly, use enemy goals, openings and retreats, and let defeat cost something. A manor example with three endings.",
  },
};

export default { summary, discovery, relatedAnswers };
