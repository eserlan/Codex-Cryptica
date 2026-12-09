import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-make-a-single-enemy-boss-fight-interesting.ts reuses this summary.
 */
const discovery = {
  parentCluster: "encounter-balance",
  clusters: ["encounter-balance", "adventure-design"],
  primaryIntent:
    "how to make a boss fight against a single enemy interesting in a tabletop rpg",
  intentAliases: [
    "how to make a boss fight against one enemy interesting",
    "how to make a solo boss fight interesting",
    "single enemy boss fight design",
    "one monster vs party boss fight",
    "solo boss encounter ideas rpg",
    "how to run a one vs party boss fight",
    "boss fight against a single monster",
  ],
  uniqueValue:
    "Designs a one-versus-party boss fight as a changing round-by-round tactical problem: limited telegraphed off-turn activity, positioning and breaking terrain, phases that change the party's question, scouting that pays off in targeting, and one secondary objective, limited to two or three interacting hooks. Includes a three-phase burrowing cliff predator worked example. System-neutral, with labelled optional D&D 5e legendary, lair and mythic action examples.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
    "answer-balance-one-powerful-vs-many-weaker",
    "generator-encounter",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
      reason:
        "The memorable boss fight answer covers campaign payoff, narrative significance and visible consequences; this page covers round-by-round tactical engagement against one enemy: off-turn activity, positioning, telegraphs, phases and player choices. The same fight can use both, but they answer different questions.",
    },
    {
      with: "answer-balance-one-powerful-vs-many-weaker",
      reason:
        "The balance answer compares enemy compositions by effective actions, damage and control, including whether a solo enemy functions against a party at all; this page assumes a single enemy and covers how to make its rounds interactive and varied rather than how to budget its difficulty.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
  "how-do-i-save-my-party-from-an-overpowered-encounter",
];

const summary: AnswerSummary = {
  slug: "how-do-you-make-a-single-enemy-boss-fight-interesting",
  question: "How do you make a single-enemy boss fight interesting?",
  kind: "how-to",
  shortAnswer:
    "Give the party a changing tactical problem to solve together. Keep the boss active between player turns with limited, clearly triggered reactions, make position and terrain change what a character can safely do, telegraph its dangerous attacks so players can answer them, and let phases, damaged body parts and one secondary objective change the choices on offer. Two or three hooks that interact will hold attention longer than a large stack of unrelated abilities on one stat block.",
  category: "adventure-design",
  publishedAt: "2026-11-03",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Make a one-versus-party boss fight a changing tactical problem: telegraphed attacks, off-turn reactions, breaking terrain, phases and one objective beyond damage.",
  },
};

export default { summary, discovery, relatedAnswers };
