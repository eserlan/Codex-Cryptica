import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-balance-rpg-combat-encounters-without-a-tpk.ts reuses this summary.
 */
const discovery = {
  id: "answer-encounter-balance",
  parentCluster: "encounter-balance",
  primaryIntent: "how to balance rpg combat encounters safely",
  intentAliases: [
    "how do i balance rpg combat encounters without causing a tpk",
    "how to avoid a tpk",
    "how to balance combat encounters",
    "encounter difficulty gm advice",
    "make rpg combat challenging but fair",
    "tune encounters on the fly",
  ],
  uniqueValue:
    "Names what a CR/XP formula misses (action economy, party condition, signalling, objectives, terrain, retreat options and built-in pressure valves) and works one encounter through several ways to soften it without secretly rewriting numbers mid-fight.",
  relatedIntents: [
    "answer-random-encounter",
    "generator-encounter",
    "answer-faster-exciting-combat",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-faster-exciting-combat",
      reason:
        "Encounter balance concerns whether a fight is fair and survivable; the combat-pacing answer concerns turn flow and reducing dead time while keeping tension and meaningful choices.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-makes-a-good-random-encounter",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "how-much-rule-of-cool-should-a-dm-allow",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "what-rpg-should-i-use-for-tactical-combat",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
  "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "which-tabletop-rpgs-have-squad-and-mass-battle-rules",
  "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
  "does-an-rpg-party-need-balanced-roles",
  "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
  "how-do-i-save-my-party-from-an-overpowered-encounter",
];

const summary: AnswerSummary = {
  slug: "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  question: "How do I balance RPG combat encounters without causing a TPK?",
  kind: "framework",
  shortAnswer:
    "Encounter balance isn't only a monster-versus-party maths problem. A fight rated 'appropriate' by the book can still read as unwinnable if the action economy is lopsided, the party is already worn down, or there's no way to retreat, negotiate or achieve the objective some other way. Use your system's encounter-building rules as the starting point, then layer judgement on top: compare effective actions on each side, telegraph anything unusually dangerous, give the fight a goal beyond zeroing every enemy's HP, and build in pressure you can turn up or down as play reveals how the party is actually doing.",
  category: "adventure-design",
  publishedAt: "2026-08-31",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Encounter balance is more than a CR formula: action economy, party condition, telegraphing, objectives and built-in pressure valves. A worked example included.",
  },
};

export default { summary, discovery, relatedAnswers };
