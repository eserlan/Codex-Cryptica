import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-combine-enemies-into-squad",
  parentCluster: "encounter-design",
  clusters: ["encounter-design", "running-the-game"],
  primaryIntent:
    "how to combine multiple enemies into one squad in a tabletop rpg",
  intentAliases: [
    "group enemies into one token rpg",
    "run squads of enemies tabletop rpg",
    "five orcs as one monster squad rules",
    "troop or mob rules for multiple enemies",
    "single token for multiple creatures rpg",
    "combine goblins into a squad encounter",
    "how to run a squad of guards as one unit",
  ],
  uniqueValue:
    "A reusable encounter-scale recipe for consolidating ordinary foes into one tracked unit, with thresholds, one coherent activation, area and single-target rulings, morale and player-facing targeting, plus a two-round orc example that shows attrition.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-large-battle-pcs-in-army",
    "answer-encounter-balance",
    "answer-faster-exciting-combat",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-large-battle-pcs-in-army",
      reason:
        "That page handles army-scale battles as a changing environment around player-scale scenes; this page handles encounter-scale consolidation of ordinary foes into one tracked unit within a single combat.",
    },
    {
      with: "answer-encounter-balance",
      reason:
        "Encounter balance teaches how to size difficulty and avoid a total party kill; this page teaches how to reduce bookkeeping for many similar foes whilst keeping their collective threat and morale credible.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "which-tabletop-rpgs-have-squad-and-mass-battle-rules",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  "what-rpg-should-i-use-for-tactical-combat",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
  "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
];

const summary: AnswerSummary = {
  slug: "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  question:
    "How do I combine multiple enemies into one squad in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "To combine similar enemies into one squad, decide what to abstract and what to keep visible: its footprint, a casualty track, one activation whose attack reflects its remaining strength, and clear rules for targeting, area effects and morale. Show members falling and the squad changing as it takes losses, rather than turning it into a single giant creature with extra hit points.",
  category: "running-the-game",
  publishedAt: "2026-10-12",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Combine multiple enemies into one squad with a shared track, one activation that weakens with losses, clear area and single-target rulings, and morale that breaks.",
  },
};

export default { summary, discovery, relatedAnswers };
