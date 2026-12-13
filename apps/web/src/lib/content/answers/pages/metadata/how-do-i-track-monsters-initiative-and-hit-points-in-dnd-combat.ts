import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat.ts reuses this summary.
 */
const discovery = {
  id: "answer-track-monsters-initiative-hit-points-dnd-combat",
  parentCluster: "session-prep",
  primaryIntent:
    "how do i track monsters initiative and hit points in dnd combat",
  intentAliases: [
    "how to track monster hp and initiative in dnd",
    "how to track initiative ac and saving throws in dnd combat",
    "dnd combat tracker for beginners",
    "how do dms track multiple monsters in combat",
    "how to run dnd combat on discord with a virtual tabletop",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Teaches a first-time Dungeon Master to separate changing encounter state from fixed stat block reference, with a copyable tracker, a worked four goblin and boss encounter, and paper, light shared map and Codex Cryptica battlemap setups.",
  relatedIntents: [
    "answer-faster-exciting-combat",
    "answer-prepare-dnd-session",
    "answer-player-engagement-combat-turns",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-faster-exciting-combat",
      reason:
        "That answer covers combat pacing and reducing waiting; this answer covers the basic record keeping of initiative, individual HP, AC, conditions and saving throw lookups for a first combat.",
    },
    {
      with: "answer-prepare-dnd-session",
      reason:
        "That answer covers preparing a whole D&D session; this answer covers running the combat tracker during an encounter and the setups that hold it.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "what-can-i-do-on-my-turn-in-dnd-combat",
  "how-do-i-run-my-first-online-tabletop-rpg-session",
  "how-can-i-practise-being-a-dungeon-master-without-a-group",
  "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
];

const summary: AnswerSummary = {
  slug: "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
  question:
    "How do I track monsters, initiative, and hit points during D&D combat?",
  kind: "how-to",
  shortAnswer:
    "Keep the full monster stat blocks open for reference and track only what changes in the fight: each combatant in initiative order, current hit points (HP), conditions, and the Armour Class (AC), attack and save numbers you will look up most often. Number duplicate monsters, update HP and conditions on one tracker, and roll saving throws from the stat block only when an effect asks for one.",
  category: "running-the-game",
  publishedAt: "2026-10-18",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Track D&D monsters with one short tracker for initiative, HP, AC and conditions. Worked goblin example plus paper, shared map and Codex Cryptica setups.",
  },
};

export default { summary, discovery, relatedAnswers };
