import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies.ts reuses this summary.
 */
const discovery = {
  id: "answer-balance-one-powerful-vs-many-weaker",
  parentCluster: "encounter-balance",
  clusters: ["encounter-balance", "adventure-design"],
  primaryIntent:
    "how to balance one powerful enemy against many weaker enemies in a tabletop rpg",
  intentAliases: [
    "action economy rpg encounter balance",
    "solo boss vs party",
    "one strong monster vs many weak monsters",
    "how many enemies for a small dnd party",
    "balancing hordes in dnd",
    "one powerful enemy against many weaker enemies",
    "how to balance a solo enemy against a party",
  ],
  uniqueValue:
    "Compares one powerful enemy, an elite with support, and a group of weaker enemies by effective actions per round, concentrated damage, control, morale and survivability. Works the comparison for three level 6 D&D characters and separates system-neutral reasoning from the 2014 and 2024 D&D budget methods.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-encounter-balance",
    "answer-how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
    "answer-combine-enemies-into-squad",
    "answer-faster-exciting-combat",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-encounter-balance",
      reason:
        "Encounter balance covers broad difficulty, fairness, signalling danger and avoiding a total party kill; this page covers the narrower choice between one powerful enemy, an elite with support, and many weaker enemies, using effective action economy as the comparison.",
    },
    {
      with: "answer-how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
      reason:
        "The boss fight answer covers dramatic payoff, campaign connections and phase changes; this page covers whether a single powerful enemy gets enough effective actions to function against a party at all.",
    },
    {
      with: "answer-combine-enemies-into-squad",
      reason:
        "The squad answer covers mechanically combining several similar enemies into one tracked unit; this page covers choosing between enemy compositions and only points to squads as one way to reduce bookkeeping for a large group.",
    },
    {
      with: "answer-how-do-you-make-a-single-enemy-boss-fight-interesting",
      reason:
        "This page compares enemy compositions by effective actions and difficulty; the single-enemy answer assumes one boss and covers how to make its rounds interactive through telegraphs, positioning, phases and secondary objectives.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
  "how-do-you-make-a-single-enemy-boss-fight-interesting",
  "how-do-i-save-my-party-from-an-overpowered-encounter",
];

const summary: AnswerSummary = {
  slug: "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
  question:
    "How do I balance one powerful enemy against many weaker enemies in a tabletop RPG?",
  kind: "comparison",
  shortAnswer:
    "Compare effective actions per round, not Challenge Rating (CR) or level alone. A single powerful enemy concentrates its threat in one body, so the party can focus damage and disabling effects on it. Weaker enemies spread the same threat across more turns and positions. Start from your system's own encounter-building rules for the edition you run, then compare what each side can actually do from its starting positions, likely damage against the targets it can reach, and how its output changes as bodies fall or effects land.",
  category: "adventure-design",
  publishedAt: "2026-10-30",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Compare effective actions, not just CR: solo enemies, elite plus support and hordes for a small party, with a worked example for three level 6 characters.",
  },
};

export default { summary, discovery, relatedAnswers };
